// How a program was installed: each detector recognises one installer from where the file is and
// what the installer recorded; the first that does wins. Then tools that update themselves, then
// "manual".
import { bare, readText, slash } from "./files.ts";
import {
  githubLatest,
  npmLatest,
  pypiLatest,
  cratesLatest,
  versionIn,
} from "./latest.ts";
import {
  brew,
  cargo,
  flatpak,
  goInstall,
  shimTool,
  snap,
  versionManager,
} from "./managers.ts";
import type {
  Ctx,
  Detector,
  Found,
  Install,
  Latest,
  Report,
  Target,
} from "./model.ts";
import { nodePackage, nodeRuntime, voltaShim } from "./node.ts";
import { findCommand, links, type Match, real } from "./path.ts";
import { pip, pipx, uvTool } from "./python.ts";
import { linuxPackage, macos } from "./system.ts";
import {
  chocolatey,
  fileVersion,
  installedProgram,
  scoop,
  store,
  windowsItself,
  wingetPortable,
  wslInterop,
} from "./windows.ts";

/** Tools installed by their own script, which update themselves. */
const SELF_UPDATING: Record<
  string,
  {
    update: string;
    latest?: (ctx: Ctx, v?: string) => Promise<Latest>;
    /** The version read from the file itself, without running it. */
    version?: (file: string) => string | undefined;
  }
> = {
  claude: {
    update: "claude update",
    latest: (c, v) => npmLatest(c, "@anthropic-ai/claude-code", v),
  },
  bun: { update: "bun upgrade", latest: (c, v) => npmLatest(c, "bun", v) },
  deno: { update: "deno upgrade", latest: (c, v) => npmLatest(c, "deno", v) },
  uv: { update: "uv self update", latest: (c, v) => pypiLatest(c, "uv", v) },
  uvx: { update: "uv self update", latest: (c, v) => pypiLatest(c, "uv", v) },
  mise: {
    update: "mise self-update",
    latest: (c, v) => cratesLatest(c, "mise", v),
  },
  "oh-my-posh": {
    update: "oh-my-posh upgrade",
    latest: (c, v) => githubLatest(c, "JanDeDobbeleer/oh-my-posh", v),
  },
  ...Object.fromEntries(
    ["envhound", "nethound", "apphound"].map((n) => [
      n,
      {
        update: `${n} upgrade`,
        latest: (c: Ctx, v?: string) => npmLatest(c, `@michelsalib/${n}`, v),
        // install.sh's JS bundle starts with its package.json: name:"…",version:"…"
        version: (file: string) =>
          readText(file)?.match(
            new RegExp(`name:"(?:@michelsalib/)?${n}",version:"([^"]+)"`),
          )?.[1],
      },
    ]),
  ),
};

const selfUpdating: Detector = (t, ctx) => {
  const name = bare(t.file);
  const known = SELF_UPDATING[name];
  if (!known) return undefined;
  const read = known.version?.(t.real);
  const version = read ?? runVersion(ctx, t);
  return {
    installer: "self",
    label: "its own installer",
    version,
    versionFrom: read ? undefined : "--version",
    update: known.update,
    latest: known.latest && (() => known.latest!(ctx, version)),
  };
};

const DETECTORS: Detector[] = [
  wslInterop,
  versionManager,
  nodeRuntime,
  nodePackage,
  brew,
  snap,
  flatpak,
  cargo,
  goInstall,
  uvTool,
  pipx,
  scoop,
  chocolatey,
  wingetPortable,
  store,
  windowsItself,
  linuxPackage,
  macos,
  pip,
  installedProgram,
  selfUpdating,
];

/** The version a program prints for --version: only for programs no installer describes. */
function runVersion(ctx: Ctx, t: Target): string | undefined {
  const r = ctx.run(t.real, ["--version"]);
  return versionIn(r.out || r.err);
}

function manual(t: Target, ctx: Ctx): Install {
  // on Windows, an unknown .exe may be a window: its file properties are read, it is never run
  const version =
    ctx.platform === "win32" ? fileVersion(ctx, t.real) : runVersion(ctx, t);
  return {
    installer: "manual",
    label: "no package manager",
    version,
    versionFrom: ctx.platform === "win32" ? "file properties" : "--version",
    note: "no installer knows it: update it the way you got it (a download, a script, a build)",
  };
}

export function detect(t: Target, ctx: Ctx): Install {
  for (const d of DETECTORS) {
    const install = d(t, ctx);
    if (install) return install;
  }
  return manual(t, ctx);
}

/** A version manager's shim: the program it runs here, from `mise which`, `asdf which`, `volta which`. */
function shim(
  t: Target,
  ctx: Ctx,
): { tool: string; target?: string } | undefined {
  const tool = shimTool(t.file) ?? (voltaShim(t) ? "volta" : undefined);
  if (!tool) return undefined;
  const r = ctx.run(tool, ["which", t.name]);
  const target = r.ok ? r.out.trim().split("\n")[0]?.trim() : undefined;
  return { tool, target: target || undefined };
}

/** Every copy of `name` in PATH, each with how it was installed. */
export function inspect(name: string, ctx: Ctx): Found[] {
  const found: Found[] = [];
  const key = (p: string) =>
    ctx.platform === "win32" ? slash(p).toLowerCase() : p;
  for (const m of findCommand(name, ctx.env, ctx.platform)) {
    const same = found.find((f) => key(real(f)) === key(real(m)) && !f.shimFor);
    found.push(
      same
        ? { ...m, sameAs: same.file, install: same.install }
        : describe(m, name, ctx),
    );
  }
  return found;
}

/** One file PATH finds for `name`: through its shim to the program it runs, and how that was installed. */
export function describe(m: Match, name: string, ctx: Ctx): Found {
  const t: Target = { name, file: m.file, links: m.links, real: real(m) };
  const s = shim(t, ctx);
  if (!s) return { ...m, install: detect(t, ctx) };
  if (!s.target)
    return {
      ...m,
      install: {
        installer: s.tool,
        label: `${s.tool} shim`,
        note: `${s.tool} which ${name} found nothing: no version of it is set for this directory`,
      },
    };
  const l = links(s.target);
  const target: Target = {
    name,
    file: s.target,
    links: l,
    real: l.at(-1) ?? s.target,
  };
  return { ...m, shimFor: s.target, install: detect(target, ctx) };
}

/** Where `name` is, how it was installed, and whether its installer has a newer version. */
export async function report(name: string, ctx: Ctx): Promise<Report> {
  const found = inspect(name, ctx);
  const latest = found[0]?.install.latest;
  if (!latest) return { name, found };
  try {
    return { name, found, latest: await latest() };
  } catch (e) {
    return {
      name,
      found,
      latest: { error: e instanceof Error ? e.message : String(e) },
    };
  }
}
