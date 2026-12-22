// Windows: Scoop, Chocolatey, winget, the Microsoft Store, programs with an entry in Windows'
// installed programs (which winget may know), Windows itself; and, from WSL, Windows programs.
import { type Dirent, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { bare, inside, list, readJson, readText, slash } from "./files.ts";
import { newer } from "./latest.ts";
import type { Ctx, Detector, Install } from "./model.ts";

const windows = (ctx: Ctx) => ctx.platform === "win32";

/** Scoop: a shim in <root>\shims names the app it runs; apps\<app>\current\manifest.json its version. */
export const scoop: Detector = (t, ctx) => {
  if (!windows(ctx)) return undefined;
  const real = slash(t.real);
  let app = real.match(/\/scoop\/apps\/([^/]+)\//i)?.[1];
  let root = real.match(/^(.*\/scoop)\/apps\//i)?.[1];
  const shims = slash(t.file).match(/^(.*)\/shims\/[^/]+$/i)?.[1];
  if (!app && shims) {
    const shim =
      readText(t.file.replace(/\.(exe|cmd|ps1)$/i, ".shim")) ??
      readText(t.file, 64 << 10);
    app = shim?.match(/[\\/]apps[\\/]([^\\/"]+)[\\/]/i)?.[1];
    root = shims;
  }
  if (!app || !root) return undefined;
  const manifest = readJson(
    join(root, "apps", app, "current", "manifest.json"),
  ) as { version?: string } | undefined;
  const version = manifest?.version;
  const bucketDir = join(root, "buckets");
  return {
    installer: "scoop",
    label: `Scoop (app ${app})`,
    package: app,
    version,
    update: `scoop update ${app}`,
    latest: async () => {
      // the buckets' manifests, as fresh as the last scoop update
      const known = list(bucketDir)
        .map(
          (b) =>
            (
              readJson(join(bucketDir, b, "bucket", `${app}.json`)) as
                { version?: string } | undefined
            )?.version,
        )
        .filter((v): v is string => !!v);
      if (!known.length) throw new Error(`no Scoop bucket has ${app}`);
      const best = known.reduce((a, b) => (newer(b, a) ? b : a));
      return { version: best, newer: !!version && newer(best, version) };
    },
  };
};

/** Chocolatey: <root>\bin holds shims; the package is the lib\<pkg> directory holding the program. */
export const chocolatey: Detector = (t, ctx) => {
  if (!windows(ctx)) return undefined;
  const real = slash(t.real);
  let root = real.match(/^(.*\/chocolatey)\/lib\//i)?.[1];
  let pkg = real.match(/\/chocolatey\/lib\/([^/]+)\//i)?.[1];
  const shim = slash(t.file).match(/^(.*\/chocolatey)\/bin\/[^/]+$/i)?.[1];
  if (!pkg && shim) {
    root = shim;
    const want = slash(t.file).split("/").at(-1)!.toLowerCase();
    pkg = list(join(shim, "lib")).find((p) =>
      holds(join(shim, "lib", p), want, 4),
    );
  }
  if (!pkg || !root) return undefined;
  const nuspec = readText(join(root, "lib", pkg, `${pkg}.nuspec`));
  const version = nuspec?.match(/<version>\s*([^<\s]+)\s*<\/version>/)?.[1];
  const name = pkg;
  return {
    installer: "choco",
    label: `Chocolatey (package ${name})`,
    package: name,
    version,
    update: `choco upgrade ${name}`,
    note: "Chocolatey needs an administrator terminal",
    latest: async () => {
      const r = ctx.run("choco", ["search", name, "--exact", "--limit-output"]);
      const v = r.out.match(
        new RegExp(`^${name.replace(/[.+]/g, "\\$&")}\\|(\\S+)`, "im"),
      )?.[1];
      if (!v) throw new Error(`choco search found no ${name}`);
      return { version: v, newer: !!version && newer(v, version) };
    },
  };
};

/** True when `dir` holds a file named `name` (lowercase), at most `depth` levels down. */
function holds(dir: string, name: string, depth: number): boolean {
  if (depth < 0) return false;
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  return entries.some((e) =>
    e.isDirectory()
      ? holds(join(dir, e.name), name, depth - 1)
      : e.name.toLowerCase() === name,
  );
}

export interface WingetRow {
  name: string;
  id: string;
  version: string;
  available: string;
  source: string;
}

/**
 * Rows of winget's table. Its headers are translated (Nom, Disponible…), so columns are cut where
 * each header word starts: Name, Id, Version, [Available,] Source.
 */
export function wingetRows(out: string): WingetRow[] {
  const lines = out
    .split("\n")
    .map((l) => (l.replace(/\r$/, "").split("\r").at(-1) ?? "").trimEnd());
  const rule = lines.findIndex((l) => /^-{5,}$/.test(l));
  if (rule < 1) return [];
  const starts = [...lines[rule - 1]!.matchAll(/\S+/g)].map((m) => m.index);
  if (starts.length < 4) return [];
  return lines
    .slice(rule + 1)
    .filter((l) => l.length > starts[2]!)
    .map((l) => {
      const c = starts.map((s, i) => l.slice(s, starts[i + 1]).trim());
      const five = c.length >= 5;
      return {
        name: c[0]!,
        id: c[1]!,
        version: c[2]!,
        available: five ? c[3]! : "",
        source: c[c.length - 1]!,
      };
    })
    .filter((r) => r.id);
}

function winget(ctx: Ctx, args: string[]): WingetRow[] {
  const r = ctx.run("winget", [
    "list",
    ...args,
    "--disable-interactivity",
    "--accept-source-agreements",
  ]);
  return r.ok ? wingetRows(r.out) : [];
}

const fromWinget = (row: WingetRow, version = row.version) => ({
  version: row.available || version,
  newer: !!row.available,
});

/** A winget portable package: WinGet\Packages\<Id>_<source>_<hash>, or a link in WinGet\Links to it. */
export const wingetPortable: Detector = (t, ctx) => {
  if (!windows(ctx)) return undefined;
  const id = slash(t.real).match(
    /\/WinGet\/Packages\/([^/]+)_[^/_]+_[^/_]+\//i,
  )?.[1];
  if (!id) return undefined;
  const row = winget(ctx, ["--id", id, "--exact"]).find(
    (r) => r.id.toLowerCase() === id.toLowerCase(),
  );
  return {
    installer: "winget",
    label: `winget (${id})`,
    package: id,
    version: row?.version,
    update: `winget upgrade --id ${id}`,
    latest: async () => {
      if (!row) throw new Error(`winget doesn't list ${id}`);
      return fromWinget(row);
    },
  };
};

/**
 * A Store app's alias in WindowsApps: a link into the app's package folder,
 * WindowsApps\<name>_<version>_<arch>__<publisher>. The Store updates the app.
 */
export const store: Detector = (t, ctx) => {
  if (!windows(ctx) || !/\/Microsoft\/WindowsApps\//i.test(slash(t.file)))
    return undefined;
  const pkg = slash(t.real).match(
    /\/WindowsApps\/([^/_]+)_(\d[^/_]*)_[^/]*__[^/]+\//i,
  );
  // without Python, Windows' python.exe alias only opens the Store at Python's page
  if (/PythonRedirector/i.test(bare(t.real)))
    return {
      installer: "store",
      label: "Microsoft Store (app execution alias)",
      note: "Python isn't installed: this alias only opens the Microsoft Store to install it",
    };
  return {
    installer: "store",
    label: `Microsoft Store${pkg ? ` (${pkg[1]})` : " (app execution alias)"}`,
    package: pkg?.[1],
    version: pkg?.[2],
    note: "the Microsoft Store updates it",
  };
};

/** Windows' own programs, under %SystemRoot%. */
export const windowsItself: Detector = (t, ctx) => {
  if (!windows(ctx)) return undefined;
  const root = ctx.env.SystemRoot ?? ctx.env.SYSTEMROOT ?? "C:\\Windows";
  if (!inside(t.real, root, true)) return undefined;
  return {
    installer: "windows",
    label: "Windows",
    version: fileVersion(ctx, t.real),
    versionFrom: "file properties",
    note: "part of Windows: Windows Update updates it",
  };
};

interface Program {
  DisplayName?: string;
  DisplayVersion?: string;
  InstallLocation?: string;
  DisplayIcon?: string;
}

const PROGRAMS = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$keys = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
ConvertTo-Json -Compress -InputObject @(Get-ItemProperty $keys -ErrorAction SilentlyContinue |
  Where-Object DisplayName | Select-Object DisplayName, DisplayVersion, InstallLocation, DisplayIcon)
`;

/** Too broad to say a program is installed there: drives, Program Files, a profile, AppData. */
const BROAD =
  /^[a-z]:\/?$|^[a-z]:\/(program files( \(x86\))?|programdata|windows|users|users\/[^/]+)\/?$|\/appdata\/(local|roaming)(\/programs)?\/?$/i;

/** Where a program is installed: InstallLocation, else the folder of its icon (often its .exe). */
function location(p: Program): string | undefined {
  const icon = p.DisplayIcon?.replace(/^"([^"]*)".*$/, "$1").replace(
    /,\s*-?\d+$/,
    "",
  );
  const loc =
    p.InstallLocation?.trim() ||
    (icon && /\.exe$/i.test(icon) ? dirname(slash(icon)) : "");
  if (
    !loc ||
    BROAD.test(slash(loc)) ||
    /\/Windows\/Installer\//i.test(slash(loc))
  )
    return undefined;
  return loc;
}

/** A program in Windows' installed programs (Settings → Apps), matched by its folder. */
export const installedProgram: Detector = (t, ctx) => {
  if (!windows(ctx)) return undefined;
  const r = ctx.run("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    PROGRAMS,
  ]);
  let programs: Program[] = [];
  try {
    programs = r.ok ? (JSON.parse(r.out) as Program[]) : [];
  } catch {
    // unreadable: no match
  }
  // an MSI often records no folder: its folder in Program Files then bears its name
  const folder = slash(t.real)
    .match(
      /\/(?:Program Files(?: \(x86\))?|AppData\/Local\/Programs)\/([^/]+)\//i,
    )?.[1]
    ?.toLowerCase();
  const match =
    programs
      .map((p) => ({ p, loc: location(p) }))
      .filter((x) => x.loc && inside(t.real, x.loc, true))
      .sort((a, b) => b.loc!.length - a.loc!.length)[0]?.p ??
    programs.find((p) => folder && p.DisplayName?.toLowerCase() === folder);
  if (!match?.DisplayName) return undefined;
  const name = match.DisplayName;
  const version = match.DisplayVersion;
  // winget recognises most installed programs, however they were installed, and can update them
  // a Store listing (msstore) is another package than the one installed
  const row = winget(ctx, ["--name", name, "--exact"]).find(
    (w) => !/^(ARP|MSIX)\\/i.test(w.id) && w.source && w.source !== "msstore",
  );
  const base: Install = {
    installer: "program",
    label: `Windows installer (${name})`,
    package: name,
    version,
  };
  if (!row)
    return {
      ...base,
      note: "winget doesn't know it: update it from the program itself, or from its publisher",
    };
  return {
    ...base,
    label: `Windows installer (${name}, winget: ${row.id})`,
    update: `winget upgrade --id ${row.id}`,
    latest: async () => fromWinget(row, version),
  };
};

/** The version in an .exe's file properties, without running it. */
export function fileVersion(ctx: Ctx, file: string): string | undefined {
  if (!/\.(exe|dll)$/i.test(file)) return undefined;
  const r = ctx.run("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    `(Get-Item -LiteralPath '${file.replaceAll("'", "''")}').VersionInfo.ProductVersion`,
  ]);
  const v = r.out.trim();
  return r.ok && v ? v : undefined;
}

/** From WSL, a program on a Windows drive: WSL runs it through interop. */
export const wslInterop: Detector = (t, ctx) => {
  if (ctx.platform !== "linux" || !/^\/mnt\/[a-z]\//.test(t.real))
    return undefined;
  return {
    installer: "windows-program",
    label: "Windows program (run through WSL)",
    note: `installed in Windows: run apphound ${bare(t.file)} in a Windows terminal to see how`,
  };
};
