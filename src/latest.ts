// The latest version of a package, from its registry: npm, PyPI, crates.io, the Go module proxy,
// nodejs.org, GitHub releases. Installers that keep their own index (apt, brew, winget…) are asked
// where they are detected.
import type { Ctx, Latest } from "./model.ts";

/** The numbers of a version: "v1.2.3-rc1" → [1, 2, 3]; [] when it has none. */
const numbers = (v: string) =>
  (v.match(/\d+(\.\d+)*/)?.[0] ?? "").split(".").filter(Boolean).map(Number);

/** True when version `a` is newer than `b`, comparing their numbers (1.10 > 1.9). */
export function newer(a: string, b: string): boolean {
  const [x, y] = [numbers(a), numbers(b)];
  if (!x.length || !y.length) return false;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const [p, q] = [x[i] ?? 0, y[i] ?? 0];
    if (p !== q) return p > q;
  }
  return false;
}

/** A version found in a program's output: "gh version 2.106.0 (2025-…)" → 2.106.0. */
export const versionIn = (text: string) =>
  text.match(/\d+\.\d+(\.\d+)*([-+.][0-9A-Za-z.]+)?/)?.[0];

const latest = (version: string, current: string | undefined): Latest => ({
  version,
  newer: current !== undefined && newer(version, current),
});

function field(data: unknown, ...path: string[]): string {
  let v: unknown = data;
  for (const k of path) v = (v as Record<string, unknown> | null)?.[k];
  if (typeof v !== "string" || !v)
    throw new Error(`unexpected answer: no ${path.join(".")}`);
  return v;
}

export async function npmLatest(
  ctx: Ctx,
  pkg: string,
  current?: string,
): Promise<Latest> {
  const data = await ctx.fetchJson(
    `https://registry.npmjs.org/${pkg.replace("/", "%2F")}/latest`,
  );
  return latest(field(data, "version"), current);
}

export async function pypiLatest(
  ctx: Ctx,
  pkg: string,
  current?: string,
): Promise<Latest> {
  const data = await ctx.fetchJson(`https://pypi.org/pypi/${pkg}/json`);
  return latest(field(data, "info", "version"), current);
}

export async function cratesLatest(
  ctx: Ctx,
  crate: string,
  current?: string,
): Promise<Latest> {
  const data = await ctx.fetchJson(`https://crates.io/api/v1/crates/${crate}`);
  return latest(field(data, "crate", "max_stable_version"), current);
}

/** The Go module proxy spells capitals as !lowercase. */
export async function goLatest(
  ctx: Ctx,
  module: string,
  current?: string,
): Promise<Latest> {
  const escaped = module.replace(/[A-Z]/g, (c) => `!${c.toLowerCase()}`);
  const data = await ctx.fetchJson(
    `https://proxy.golang.org/${escaped}/@latest`,
  );
  return latest(field(data, "Version"), current);
}

export async function githubLatest(
  ctx: Ctx,
  repo: string,
  current?: string,
): Promise<Latest> {
  const data = await ctx.fetchJson(
    `https://api.github.com/repos/${repo}/releases/latest`,
  );
  return latest(field(data, "tag_name").replace(/^v/, ""), current);
}

/** The latest Node.js of the same major version: updating within it breaks nothing. */
export async function nodeLatest(ctx: Ctx, current: string): Promise<Latest> {
  const major = numbers(current)[0];
  const data = await ctx.fetchJson("https://nodejs.org/dist/index.json");
  if (!Array.isArray(data))
    throw new Error("unexpected answer from nodejs.org");
  // newest first
  for (const r of data as { version?: unknown }[])
    if (typeof r.version === "string" && numbers(r.version)[0] === major)
      return latest(r.version.replace(/^v/, ""), current);
  throw new Error(`nodejs.org lists no Node.js ${major}`);
}
