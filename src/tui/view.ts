// Draws a State as exactly `height` lines of at most `width` columns.
import { render as renderReport, tilde } from "../format.ts";
import { TAGLINE_LINES } from "../help.ts";
import { banner } from "../logo.ts";
import type { Entry } from "../list.ts";
import { type Mouse, type State, shown } from "./state.ts";

export interface Style {
  color: boolean;
  home: string;
  /** 24-bit colour for the logo; otherwise xterm-256 colours */
  truecolor: boolean;
  version: string;
}

const code = (c: string, on: boolean) => (s: string) =>
  on && s ? `\x1b[${c}m${s}\x1b[0m` : s;

/** Cut or pad plain text to exactly `w` columns. */
function cell(s: string, w: number): string {
  if (w <= 0) return "";
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  const chars = [...s.replace(/[\x00-\x1f\x7f]/g, " ")];
  return chars.length > w
    ? `${chars.slice(0, w - 1).join("")}…`
    : chars.join("").padEnd(w);
}

// eslint-disable-next-line no-control-regex -- matching escape sequences is the point
const COLOUR = /\x1b\[[0-9;]*m/g;

/** Visible width: without colour codes. */
const visible = (s: string) => [...s.replace(COLOUR, "")].length;

/** Lines above and below the rows: title, header; the selected one's path, the keys. */
const TOP = 2;
const BOTTOM = 2;

/** Keep the cursor on screen. */
export function keepScroll(s: State, height: number): State {
  const page = Math.max(1, height - TOP - BOTTOM);
  let scroll = Math.min(s.scroll, Math.max(0, shown(s).length - page));
  if (s.cursor < scroll) scroll = s.cursor;
  if (s.cursor >= scroll + page) scroll = s.cursor - page + 1;
  return { ...s, scroll: Math.max(0, scroll), pageSize: page };
}

function columns(width: number) {
  const name = Math.min(24, Math.max(10, Math.floor(width * 0.2)));
  const version = Math.min(16, Math.max(8, Math.floor(width * 0.12)));
  const by = Math.min(36, Math.max(12, Math.floor(width * 0.28)));
  return {
    name,
    version,
    by,
    path: Math.max(0, width - name - version - by - 3),
  };
}

function row(e: Entry, width: number, home: string): string {
  const w = columns(width);
  const path = tilde(e.shimFor ?? e.links.at(-1) ?? e.file, home);
  const more = e.copies > 1 ? ` (+${e.copies - 1})` : "";
  return [
    cell(e.name, w.name),
    cell(e.install.version ?? "", w.version),
    cell(e.install.label, w.by),
    cell(path + more, w.path),
  ].join(" ");
}

export function render(
  s: State,
  width: number,
  height: number,
  st: Style,
): string[] {
  const c = {
    bold: code("1", st.color),
    dim: code("2", st.color),
    inverse: code("7", st.color),
  };
  if (s.about) return aboutView(width, height, st);
  if (s.open) return openView(s, width, height, st);
  const list = shown(s);
  const count =
    list.length === s.entries.length
      ? `${s.entries.length} programs in PATH`
      : `${list.length} of ${s.entries.length} programs`;
  const w = columns(width);
  const lines = [
    `${c.bold("apphound")}  ${count}${s.filter ? c.dim(` matching "${s.filter}"`) : ""}`,
    c.dim(
      [
        cell("NAME", w.name),
        cell("VERSION", w.version),
        cell("INSTALLED BY", w.by),
        cell("RUNS", w.path),
      ].join(" "),
    ),
  ];
  for (let i = s.scroll; i < s.scroll + s.pageSize; i++) {
    const e = list[i];
    if (!e) lines.push("");
    else if (i === s.cursor) lines.push(c.inverse(row(e, width, st.home)));
    else lines.push(row(e, width, st.home));
  }
  const sel = list[s.cursor];
  lines.push(
    sel
      ? c.dim(
          cell(
            `${tilde(sel.file, st.home)}${sel.links.map((l) => ` → ${tilde(l, st.home)}`).join("")}`,
            width,
          ),
        )
      : c.dim(s.filter ? "nothing matches" : ""),
  );
  lines.push(
    s.typing
      ? `/${s.filter}${c.inverse(" ")}  ${c.dim("enter keep  esc clear")}`
      : c.dim(
          cell(
            `↑↓ move  / search  enter details${s.filter ? "  esc clear search" : ""}  ? about  q quit`,
            width,
          ),
        ),
  );
  return lines;
}

/** One program's report, as `apphound NAME` prints it. */
function openView(
  s: State,
  width: number,
  height: number,
  st: Style,
): string[] {
  const dim = code("2", st.color);
  const open = s.open!;
  const body = open.report
    ? renderReport(open.report, {
        home: st.home,
        color: st.color,
        windows: process.platform === "win32",
      }).split("\n")
    : [
        dim(
          `checking ${open.name}: its installer, its version, the latest one…`,
        ),
      ];
  const lines = [`${code("1", st.color)("apphound")} ${open.name}`, "", ...body]
    .slice(0, height - 1)
    .map((l) => (visible(l) > width ? cell(l.replace(COLOUR, ""), width) : l));
  while (lines.length < height - 1) lines.push("");
  lines.push(dim("esc back  q quit"));
  return lines;
}

const ABOUT = [
  "Keys",
  "  ↑↓ PgUp PgDn Home End  move",
  "  /                      search: name, installer, package, version or path",
  "  enter, or a click      one program: its copies, whether a newer version",
  "                         exists, and the command that updates it",
  "  esc                    back, or clear the search",
  "  ?                      this screen",
  "  q                      quit",
  "",
  "From the same pack",
  "  envhound  which startup file sets each variable      npx @michelsalib/envhound",
  "  nethound  what listens on each port, who reaches it  npx @michelsalib/nethound",
  "",
  "MIT license · Michel Salib",
];

/** The logo with the version beside it, then the keys and the pack; without the logo when it doesn't fit. */
function aboutView(width: number, height: number, st: Style): string[] {
  const dim = code("2", st.color);
  const head = [
    `${code("1", st.color)("apphound")} ${st.version}`,
    "",
    ...TAGLINE_LINES,
  ];
  const logo = banner(head, {
    color: st.color,
    truecolor: st.truecolor,
    columns: width,
  })
    .trimEnd()
    .split("\n");
  const body = ABOUT.map((l) =>
    l && !l.startsWith(" ") ? code("1", st.color)(l) : l,
  );
  const full = [...logo, "", ...body];
  const lines = (
    full.length <= height - 1
      ? full
      : [...head.map((l) => `  ${l}`), "", ...body]
  )
    .slice(0, height - 1)
    .map((l) => (visible(l) > width ? cell(l.replace(COLOUR, ""), width) : l));
  while (lines.length < height - 1) lines.push("");
  lines.push(dim("esc back  q quit"));
  return lines;
}

/** What a click on line y is on. */
export function hitTest(
  s: State,
  height: number,
  y: number,
): Mouse | undefined {
  if (s.open || s.about) return y === height - 1 ? { kind: "back" } : undefined;
  const index = s.scroll + y - TOP;
  if (y < TOP || y >= height - BOTTOM || index >= shown(s).length)
    return undefined;
  return { kind: "row", index };
}
