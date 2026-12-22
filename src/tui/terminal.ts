// Terminal driver for the interactive list: raw keys and mouse in, full redraws out, on the
// alternate screen so the user's scrollback is left as it was. As envhound's edit does.
import { emitKeypressEvents } from "node:readline";
import { PassThrough } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import type { Entry } from "../list.ts";
import type { Report } from "../model.ts";
import {
  type Effect,
  handleKey,
  handleMouse,
  initialState,
  type Key,
  type State,
} from "./state.ts";
import { hitTest, keepScroll, render, type Style } from "./view.ts";

// alternate screen, hide cursor, report clicks and the wheel (SGR encoding, any width)
const ENTER = "\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h";
const LEAVE = "\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[?1049l";

export interface MouseEvent {
  /** xterm's button code: 0 left, 64/65 wheel up/down, +4/8/16 shift/alt/ctrl */
  button: number;
  x: number;
  y: number;
  release: boolean;
}

// SGR: ESC [ < b ; x ; y M (press) or m (release)
// eslint-disable-next-line no-control-regex -- matching escape sequences is the point
const MOUSE_SEQ = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g;
// eslint-disable-next-line no-control-regex -- matching escape sequences is the point
const PARTIAL = /\x1b\[<[\d;]*$/;

/** Mouse reports out of terminal input, so readline doesn't take them for keys; `pending` is one cut short. */
export function parseMouse(input: string): {
  keys: string;
  events: MouseEvent[];
  pending: string;
} {
  const events: MouseEvent[] = [];
  const keys = input.replace(MOUSE_SEQ, (_, b, x, y, end) => {
    events.push({
      button: Number(b),
      x: Number(x) - 1,
      y: Number(y) - 1,
      release: end === "m",
    });
    return "";
  });
  const cut = PARTIAL.exec(keys);
  return cut
    ? { keys: keys.slice(0, cut.index), events, pending: cut[0] }
    : { keys, events, pending: "" };
}

/** Runs the list until the user quits. `open` makes one program's report. */
export function runList(
  entries: Entry[],
  open: (name: string) => Promise<Report>,
  opts: Style & { filter?: string },
): Promise<void> {
  const stdin = process.stdin;
  const stdout = process.stdout;
  let state: State = initialState(entries, opts.filter);
  let height = 24;

  return new Promise((resolve, reject) => {
    const draw = () => {
      // the last column stays empty: after a full-width line, some terminals let \x1b[K erase it
      const width = Math.max(20, (stdout.columns || 80) - 1);
      height = stdout.rows || 24;
      state = keepScroll(state, height);
      const lines = render(state, width, height, opts);
      stdout.write(
        `\x1b[H${lines.map((l) => `${l}\x1b[K`).join("\r\n")}\x1b[J`,
      );
    };
    const finish = (error?: unknown) => {
      stdin.off("data", onData);
      stdout.off("resize", draw);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write(LEAVE);
      if (error) reject(error);
      else resolve();
    };
    const effect = (e?: Effect) => {
      if (e?.kind === "quit") return finish();
      draw();
      if (e?.kind !== "open") return;
      // drawn first: detecting may take seconds (winget), and asking registries more
      const name = e.name;
      setTimeout(() =>
        open(name).then(
          (report) => {
            if (state.open?.name !== name) return;
            state = { ...state, open: { name, report } };
            draw();
          },
          (err) => finish(err),
        ),
      );
    };
    const apply = (step: () => [State, Effect?]) => {
      try {
        const [next, e] = step();
        state = next;
        effect(e);
      } catch (err) {
        finish(err);
      }
    };

    const onKey = (
      str: string | undefined,
      key: { name?: string; ctrl?: boolean; meta?: boolean } | undefined,
    ) => {
      const ch =
        str &&
        !key?.ctrl &&
        !key?.meta &&
        [...str].length === 1 &&
        str >= " " &&
        str !== "\x7f"
          ? str
          : undefined;
      const k: Key = { name: key?.name, ch, ctrl: key?.ctrl };
      apply(() => handleKey(state, k));
    };

    // a click is a left press and its release on the same cell
    let press: { x: number; y: number } | undefined;
    const onMouse = (m: MouseEvent) => {
      if (m.button & 64 && !m.release)
        return apply(() =>
          handleMouse(state, { kind: "wheel", lines: m.button & 1 ? 3 : -3 }),
        );
      if (!m.release) {
        press = (m.button & 35) === 0 ? { x: m.x, y: m.y } : undefined;
        return;
      }
      const from = press;
      press = undefined;
      if (!from || from.x !== m.x || from.y !== m.y) return;
      const hit = hitTest(state, height, m.y);
      if (hit) apply(() => handleMouse(state, hit));
    };

    const keys = new PassThrough();
    const decoder = new StringDecoder("utf8");
    let pending = "";
    const onData = (chunk: Buffer) => {
      const input = parseMouse(pending + decoder.write(chunk));
      pending = input.pending;
      if (input.keys) keys.write(input.keys);
      for (const m of input.events) onMouse(m);
    };

    emitKeypressEvents(keys);
    keys.on("keypress", onKey);
    stdin.on("data", onData);
    stdout.on("resize", draw);
    stdout.write(ENTER);
    stdin.setRawMode(true);
    stdin.resume();
    draw();
  });
}
