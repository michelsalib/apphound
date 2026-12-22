import { expect, test } from "bun:test";
import { goLatest, newer, versionIn } from "../src/latest.ts";
import { wingetRows } from "../src/windows.ts";
import { fakeCtx } from "./helpers.ts";

test("newer compares numbers, not text", () => {
  expect(newer("1.10.0", "1.9.9")).toBe(true);
  expect(newer("2.108.0", "2.106.0")).toBe(true);
  expect(newer("1.2", "1.2.0")).toBe(false);
  expect(newer("v24.17.0", "24.16.0")).toBe(true);
  expect(newer("1.2.3", "1.2.3")).toBe(false);
  expect(newer("unknown", "1.0")).toBe(false);
});

test("versionIn finds the version in a --version line", () => {
  expect(versionIn("gh version 2.106.0 (2025-12-01)")).toBe("2.106.0");
  expect(versionIn("2.1.353 (Claude Code)")).toBe("2.1.353");
  expect(versionIn("uv 0.12.23 (abc 2026-01-01)")).toBe("0.12.23");
  expect(versionIn("no version")).toBeUndefined();
});

test("the Go proxy spells capitals as !lowercase", async () => {
  const ctx = fakeCtx({
    fetch: {
      "https://proxy.golang.org/github.com/!burnt!sushi/toml/@latest": {
        Version: "v1.4.0",
      },
    },
  });
  expect(await goLatest(ctx, "github.com/BurntSushi/toml", "1.3.0")).toEqual({
    version: "v1.4.0",
    newer: true,
  });
});

test("winget's table, whatever its language, with or without Available", () => {
  expect(
    wingetRows(
      "Nom        ID         Version Disponible Source\n-----------------------------------------------\nGitHub CLI GitHub.cli 2.106.0 2.108.0    winget\n",
    ),
  ).toEqual([
    {
      name: "GitHub CLI",
      id: "GitHub.cli",
      version: "2.106.0",
      available: "2.108.0",
      source: "winget",
    },
  ]);
  expect(
    wingetRows(
      "Name Id                    Version Source\n-----------------------------------------\nGit  Git.Git               2.56.1  winget\nTool ARP\\Machine\\X64\\Tool  1.0\n",
    ).map((r) => [r.id, r.available, r.source]),
  ).toEqual([
    ["Git.Git", "", "winget"],
    ["ARP\\Machine\\X64\\Tool", "", ""],
  ]);
  expect(
    wingetRows("No installed package found matching input criteria."),
  ).toEqual([]);
});
