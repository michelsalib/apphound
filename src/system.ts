// The system's packages: dpkg (apt), rpm (dnf), pacman on Linux; on macOS, the system itself,
// .pkg installers and app bundles.
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { exists, slash } from "./files.ts";
import type { Ctx, Detector, Install, Latest, Target } from "./model.ts";

/** True on a merged /usr, where /bin is a link to usr/bin: a package may list either path. */
const merged = (() => {
  try {
    return lstatSync("/bin").isSymbolicLink();
  } catch {
    return false;
  }
})();

/** /usr/bin/x and /bin/x are one file on a merged /usr: the other spelling of `p`. */
const alias = (p: string) => (p.startsWith("/usr/") ? p.slice(4) : `/usr${p}`);

/**
 * The paths that may be the one a package lists: the real file first, then each link, then the
 * file; on a merged /usr, each with its other spelling.
 */
export const candidates = (t: Target) => {
  const paths = [t.real, ...[...t.links].reverse(), t.file];
  return [
    ...new Set([
      ...paths,
      ...(merged
        ? paths.filter((p) => /^(\/usr)?\/s?bin\//.test(p)).map(alias)
        : []),
    ]),
  ];
};

/** Distribution versions only compare with the distribution's own rules: a different candidate is newer. */
const candidate = (version: string, current?: string): Latest => ({
  version,
  newer: version !== current,
});

const fail = (what: string) => {
  throw new Error(what);
};

const dpkg: Detector = (t, ctx) => {
  const paths = candidates(t);
  const r = ctx.run("dpkg-query", ["-S", ...paths]);
  // exit 1 when some path has no package, while still naming the others' packages
  const owners = new Map<string, string>();
  for (const line of r.out.split("\n")) {
    const m = line.match(/^([^\s:,]+(?::[a-z0-9]+)?): (\/.*)$/);
    if (m && !line.startsWith("diversion by")) owners.set(m[2]!, m[1]!);
  }
  const owner = paths.map((p) => owners.get(p)).find(Boolean);
  if (!owner) return undefined;
  const pkg = owner.replace(/:.*/, "");
  const v = ctx.run("dpkg-query", ["-W", "-f=${Version}", owner]);
  const version = v.ok && v.out.trim() ? v.out.trim() : undefined;
  return {
    installer: "apt",
    label: `apt (package ${pkg})`,
    package: pkg,
    version,
    update: `sudo apt update && sudo apt install --only-upgrade ${pkg}`,
    latest: async () => {
      const policy = ctx.run("apt-cache", ["policy", owner]);
      const c = policy.out.match(/^\s*Candidate:\s*(\S+)/m)?.[1];
      if (!c || c === "(none)") return fail("apt knows no candidate for it");
      return candidate(c, version);
    },
  };
};

const rpm: Detector = (t, ctx) => {
  for (const path of candidates(t)) {
    const r = ctx.run("rpm", ["-qf", "--qf", "%{NAME}\t%{EVR}\n", path]);
    const [pkg, version] = r.ok
      ? (r.out.trim().split("\n")[0]?.split("\t") ?? [])
      : [];
    if (!pkg || !version) continue;
    return {
      installer: "dnf",
      label: `dnf (package ${pkg})`,
      package: pkg,
      version,
      update: `sudo dnf upgrade ${pkg}`,
      latest: async () => {
        const q = ctx.run("dnf", [
          "-q",
          "--cacheonly",
          "repoquery",
          "--upgrades",
          "--qf",
          "%{evr}\n",
          pkg,
        ]);
        if (!q.ok)
          return fail(`dnf repoquery failed: ${q.err.trim() || "no answer"}`);
        const newest = q.out.trim().split("\n").filter(Boolean).at(-1);
        return newest ? candidate(newest, version) : { version, newer: false };
      },
    };
  }
  return undefined;
};

const pacman: Detector = (t, ctx) => {
  for (const path of candidates(t)) {
    const r = ctx.run("pacman", ["-Qo", path]);
    const m = r.ok ? r.out.match(/is owned by (\S+) (\S+)/) : null;
    if (!m) continue;
    const [, pkg, version] = m as unknown as [string, string, string];
    return {
      installer: "pacman",
      label: `pacman (package ${pkg})`,
      package: pkg,
      version,
      // Arch supports no partial upgrades: one package is updated with all the others
      update: "sudo pacman -Syu",
      latest: async () => {
        const q = ctx.run("pacman", ["-Qu", pkg]);
        const next = q.out.match(/->\s*(\S+)/)?.[1];
        return next ? candidate(next, version) : { version, newer: false };
      },
    };
  }
  return undefined;
};

/** The Linux package managers, whichever this system has. */
export const linuxPackage: Detector = (t, ctx) =>
  ctx.platform === "linux"
    ? (dpkg(t, ctx) ?? rpm(t, ctx) ?? pacman(t, ctx))
    : undefined;

const SYSTEM = /^\/(usr\/bin|bin|usr\/sbin|sbin|usr\/libexec|System)\//;

/** macOS: its own programs, .pkg installs, and app bundles. */
export const macos: Detector = (t, ctx) => {
  if (ctx.platform !== "darwin") return undefined;
  const real = slash(t.real);
  if (SYSTEM.test(t.file) || SYSTEM.test(real)) {
    const v = ctx.run("sw_vers", ["-productVersion"]).out.trim();
    return {
      installer: "macos",
      label: `macOS${v ? ` ${v}` : ""}`,
      update: "softwareupdate --install --all",
      note: "part of macOS: it is updated with macOS (System Settings → General → Software Update)",
    };
  }
  const app = [real, ...t.links, t.file]
    .map((p) => slash(p).match(/^(.*?\.app)\/Contents\//)?.[1])
    .find(Boolean);
  if (app) return appBundle(app, ctx);
  if (real.startsWith(`${slash(ctx.home)}/`)) return undefined;
  for (const path of candidates(t)) {
    const r = ctx.run("pkgutil", ["--file-info", path]);
    const id = r.out.match(/^pkgid:\s*(\S+)/m)?.[1];
    if (!id) continue;
    return {
      installer: "pkg",
      label: `installer package (${id})`,
      package: id,
      version: r.out.match(/^pkg-version:\s*(\S+)/m)?.[1],
      note: "installed from a .pkg: install the new one from its publisher",
    };
  }
  return undefined;
};

function appBundle(app: string, ctx: Ctx): Install {
  const name = app.split("/").at(-1)!;
  const plist = join(app, "Contents", "Info.plist");
  const v = ctx.run("plutil", [
    "-extract",
    "CFBundleShortVersionString",
    "raw",
    "-o",
    "-",
    plist,
  ]);
  const store = exists(join(app, "Contents", "_MASReceipt"));
  return {
    installer: store ? "app-store" : "app",
    label: store ? `Mac App Store (${name})` : `app bundle (${name})`,
    package: name,
    version: v.ok ? v.out.trim() : undefined,
    note: store
      ? "the App Store updates it"
      : "an app: it updates itself, or download the new version from its publisher",
  };
}
