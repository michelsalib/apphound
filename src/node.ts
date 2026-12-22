// Node.js: global packages of npm, pnpm, bun and Volta, and Node.js itself from nvm, nvm-windows
// or Volta.
import { dirname, isAbsolute, join, resolve } from "node:path";
import { bare, exists, readJson, readText, slash } from "./files.ts";
import { nodeLatest, npmLatest } from "./latest.ts";
import type { Ctx, Detector, Install, Target } from "./model.ts";

/** The package directory in a path: the last node_modules/<name> (pnpm nests them). */
function packageDir(path: string): string | undefined {
  const p = slash(path);
  const m = [...p.matchAll(/\/node_modules\/((?:@[^/]+\/)?[^/.][^/]*)/g)].at(
    -1,
  );
  return m ? p.slice(0, m.index) + m[0] : undefined;
}

/**
 * The package a text shim starts: npm's .cmd and .ps1 on Windows, pnpm's sh script. Its last
 * node_modules path is the one it runs ($basedir, %dp0% and $PSScriptRoot are the shim's directory).
 */
function shimPackage(file: string): string | undefined {
  const text = readText(file, 64 << 10);
  if (text === undefined || text.includes("\0")) return undefined;
  const paths = [
    ...text.matchAll(
      /[^"'\s=]*node_modules[\\/](?:@[^\\/"'\s]+[\\/])?[^\\/"'\s.][^\\/"'\s]*/g,
    ),
  ].map((m) => m[0]);
  // npm's own npm.cmd also names %%F\node_modules\…, a variable: the last one that exists
  for (const path of paths.reverse()) {
    const p = path.replace(/^(\$basedir|%~?dp0%?|\$PSScriptRoot)[\\/]?/i, "");
    const dir = packageDir(
      isAbsolute(p) || /^[A-Za-z]:[\\/]/.test(p)
        ? p
        : resolve(dirname(file), p),
    );
    if (dir && exists(join(dir, "package.json"))) return dir;
  }
  return undefined;
}

function manager(dir: string): {
  installer: string;
  name: string;
  update: (pkg: string) => string;
} {
  if (dir.includes("/.bun/install/global/"))
    return {
      installer: "bun",
      name: "bun global",
      update: (p) => `bun add -g ${p}@latest`,
    };
  if (/\/pnpm\/(global|\.pnpm)\//i.test(dir) || dir.includes("/.pnpm/"))
    return {
      installer: "pnpm",
      name: "pnpm global",
      update: (p) => `pnpm add -g ${p}@latest`,
    };
  if (/\/\.?volta\/tools\/image\/packages\//i.test(dir))
    return {
      installer: "volta",
      name: "Volta",
      update: (p) => `volta install ${p}@latest`,
    };
  return {
    installer: "npm",
    name: "npm global",
    update: (p) => `npm install -g ${p}@latest`,
  };
}

export const nodePackage: Detector = (t, ctx) => {
  const fromPath = packageDir(t.real);
  const dir = fromPath ?? shimPackage(t.real);
  if (!dir) return undefined;
  const meta = readJson(join(dir, "package.json")) as
    { name?: unknown; version?: unknown } | undefined;
  // a script that only mentions node_modules is not a shim
  if (!fromPath && !meta) return undefined;
  const pkg =
    typeof meta?.name === "string"
      ? meta.name
      : dir.split("/node_modules/").at(-1)!;
  const version = typeof meta?.version === "string" ? meta.version : undefined;
  const m = manager(slash(dir));
  return {
    installer: m.installer,
    label: `${m.name} (package ${pkg})`,
    package: pkg,
    version,
    update: m.update(pkg),
    note: runtime(slash(dir)),
    latest: () => npmLatest(ctx, pkg, version),
  };
};

/** Which Node.js a global package belongs to, when a version manager holds it. */
function runtime(dir: string): string | undefined {
  const nvm = dir.match(/\/versions\/node\/v([^/]+)\//)?.[1];
  if (nvm)
    return `installed with nvm's Node.js ${nvm}: other Node.js versions don't have it`;
  const win = dir.match(/\/nvm\/v(\d[^/]*)\//i)?.[1];
  if (win)
    return `installed with nvm-windows' Node.js ${win}: other Node.js versions don't have it`;
  return undefined;
}

const major = (v: string) => v.split(".")[0];

/** Node.js itself, from a version manager. */
export const nodeRuntime: Detector = (t, ctx) => {
  const real = slash(t.real);
  if (!/\/node(\.exe)?$/i.test(real)) return undefined;
  const nvm = real.match(/\/versions\/node\/v([^/]+)\/bin\/node$/)?.[1];
  if (nvm)
    return node(ctx, nvm, {
      installer: "nvm",
      label: "nvm",
      update: `nvm install ${major(nvm)} --reinstall-packages-from=${nvm}`,
    });
  const win = real.match(/\/nvm\/v(\d[^/]*)\/node\.exe$/i)?.[1];
  if (win)
    return node(
      ctx,
      win,
      {
        installer: "nvm-windows",
        label: "nvm-windows",
        update: "nvm install <version> && nvm use <version>",
      },
      (v) => `nvm install ${v} && nvm use ${v}`,
    );
  const volta = real.match(/\/\.?volta\/tools\/image\/node\/([^/]+)\//i)?.[1];
  if (volta)
    return node(ctx, volta, {
      installer: "volta",
      label: "Volta",
      update: `volta install node@${major(volta)}`,
    });
  return undefined;
};

function node(
  ctx: Ctx,
  version: string,
  install: Pick<Install, "installer" | "label" | "update">,
  update?: (v: string) => string,
): Install {
  return {
    ...install,
    package: "node",
    version,
    latest: async () => {
      const l = await nodeLatest(ctx, version);
      return update && l.newer ? { ...l, update: update(l.version) } : l;
    },
  };
}

/** Volta's shims are all one program, volta-shim; `volta which` names the one it runs. */
export function voltaShim(t: Target): boolean {
  if (/^volta(-shim|-migrate)?$/i.test(bare(t.file))) return false;
  return (
    /\/volta-shim(\.exe)?$/i.test(slash(t.real)) ||
    /\/\.?volta\/bin\/[^/]+$/i.test(slash(t.file))
  );
}
