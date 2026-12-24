import type { Entry } from "./list.ts";
import type { Found, Install, Report } from "./model.ts";

export interface RenderOptions {
  home: string;
  color: boolean;
  /** PowerShell's words in the hints: Get-Command, not type */
  windows?: boolean;
}

export function paint(o: { color: boolean }) {
  const wrap = (code: string) => (s: string) =>
    o.color && s ? `\x1b[${code}m${s}\x1b[0m` : s;
  return {
    bold: wrap("1"),
    dim: wrap("2"),
    red: wrap("31"),
    green: wrap("32"),
    yellow: wrap("33"),
  };
}

/** `home` written as ~, at the start of a path. */
export function tilde(s: string, home: string): string {
  if (!home || home === "/") return s;
  const esc = home.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return s.replace(
    new RegExp(`(^|[:=\\s])${esc}(?=[/\\\\]|:|$|\\s)`, "g"),
    "$1~",
  );
}

function version(i: Install, o: RenderOptions): string {
  const c = paint(o);
  if (!i.version) return c.dim("(version unknown)");
  const from =
    i.versionFrom === "--version"
      ? " (its --version)"
      : i.versionFrom === "file properties"
        ? " (its file properties)"
        : "";
  return i.version + c.dim(from);
}

function where(f: Found, o: RenderOptions): string {
  const c = paint(o);
  const t = (p: string) => tilde(p, o.home);
  const chain = (links: string[]) =>
    links.map((l) => c.dim(" → ") + t(l)).join("");
  return f.shimFor
    ? `${t(f.file)}${c.dim(", a shim for ")}${t(f.shimFor)}`
    : t(f.file) + chain(f.links);
}

export function render(r: Report, o: RenderOptions): string {
  const c = paint(o);
  const [first, ...hidden] = r.found;
  if (!first) return c.red(`${r.name} is not in PATH`);
  const i = first.install;
  const out = [
    `${c.bold(r.name)} ${version(i, o)} ${c.dim("·")} ${i.label}`,
    `  ${where(first, o)}${c.dim(` (PATH #${first.index})`)}`,
  ];
  if (i.note) out.push(c.dim(`  ${tilde(i.note, o.home)}`));
  const l = r.latest;
  if (l && "error" in l)
    out.push(c.dim(`? couldn't check for a newer version: ${l.error}`));
  else if (l?.newer) out.push(c.yellow(`! ${l.version} is available`));
  else if (l && i.version) out.push(c.green("✓ the latest version"));
  else if (l) out.push(`  latest: ${l.version}`);
  const update = (l && !("error" in l) && l.update) || i.update;
  if (update) out.push(`  ${c.dim("update:")} ${update}`);
  if (hidden.length)
    out.push(
      "",
      "Also in PATH, hidden by it:",
      ...hidden.map((f) =>
        f.sameAs
          ? `  ${tilde(f.file, o.home)}${c.dim(` (PATH #${f.index}), the same file`)}`
          : `  ${where(f, o)}${c.dim(` (PATH #${f.index}) · ${f.install.version ?? "version unknown"} · ${f.install.label}`)}`,
      ),
    );
  out.push(
    "",
    c.dim(
      `Aliases, functions and builtins come before PATH: ${o.windows ? "Get-Command" : "type"} ${r.name} shows them.`,
    ),
    c.dim(
      "Who put each directory in PATH, and where: npx @michelsalib/envhound path",
    ),
  );
  return out.join("\n");
}

/** Every program, one per line, in columns: for `apphound` piped. */
export function renderList(entries: Entry[], o: RenderOptions): string {
  const rows = [
    ["NAME", "VERSION", "INSTALLED BY", "RUNS"],
    ...entries.map((e) => [
      e.name,
      e.install.version ?? "",
      e.install.label,
      tilde(e.shimFor ?? e.links.at(-1) ?? e.file, o.home),
    ]),
  ];
  const w = [0, 1, 2].map((i) => Math.max(...rows.map((r) => r[i]!.length)));
  return rows
    .map((r) => r.map((v, i) => (i < 3 ? v.padEnd(w[i]!) : v)).join("  "))
    .join("\n");
}

/** The report as --json prints it: Install's latest() is a function, so JSON leaves it out. */
export const json = (r: Report) => JSON.stringify(r, null, 2);
