// Homebrew, snap, Flatpak, cargo (and rustup), go install, mise and asdf.
import { join } from "node:path";
import { bare, inside, readJson, slash } from "./files.ts";
import { cratesLatest, goLatest, newer } from "./latest.ts";
import type { Ctx, Detector, Install, Latest } from "./model.ts";

const up = (version: string, current?: string): Latest => ({
  version,
  newer: !!current && newer(version, current),
});

/** Homebrew: Cellar/<formula>/<version>/ or Caskroom/<cask>/<version>/. */
export const brew: Detector = (t, ctx) => {
  const real = slash(t.real);
  const m = real.match(/\/(Cellar|Caskroom)\/([^/]+)\/([^/]+)\//);
  if (!m) return undefined;
  const [, room, name, version] = m as unknown as [
    string,
    string,
    string,
    string,
  ];
  const cask = room === "Caskroom";
  return {
    installer: "brew",
    label: `Homebrew (${cask ? "cask" : "formula"} ${name})`,
    package: name,
    version,
    update: `brew upgrade ${cask ? "--cask " : ""}${name}`,
    latest: async () => {
      const r = ctx.run("brew", [
        "info",
        "--json=v2",
        cask ? "--cask" : "--formula",
        name,
      ]);
      const info = JSON.parse(r.out || "{}") as {
        formulae?: { versions?: { stable?: string } }[];
        casks?: { version?: string }[];
      };
      const v = cask
        ? info.casks?.[0]?.version
        : info.formulae?.[0]?.versions?.stable;
      if (!v) throw new Error(`brew info knows no ${name}`);
      // Homebrew's revisions (1.2.3_1) are rebuilds of the same version
      return up(v, version.replace(/_\d+$/, ""));
    },
  };
};

/** snap: /snap/bin/<snap>[.<app>], a link to snap itself, which runs it. */
export const snap: Detector = (t, ctx) => {
  const m = slash(t.file).match(/^\/snap\/bin\/([^/]+)$/);
  if (!m) return undefined;
  // an alias links to <snap>.<app>
  const target =
    t.links[0] && !t.links[0].endsWith("/snap")
      ? t.links[0].split("/").at(-1)!
      : m[1]!;
  const name = target.split(".")[0]!;
  const row = ctx
    .run("snap", ["list", name])
    .out.split("\n")[1]
    ?.trim()
    .split(/\s+/);
  const version = row?.[0] === name ? row[1] : undefined;
  return {
    installer: "snap",
    label: `snap (${name})`,
    package: name,
    version,
    update: `sudo snap refresh ${name}`,
    latest: async () => {
      // lists the snaps with an update; "All snaps up to date." otherwise
      const r = ctx.run("snap", ["refresh", "--list"]);
      if (!r.ok) throw new Error(`snap refresh --list failed: ${r.err.trim()}`);
      const next = r.out
        .split("\n")
        .map((l) => l.trim().split(/\s+/))
        .find((c) => c[0] === name)?.[1];
      return next
        ? { version: next, newer: true }
        : { version: version ?? "?", newer: false };
    },
  };
};

/** Flatpak: exports/bin/<application id>, for the system or for the user. */
export const flatpak: Detector = (t, ctx) => {
  const m = slash(t.file).match(/\/flatpak\/exports\/bin\/([^/]+)$/);
  if (!m) return undefined;
  const id = m[1]!;
  const user = inside(
    t.file,
    join(ctx.home, ".local", "share", "flatpak"),
    false,
  );
  const scope = user ? ["--user"] : ["--system"];
  const version = ctx
    .run("flatpak", ["info", ...scope, id])
    .out.match(/^\s*Version:\s*(\S+)/m)?.[1];
  return {
    installer: "flatpak",
    label: `Flatpak (${id}${user ? ", user" : ""})`,
    package: id,
    version,
    update: `flatpak update ${user ? "--user " : ""}${id}`,
    latest: async () => {
      const r = ctx.run("flatpak", [
        "remote-ls",
        ...scope,
        "--updates",
        "--columns=application,version",
      ]);
      if (!r.ok) throw new Error(`flatpak remote-ls failed: ${r.err.trim()}`);
      const next = r.out
        .split("\n")
        .map((l) => l.trim().split(/\s+/))
        .find((c) => c[0] === id)?.[1];
      return next
        ? { version: next, newer: true }
        : { version: version ?? "?", newer: false };
    },
  };
};

const cargoHome = (ctx: Ctx) => ctx.env.CARGO_HOME || join(ctx.home, ".cargo");

// rustup installs these in ~/.cargo/bin, all the same program, which runs the toolchain's
const RUSTUP = new Set([
  "cargo",
  "cargo-clippy",
  "cargo-fmt",
  "cargo-miri",
  "clippy-driver",
  "rls",
  "rust-analyzer",
  "rust-gdb",
  "rust-gdbgui",
  "rust-lldb",
  "rustc",
  "rustdoc",
  "rustfmt",
  "rustup",
]);

/** cargo install: ~/.cargo/bin, with .crates2.json naming each crate's programs; else rustup's. */
export const cargo: Detector = (t, ctx) => {
  const home = cargoHome(ctx);
  const windows = ctx.platform === "win32";
  if (!inside(t.file, join(home, "bin"), windows)) return undefined;
  const name = bare(t.file);
  const data = readJson(join(home, ".crates2.json")) as
    { installs?: Record<string, { bins?: string[] }> } | undefined;
  for (const [key, v] of Object.entries(data?.installs ?? {})) {
    if (!(v.bins ?? []).some((b) => bare(b) === name)) continue;
    const [crate, version, source = ""] = key.split(" ") as [
      string,
      string,
      string?,
    ];
    const git = source.match(/^\(git\+([^?#)]+)/)?.[1];
    return {
      installer: "cargo",
      label: `cargo install (crate ${crate})`,
      package: crate,
      version,
      update: git
        ? `cargo install --git ${git} ${crate}`
        : `cargo install ${crate}`,
      latest: git ? undefined : () => cratesLatest(ctx, crate, version),
    };
  }
  if (RUSTUP.has(name))
    return {
      installer: "rustup",
      label: name === "rustup" ? "rustup" : "rustup (the toolchain's proxy)",
      update: name === "rustup" ? "rustup self update" : "rustup update",
    };
  return undefined;
};

/** go install: GOBIN or GOPATH/bin; `go version -m` reads the module and version built in. */
export const goInstall: Detector = (t, ctx) => {
  const gopath = (ctx.env.GOPATH || join(ctx.home, "go")).split(
    ctx.platform === "win32" ? ";" : ":",
  )[0]!;
  const bin = ctx.env.GOBIN || join(gopath, "bin");
  if (!inside(t.file, bin, ctx.platform === "win32")) return undefined;
  const r = ctx.run("go", ["version", "-m", t.real]);
  const path = r.out.match(/^\s*path\s+(\S+)/m)?.[1];
  const mod = r.out.match(/^\s*mod\s+(\S+)\s+(\S+)/m);
  const module = mod?.[1];
  const version = mod?.[2]?.replace(/^v/, "");
  const install: Install = {
    installer: "go",
    label: path ? `go install (${path})` : "go install",
    package: path,
    version: version === "(devel)" ? undefined : version,
    update: path ? `go install ${path}@latest` : undefined,
  };
  if (!path)
    return {
      ...install,
      note: r.ok
        ? "its build doesn't say which module it comes from"
        : "go isn't in PATH, to read which module it comes from",
    };
  return module && version
    ? {
        ...install,
        latest: async () => {
          const l = await goLatest(ctx, module, version);
          return { ...l, version: l.version.replace(/^v/, "") };
        },
      }
    : install;
};

/** mise's backends keep their tools in <backend>-<name>, which mise spells <backend>:<name>. */
const miseTool = (dir: string) =>
  dir.replace(
    /^(npm|cargo|pipx|go|ubi|aqua|github|gitlab|gem|http|spm|vfox)-/,
    "$1:",
  );

/** A tool mise or asdf installed: installs/<tool>/<version>/. */
export const versionManager: Detector = (t, ctx) => {
  const real = slash(t.real);
  const mise = real.match(/\/mise\/installs\/([^/]+)\/([^/]+)\//i);
  if (mise) {
    const [, dir, version] = mise as unknown as [string, string, string];
    const tool = miseTool(dir);
    return {
      installer: "mise",
      label: `mise (${tool})`,
      package: tool,
      version,
      update: `mise upgrade ${tool}`,
      latest: async () => {
        const v = ctx.run("mise", ["latest", tool]).out.trim();
        if (!v) throw new Error(`mise latest ${tool} gave nothing`);
        return up(v, version);
      },
    };
  }
  const asdf = real.match(/\/\.?asdf\/installs\/([^/]+)\/([^/]+)\//i);
  if (asdf) {
    const [, plugin, version] = asdf as unknown as [string, string, string];
    return {
      installer: "asdf",
      label: `asdf (${plugin})`,
      package: plugin,
      version,
      update: `asdf install ${plugin} latest && asdf set -u ${plugin} latest`,
      latest: async () => {
        const v = ctx.run("asdf", ["latest", plugin]).out.trim();
        if (!v) throw new Error(`asdf latest ${plugin} gave nothing`);
        return up(v, version);
      },
    };
  }
  return undefined;
};

/** A version manager's shim and the command that names the program it runs here. */
export function shimTool(file: string): "mise" | "asdf" | undefined {
  const f = slash(file);
  if (/\/mise\/shims\/[^/]+$/i.test(f)) return "mise";
  if (/\/\.?asdf\/shims\/[^/]+$/i.test(f)) return "asdf";
  return undefined;
}
