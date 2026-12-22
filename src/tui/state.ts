// What the interactive list shows, and how keys and the mouse change it. Pure: the terminal
// driver (terminal.ts) does the drawing and the work an Effect asks for.
import { type Entry, search } from "../list.ts";
import type { Report } from "../model.ts";

export interface State {
  entries: Entry[];
  /** The words entries must match; typed after /. */
  filter: string;
  /** Typing the filter. */
  typing: boolean;
  /** Index in the filtered entries. */
  cursor: number;
  /** First filtered entry on screen. */
  scroll: number;
  /** Rows on screen, set by the view. */
  pageSize: number;
  /** One program's full report, over the list: undefined while it is being made. */
  open?: { name: string; report?: Report };
  /** The about screen: the logo, the version, every key. */
  about?: boolean;
}

export interface Key {
  name?: string;
  /** The character typed, when it is one. */
  ch?: string;
  ctrl?: boolean;
}

export type Effect = { kind: "quit" } | { kind: "open"; name: string };

export type Mouse =
  | { kind: "row"; index: number }
  | { kind: "wheel"; lines: number }
  | { kind: "back" };

export function initialState(entries: Entry[], filter = ""): State {
  return { entries, filter, typing: false, cursor: 0, scroll: 0, pageSize: 20 };
}

export const shown = (s: State) => search(s.entries, s.filter);

const move = (s: State, to: number): State => ({
  ...s,
  cursor: Math.max(0, Math.min(to, shown(s).length - 1)),
});

function open(s: State): [State, Effect?] {
  const e = shown(s)[s.cursor];
  if (!e) return [s];
  return [
    { ...s, open: { name: e.name } },
    { kind: "open", name: e.name },
  ];
}

export function handleKey(s: State, k: Key): [State, Effect?] {
  if (k.ctrl && k.name === "c") return [s, { kind: "quit" }];
  if (s.about) {
    if (k.name === "q") return [s, { kind: "quit" }];
    if (
      k.ch === "?" ||
      ["escape", "return", "backspace", "left"].includes(k.name ?? "")
    )
      return [{ ...s, about: false }];
    return [s];
  }
  if (s.open) {
    if (k.name === "q") return [s, { kind: "quit" }];
    if (["escape", "return", "backspace", "left"].includes(k.name ?? ""))
      return [{ ...s, open: undefined }];
    return [s];
  }
  if (s.typing) {
    if (k.name === "return" || k.name === "down" || k.name === "up")
      return [
        move(
          { ...s, typing: false },
          s.cursor + (k.name === "down" ? 1 : k.name === "up" ? -1 : 0),
        ),
      ];
    if (k.name === "escape")
      return [{ ...s, typing: false, filter: "", cursor: 0, scroll: 0 }];
    if (k.name === "backspace")
      return [{ ...s, filter: s.filter.slice(0, -1), cursor: 0, scroll: 0 }];
    if (k.ch) return [{ ...s, filter: s.filter + k.ch, cursor: 0, scroll: 0 }];
    return [s];
  }
  switch (k.name) {
    case "up":
    case "k":
      return [move(s, s.cursor - 1)];
    case "down":
    case "j":
      return [move(s, s.cursor + 1)];
    case "pageup":
      return [move(s, s.cursor - s.pageSize)];
    case "pagedown":
      return [move(s, s.cursor + s.pageSize)];
    case "home":
      return [move(s, 0)];
    case "end":
      return [move(s, shown(s).length - 1)];
    case "return":
    case "right":
      return open(s);
    case "escape":
      return s.filter
        ? [{ ...s, filter: "", cursor: 0, scroll: 0 }]
        : [s, { kind: "quit" }];
    case "q":
      return [s, { kind: "quit" }];
  }
  if (k.ch === "/")
    return [{ ...s, typing: true, filter: "", cursor: 0, scroll: 0 }];
  if (k.ch === "?") return [{ ...s, about: true }];
  if (k.ch === "g") return [move(s, 0)];
  if (k.ch === "G") return [move(s, shown(s).length - 1)];
  return [s];
}

/** A click selects a row, a click on the selected one opens it; the wheel scrolls. */
export function handleMouse(s: State, m: Mouse): [State, Effect?] {
  if (m.kind === "back") return [{ ...s, open: undefined, about: false }];
  if (s.open || s.about) return [s];
  if (m.kind === "wheel") {
    const max = Math.max(0, shown(s).length - s.pageSize);
    const scroll = Math.max(0, Math.min(s.scroll + m.lines, max));
    const cursor = Math.max(
      scroll,
      Math.min(s.cursor, scroll + s.pageSize - 1),
    );
    return [{ ...s, scroll, cursor }];
  }
  if (m.index === s.cursor) return open({ ...s, typing: false });
  return [move({ ...s, typing: false }, m.index)];
}
