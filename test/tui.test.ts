import { beforeAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import type { Entry } from "../src/list.ts";
import {
  type Effect,
  handleKey,
  handleMouse,
  initialState,
  type Key,
  type State,
} from "../src/tui/state.ts";
import { parseMouse } from "../src/tui/terminal.ts";
import { hitTest, keepScroll, render } from "../src/tui/view.ts";
import { tree } from "./helpers.ts";

const entry = (name: string, version?: string): Entry => ({
  name,
  file: `/usr/bin/${name}`,
  dir: "/usr/bin",
  index: 1,
  links: [],
  copies: 1,
  install: { installer: "apt", label: `apt (package ${name})`, version },
});

const entries = ["awk", "gh", "git", "jq", "node", "sed"].map((n) =>
  entry(n, "1.0"),
);

/** Plays keys: a string is typed, as readline reports it (a letter's name is the letter); a Key is pressed. */
function play(s: State, ...keys: (string | Key)[]) {
  let effect: Effect | undefined;
  for (const k of keys)
    for (const key of typeof k === "string"
      ? [...k].map((ch) => ({
          ch,
          name: /[a-z]/i.test(ch) ? ch.toLowerCase() : undefined,
        }))
      : [k])
      [s, effect] = handleKey(s, key);
  return { s, effect };
}

test("/ searches as you type; enter keeps the search, then opens the selected one", () => {
  let { s } = play(initialState(entries), "/gi");
  expect(s.typing).toBe(true);
  ({ s } = play(s, { name: "return" }));
  expect(s.typing).toBe(false);
  expect(s.filter).toBe("gi");
  const { s: opened, effect } = play(s, { name: "return" });
  expect(effect).toEqual({ kind: "open", name: "git" });
  expect(opened.open).toEqual({ name: "git" });
  // esc closes it, esc again clears the search, then quits
  const back = play(opened, { name: "escape" }).s;
  expect(back.open).toBeUndefined();
  const cleared = play(back, { name: "escape" }).s;
  expect(cleared.filter).toBe("");
  expect(play(cleared, { name: "escape" }).effect).toEqual({ kind: "quit" });
});

test("/ starts a new search", () => {
  const { s } = play(initialState(entries), "/gh", { name: "return" }, "/js");
  expect(s.filter).toBe("js");
});

test("arrows move within the list; q and ctrl-c quit", () => {
  const s = play(
    initialState(entries),
    { name: "down" },
    { name: "down" },
    { name: "end" },
    { name: "down" },
  ).s;
  expect(s.cursor).toBe(entries.length - 1);
  expect(play(s, { name: "up" }).s.cursor).toBe(entries.length - 2);
  expect(play(s, "q").effect).toEqual({ kind: "quit" });
  expect(play(s, { name: "c", ctrl: true }).effect).toEqual({ kind: "quit" });
});

test("a click selects a row, a second click opens it", () => {
  const s = keepScroll(initialState(entries), 12);
  const hit = hitTest(s, 12, 3);
  expect(hit).toEqual({ kind: "row", index: 1 });
  const [selected] = handleMouse(s, hit!);
  expect(selected.cursor).toBe(1);
  expect(handleMouse(selected, hit!)[1]).toEqual({ kind: "open", name: "gh" });
  expect(hitTest(s, 12, 0)).toBeUndefined();
});

test("render: a header, a row per program, the selected one's path, the keys", () => {
  const s = keepScroll(
    play(initialState(entries), "/g", { name: "return" }).s,
    8,
  );
  const lines = render(s, 80, 8, {
    color: false,
    home: "/home/me",
    truecolor: false,
    version: "1.2.3",
  });
  expect(lines).toHaveLength(8);
  expect(lines[0]).toBe('apphound  2 of 6 programs matching "g"');
  expect(lines[2]).toStartWith("gh ");
  expect(lines[3]).toStartWith("git ");
  expect(lines[6]!.trim()).toBe("/usr/bin/gh");
  expect(lines[7]).toContain("/ search");
  for (const l of lines) expect([...l].length).toBeLessThanOrEqual(80);
});

test("? opens the about screen: the logo, the version, every key; ? or esc closes it", () => {
  const { s } = play(initialState(entries), "?");
  expect(s.about).toBe(true);
  const style = {
    color: false,
    home: "/home/me",
    truecolor: false,
    version: "1.2.3",
  };
  const tall = render(s, 100, 40, style);
  expect(tall).toHaveLength(40);
  expect(tall.some((l) => /[▀▄█].*apphound 1\.2\.3$/.test(l))).toBe(true);
  expect(tall.join("\n")).toContain("npx @michelsalib/nethound");
  // too short for the logo: the text alone
  const short = render(s, 100, 22, style);
  expect(short[0]).toBe("  apphound 1.2.3");
  expect(play(s, "?").s.about).toBe(false);
  expect(play(s, { name: "escape" }).s.about).toBe(false);
  expect(play(s, "q").effect).toEqual({ kind: "quit" });
});

test("parseMouse takes SGR reports out of the keys, keeping one cut short", () => {
  expect(parseMouse("a\x1b[<0;5;3Mb\x1b[<0;5;3m\x1b[<6")).toEqual({
    keys: "ab",
    events: [
      { button: 0, x: 4, y: 2, release: false },
      { button: 0, x: 4, y: 2, release: true },
    ],
    pending: "\x1b[<6",
  });
});

const root = join(import.meta.dir, "..");
const python = Bun.which("python3");
const node = Bun.which("node");

beforeAll(() => {
  spawnSync("bun", ["run", "build"], { cwd: root });
});

test.skipIf(!python || !node || process.platform === "win32")(
  "in a terminal: search, open, back, quit",
  () => {
    const dir = tree({
      "bin/hound-alpha": { exec: "#!/bin/sh\necho hound-alpha 1.2.3\n" },
      "bin/hound-beta": { exec: "#!/bin/sh\necho hound-beta 4.5.6\n" },
    });
    const steps = [
      ["wait", "2 programs in PATH"],
      ["send", "/beta"],
      ["wait", "1 of 2"],
      ["send", "\r"],
      ["sleep", 0.1],
      ["send", "\r"],
      ["wait", "no installer knows it"],
      ["send", "q"],
    ];
    const r = spawnSync(
      python!,
      [
        "-I",
        "scripts/pty.py",
        "100",
        "12",
        JSON.stringify(steps),
        node!,
        "dist/apphound.js",
      ],
      {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, PATH: join(dir, "bin"), HOME: dir },
        timeout: 20_000,
      },
    );
    expect(r.stderr).toBe("");
    const out = (JSON.parse(r.stdout) as [number, string][])
      .map(([, t]) => t)
      .join("");
    // eslint-disable-next-line no-control-regex -- removing colour codes is the point
    expect(out.replace(/\x1b\[[0-9;]*m/g, "")).toContain(
      "hound-beta 4.5.6 (its --version)",
    );
    // the alternate screen is left, so the terminal is as it was
    expect(out).toEndWith("\x1b[?1049l");
  },
);
