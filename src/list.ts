// Every command in PATH with how it was installed, fast enough to list thousands: the system's
// package database is read once for all of them, and nothing slow runs per program (no program's
// --version, no winget, no network). Opening one gives its full report.
import { describe } from "./detect.ts";
import { bare } from "./files.ts";
import type { Ctx, Found, RunResult } from "./model.ts";
import { listCommands, real } from "./path.ts";
import { candidates } from "./system.ts";

export interface Entry extends Found {
  name: string;
  /** How many files PATH finds for it: the first runs, the others are hidden. */
  copies: number;
}

const ok = (out: string): RunResult => ({ ok: true, out, err: "" });
const no: RunResult = { ok: false, out: "", err: "" };

/** Which package owns each path, and each package's version, read in one go. */
interface Owners {
  tool: "dpkg" | "rpm" | "pacman";
  owner: Map<string, string>;
  version: Map<string, string>;
}

function owners(ctx: Ctx, paths: string[]): Owners | undefined {
  const lines = (r: RunResult) => r.out.split("\n").filter(Boolean);
  const dpkg = ctx.run("dpkg-query", ["-S", ...paths]);
  // exit 1 when one path has no package; it still prints the others
  if (dpkg.out || dpkg.err.includes("no path found")) {
    const owner = new Map<string, string>();
    for (const l of lines(dpkg)) {
      const m = l.match(/^([^\s:,]+(?::[a-z0-9]+)?): (\/.*)$/);
      if (m && !l.startsWith("diversion by")) owner.set(m[2]!, m[1]!);
    }
    const version = new Map(
      lines(
        ctx.run("dpkg-query", ["-W", "-f=${binary:Package}\t${Version}\n"]),
      ).map((l) => l.split("\t") as [string, string]),
    );
    return { tool: "dpkg", owner, version };
  }
  const rpm = ctx.run("rpm", [
    "-qa",
    "--qf",
    "[%{FILENAMES}\t%{NAME}\t%{EVR}\n]",
  ]);
  if (rpm.ok) {
    const owner = new Map<string, string>();
    const version = new Map<string, string>();
    for (const l of lines(rpm)) {
      const [path, name, evr] = l.split("\t");
      if (!path || !name || !evr) continue;
      owner.set(path, name);
      version.set(name, evr);
    }
    return { tool: "rpm", owner, version };
  }
  const pacman = ctx.run("pacman", ["-Ql"]);
  if (pacman.ok) {
    const owner = new Map<string, string>();
    for (const l of lines(pacman)) {
      const i = l.indexOf(" ");
      owner.set(l.slice(i + 1), l.slice(0, i));
    }
    const version = new Map(
      lines(ctx.run("pacman", ["-Q"])).map(
        (l) => l.split(" ") as [string, string],
      ),
    );
    return { tool: "pacman", owner, version };
  }
  return undefined;
}

/**
 * A Ctx for listing: the package database questions the detectors ask are answered from `owners`,
 * Windows' installed programs are read once, and what is slow per program fails at once.
 */
export function listCtx(ctx: Ctx, paths: string[]): Ctx {
  const db = ctx.platform === "linux" ? owners(ctx, paths) : undefined;
  const memo = new Map<string, RunResult>();
  const run = (cmd: string, args: string[]): RunResult => {
    if (db && cmd === "dpkg-query" && args[0] === "-S")
      return ok(
        args
          .slice(1)
          .flatMap((p) =>
            db.owner.has(p) ? [`${db.owner.get(p)}: ${p}\n`] : [],
          )
          .join(""),
      );
    if (db && cmd === "dpkg-query" && args[0] === "-W") {
      const v = db.version.get(args.at(-1)!);
      return v ? ok(v) : no;
    }
    if (db && cmd === "rpm") {
      const pkg = db.owner.get(args.at(-1)!);
      return pkg ? ok(`${pkg}\t${db.version.get(pkg)}\n`) : no;
    }
    if (db && cmd === "pacman" && args[0] === "-Qo") {
      const pkg = db.owner.get(args[1]!);
      return pkg
        ? ok(`${args[1]} is owned by ${pkg} ${db.version.get(pkg)}\n`)
        : no;
    }
    // a program's own --version, winget, an .exe's file properties: only for the one opened
    if (args[0] === "--version" || cmd === "winget") return no;
    if (cmd === "powershell.exe" && !args.at(-1)?.includes("Uninstall"))
      return no;
    const key = [cmd, ...args].join("\0");
    if (!memo.has(key)) memo.set(key, ctx.run(cmd, args));
    return memo.get(key)!;
  };
  return { ...ctx, run };
}

/** Every command in PATH, the file that runs for each, and how it was installed; by name. */
export function listInstalls(ctx: Ctx): Entry[] {
  const all = [...listCommands(ctx.env, ctx.platform)];
  const paths = all.flatMap(([name, [m]]) =>
    candidates({ name, file: m!.file, links: m!.links, real: real(m!) }),
  );
  const quick = listCtx(ctx, paths);
  return all
    .map(([key, matches]) => {
      const m = matches[0]!;
      const name = ctx.platform === "win32" ? bare(m.file) : key;
      return { ...describe(m, name, quick), name, copies: matches.length };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The entries that match every word of `filter`, in their name, installer, package, version or
 * path; those whose name matches first: the name itself, then names starting with it.
 */
export function search(entries: Entry[], filter: string): Entry[] {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  const rank = (e: Entry) => {
    const name = e.name.toLowerCase();
    if (words.length > 1) return 3;
    const w = words[0]!;
    return name === w || bare(name) === w
      ? 0
      : name.startsWith(w)
        ? 1
        : name.includes(w)
          ? 2
          : 3;
  };
  return entries
    .filter((e) => {
      const text = [
        e.name,
        e.install.installer,
        e.install.package,
        e.install.version,
        e.shimFor ?? e.links.at(-1) ?? e.file,
      ]
        .join(" ")
        .toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .map((e) => ({ e, r: rank(e) }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.e);
}
