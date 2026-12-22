import { expect, test } from "bun:test";
import { banner } from "../src/logo.ts";

test("banner puts the text beside the logo, or under it on a narrow terminal", () => {
  const wide = banner(["apphound 1.2.3"], {
    color: false,
    truecolor: false,
    columns: 100,
  });
  const line = wide.split("\n").find((l) => l.includes("apphound"))!;
  expect(line).toMatch(/[▀▄█].*apphound 1\.2\.3$/);
  const narrow = banner(["apphound 1.2.3"], {
    color: false,
    truecolor: false,
    columns: 30,
  });
  expect(narrow.trimEnd().split("\n").at(-1)).toBe("  apphound 1.2.3");
});

test("in colour, 24-bit or the closest xterm-256 colours", () => {
  const o = { columns: 100, color: true };
  expect(banner(["x"], { ...o, truecolor: true })).toContain("38;2;224;138;58");
  expect(banner(["x"], { ...o, truecolor: false })).toContain("38;5;173");
});
