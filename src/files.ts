// Small file helpers for detection: none throws, a missing or unreadable file is undefined.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Forward slashes, so one pattern matches Windows and POSIX paths. */
export const slash = (p: string) => p.replaceAll("\\", "/");

export function readText(file: string, max = 1 << 20): string | undefined {
  try {
    if (statSync(file).size > max) return undefined;
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

export function readJson(file: string): unknown {
  const text = readText(file, 16 << 20);
  try {
    return text === undefined
      ? undefined
      : JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return undefined;
  }
}

export function list(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

export function exists(path: string): boolean {
  try {
    statSync(path);
    return true;
  } catch {
    return false;
  }
}

/** `dir/<pattern>` where one level is a glob like python3.*: only a prefix and a suffix. */
export function glob(dir: string, prefix: string, suffix = ""): string[] {
  return list(dir)
    .filter((f) => f.startsWith(prefix) && f.endsWith(suffix))
    .map((f) => join(dir, f));
}

/** True when `path` is `dir` or inside it; ignoring case on Windows. */
export function inside(path: string, dir: string, windows: boolean): boolean {
  const norm = (p: string) => {
    const s = slash(p).replace(/\/+$/, "");
    return windows ? s.toLowerCase() : s;
  };
  const [p, d] = [norm(path), norm(dir)];
  return p === d || p.startsWith(`${d}/`);
}

/** The name without a Windows program extension: gh.exe → gh. */
export const bare = (file: string) =>
  (slash(file).split("/").at(-1) ?? "").replace(
    /\.(exe|cmd|bat|com|ps1)$/i,
    "",
  );
