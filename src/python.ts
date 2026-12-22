// Python: uv tools, pipx, and pip (user site, a venv, or a prefix such as /usr/local).
import { basename, dirname, join } from "node:path";
import {
  bare,
  exists,
  glob,
  inside,
  list,
  readJson,
  readText,
  slash,
} from "./files.ts";
import { pypiLatest } from "./latest.ts";
import type { Ctx, Detector, Env } from "./model.ts";

/** PEP 503: names compare lowercased, with runs of -, _ and . as one -. */
const normal = (name: string) => name.toLowerCase().replace(/[-_.]+/g, "-");

/** The site-packages directories of a Python prefix (a venv, ~/.local, /usr/local…). */
function sites(prefix: string): string[] {
  return [
    ...glob(join(prefix, "lib"), "python").flatMap((d) => [
      join(d, "site-packages"),
      join(d, "dist-packages"),
    ]),
    join(prefix, "Lib", "site-packages"),
    // Windows' user scheme: Python312\Scripts beside Python312\site-packages
    join(prefix, "site-packages"),
  ].filter(exists);
}

interface Dist {
  name: string;
  version: string;
}

/** Name and version from a .dist-info directory's METADATA. */
function metadata(distInfo: string): Dist | undefined {
  const text = readText(join(distInfo, "METADATA"), 4 << 20);
  const name = text?.match(/^Name:\s*(.+?)\s*$/m)?.[1];
  const version = text?.match(/^Version:\s*(.+?)\s*$/m)?.[1];
  return name && version ? { name, version } : undefined;
}

/** The distribution named `pkg` installed in these sites. */
function installed(siteDirs: string[], pkg: string): Dist | undefined {
  for (const site of siteDirs)
    for (const d of glob(site, "", ".dist-info")) {
      const m = metadata(d);
      if (m && normal(m.name) === normal(pkg)) return m;
    }
  return undefined;
}

/** The distribution whose console script (or GUI script) is `command`. */
function scriptOwner(siteDirs: string[], command: string): Dist | undefined {
  const want = command.toLowerCase();
  for (const site of siteDirs)
    for (const d of glob(site, "", ".dist-info")) {
      const eps = readText(join(d, "entry_points.txt"));
      if (!eps) continue;
      let scripts = false;
      for (const line of eps.split(/\r?\n/)) {
        const section = line.match(/^\s*\[(.+)\]\s*$/)?.[1];
        if (section)
          scripts = section === "console_scripts" || section === "gui_scripts";
        else if (scripts && line.split("=")[0]?.trim().toLowerCase() === want)
          return metadata(d);
      }
    }
  return undefined;
}

function dataHome(ctx: Ctx): string {
  return ctx.env.XDG_DATA_HOME || join(ctx.home, ".local", "share");
}

function uvToolDirs(ctx: Ctx): string[] {
  const env: Env = ctx.env;
  if (env.UV_TOOL_DIR) return [env.UV_TOOL_DIR];
  if (ctx.platform === "win32" && env.APPDATA)
    return [
      join(env.APPDATA, "uv", "tools"),
      join(env.APPDATA, "uv", "data", "tools"),
    ];
  return [join(dataHome(ctx), "uv", "tools")];
}

/**
 * A uv tool: its program is a link into the tool's venv, or on Windows a copy that the tool's
 * uv-receipt.toml lists as an entrypoint's install-path.
 */
export const uvTool: Detector = (t, ctx) => {
  const windows = ctx.platform === "win32";
  for (const root of uvToolDirs(ctx))
    for (const tool of list(root)) {
      const dir = join(root, tool);
      const receipt = readText(join(dir, "uv-receipt.toml"));
      if (receipt === undefined) continue;
      const paths = [
        ...receipt.matchAll(/install-path\s*=\s*("(?:[^"\\]|\\.)*")/g),
      ].map((m) => JSON.parse(m[1]!) as string);
      if (
        !inside(t.real, dir, windows) &&
        !paths.some(
          (p) => inside(t.file, p, windows) || inside(t.real, p, windows),
        )
      )
        continue;
      const version = installed(sites(dir), tool)?.version;
      return {
        installer: "uv",
        label: `uv tool (${tool})`,
        package: tool,
        version,
        update: `uv tool upgrade ${tool}`,
        latest: () => pypiLatest(ctx, tool, version),
      };
    }
  return undefined;
};

function pipxHomes(ctx: Ctx): string[] {
  if (ctx.env.PIPX_HOME) return [ctx.env.PIPX_HOME];
  return [
    join(dataHome(ctx), "pipx"),
    join(ctx.home, ".local", "pipx"),
    join(ctx.home, "pipx"),
    ...(ctx.env.LOCALAPPDATA
      ? [join(ctx.env.LOCALAPPDATA, "pipx", "pipx")]
      : []),
  ];
}

/** A pipx app: a link into its venv, or (on Windows, a copy) one of the apps its metadata lists. */
export const pipx: Detector = (t, ctx) => {
  const windows = ctx.platform === "win32";
  const name = bare(t.file).toLowerCase();
  for (const home of pipxHomes(ctx))
    for (const venv of list(join(home, "venvs"))) {
      const dir = join(home, "venvs", venv);
      const meta = readJson(join(dir, "pipx_metadata.json")) as
        | {
            main_package?: {
              package?: string;
              package_version?: string;
              apps?: string[];
            };
          }
        | undefined;
      const main = meta?.main_package;
      if (!main) continue;
      const lists = (main.apps ?? []).some(
        (a) => bare(a).toLowerCase() === name,
      );
      if (!inside(t.real, dir, windows) && !(windows && lists)) continue;
      const pkg = main.package ?? venv;
      const version = main.package_version;
      return {
        installer: "pipx",
        label: `pipx (package ${pkg})`,
        package: pkg,
        version,
        update: `pipx upgrade ${pkg}`,
        latest: () => pypiLatest(ctx, pkg, version),
      };
    }
  return undefined;
};

/** A console script pip installed: in <prefix>/bin (Scripts on Windows), owned by a dist-info there. */
export const pip: Detector = (t, ctx) => {
  const dir = dirname(t.file);
  if (!/^(bin|Scripts)$/i.test(basename(dir))) return undefined;
  const prefix = dirname(dir);
  const owner = scriptOwner(sites(prefix), bare(t.file));
  if (!owner) return undefined;
  const windows = ctx.platform === "win32";
  const python = windows ? "python" : "python3";
  const user =
    inside(prefix, join(ctx.home, ".local"), windows) ||
    /\/AppData\/Roaming\/Python\//i.test(slash(prefix));
  const venv = exists(join(prefix, "pyvenv.cfg"));
  const update = venv
    ? `${join(dir, python)} -m pip install --upgrade ${owner.name}`
    : `${python} -m pip install ${user ? "--user " : ""}--upgrade ${owner.name}`;
  return {
    installer: "pip",
    label: `pip (package ${owner.name}${user ? ", user site" : venv ? `, venv ${prefix}` : ""})`,
    package: owner.name,
    version: owner.version,
    update,
    latest: () => pypiLatest(ctx, owner.name, owner.version),
  };
};
