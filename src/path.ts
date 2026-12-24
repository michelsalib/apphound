// Where a command lives: every file PATH finds for it, in the order the shell searches, and the
// symlinks each one goes through. On Windows, with each PATHEXT extension, as cmd tries them.
import {
  accessSync,
  closeSync,
  constants,
  type Dirent,
  lstatSync,
  openSync,
  readSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  statSync,
} from "node:fs";
import { dirname, extname, join, resolve, win32 } from "node:path";
import type { Env } from "./model.ts";

export interface Match {
  file: string;
  dir: string;
  /** Its PATH entry's position, from 1, as in `echo $PATH`. */
  index: number;
  /** Each symlink the file goes through, ending with the real file; empty when it is one. */
  links: string[];
}

/** PATH's entries, in order, without empty and repeated ones, each with its position from 1. */
export function pathDirs(
  env: Env,
  platform: NodeJS.Platform,
): { dir: string; index: number }[] {
  const windows = platform === "win32";
  const raw = (windows ? (env.Path ?? env.PATH) : env.PATH) ?? "";
  const sep = windows ? ";" : ":";
  const seen = new Set<string>();
  const dirs: { dir: string; index: number }[] = [];
  for (const [i, d] of raw.split(sep).entries()) {
    const dir = windows ? d.replace(/^"(.*)"$/, "$1") : d;
    const key = windows
      ? win32
          .normalize(dir)
          .toLowerCase()
          .replace(/[\\/]+$/, "")
      : dir;
    if (!dir || seen.has(key)) continue;
    seen.add(key);
    dirs.push({ dir, index: i + 1 });
  }
  return dirs;
}

function names(command: string, env: Env, platform: NodeJS.Platform): string[] {
  if (platform !== "win32") return [command];
  const exts = (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD")
    .split(";")
    .filter(Boolean);
  const hasExt = exts.some((e) =>
    command.toUpperCase().endsWith(e.toUpperCase()),
  );
  return [
    ...(hasExt ? [command] : []),
    ...exts.map((e) => command + e.toLowerCase()),
  ];
}

function runnable(file: string, platform: NodeJS.Platform): boolean {
  try {
    // a Store app's alias is a link that can't be followed (EACCES): it is still a program
    if (
      platform === "win32" &&
      /[\\/]WindowsApps[\\/][^\\/]+$/i.test(file) &&
      lstatSync(file).isSymbolicLink()
    )
      return true;
    if (!statSync(file).isFile()) return false;
    if (platform !== "win32") accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** The symlinks `file` goes through, one hop at a time, then the real file if a directory was a link. */
export function links(file: string): string[] {
  const hops: string[] = [];
  let cur = file;
  for (let i = 0; i < 40; i++) {
    try {
      if (!lstatSync(cur).isSymbolicLink()) break;
      cur = resolve(dirname(cur), readlinkSync(cur));
      hops.push(cur);
    } catch {
      break;
    }
  }
  try {
    const real = realpathSync(file);
    if (real !== (hops.at(-1) ?? file)) hops.push(real);
  } catch {
    // a broken link: no real file
  }
  return hops;
}

/** Every file `command` resolves to in PATH, in the order the shell searches. */
export function findCommand(
  command: string,
  env: Env,
  platform: NodeJS.Platform,
): Match[] {
  return pathDirs(env, platform).flatMap(({ dir, index }) =>
    names(command, env, platform)
      .map((n) => join(dir, n))
      .filter((f) => runnable(f, platform))
      .map((file) => ({ file, dir, index, links: links(file) })),
  );
}

/** The file that runs: the last link, or the file itself. */
export const real = (m: { file: string; links: string[] }) =>
  m.links.at(-1) ?? m.file;

/** True for a file without an extension that starts with #!: a script. */
function script(file: string): boolean {
  if (extname(file)) return false;
  const buf = Buffer.alloc(2);
  let fd: number | undefined;
  try {
    fd = openSync(file, "r");
    return readSync(fd, buf, 0, 2, 0) === 2 && buf.toString() === "#!";
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Every runnable file in PATH, in PATH order, with the name it is run by. */
function* pathFiles(
  env: Env,
  platform: NodeJS.Platform,
): Generator<{
  name: string;
  file: string;
  dir: string;
  index: number;
  drive: boolean;
}> {
  const windows = platform === "win32";
  const exts = (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD")
    .split(";")
    .filter(Boolean)
    .map((e) => e.toLowerCase());
  for (const { dir, index } of pathDirs(env, platform)) {
    // from WSL, a stat on a Windows drive takes milliseconds: there, a file's name says it runs
    const drive = platform === "linux" && /^\/mnt\/[a-z]\//.test(dir);
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      let name = e.name;
      if (windows) {
        const ext = extname(name).toLowerCase();
        if (!exts.includes(ext)) continue;
        name = name.slice(0, -ext.length).toLowerCase();
      }
      const file = join(dir, e.name);
      if (drive) {
        if (!e.isFile() || !(/\.exe$/i.test(e.name) || script(file))) continue;
      } else if (!runnable(file, platform)) continue;
      yield { name, file, dir, index, drive };
    }
  }
}

/** Every command in PATH, by name, with each file it resolves to in PATH order. */
export function listCommands(
  env: Env,
  platform: NodeJS.Platform,
): Map<string, Match[]> {
  const all = new Map<string, Match[]>();
  for (const { name, file, dir, index, drive } of pathFiles(env, platform)) {
    const m = { file, dir, index, links: drive ? [] : links(file) };
    const list = all.get(name);
    if (list) list.push(m);
    else all.set(name, [m]);
  }
  return all;
}

/** The names of every command in PATH, sorted: what <Tab> offers. */
export function commandNames(env: Env, platform: NodeJS.Platform): string[] {
  return [...new Set([...pathFiles(env, platform)].map((f) => f.name))].sort();
}
