import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { complete, completionScript } from "../src/completion.ts";

const programs = () => ["gh", "git", "node", "upgrade-tool"];
const names = (words: string[]) =>
  complete(words, programs).map((c) => c.split("\t")[0]);

describe("complete", () => {
  test("commands, then the programs in PATH", () =>
    expect(names([""])).toEqual([
      "completion",
      "upgrade",
      "gh",
      "git",
      "node",
      "upgrade-tool",
    ]));
  test("prefix filter", () => expect(names(["g"])).toEqual(["gh", "git"]));
  test("flags", () => expect(names(["--j"])).toEqual(["--json"]));
  test("flags before the name don't count", () =>
    expect(names(["--json", "no"])).toEqual(["node"]));
  test("after --, programs only", () =>
    expect(names(["--", "upg"])).toEqual(["upgrade-tool"]));
  test("nothing after a name", () => expect(names(["gh", ""])).toEqual([]));
  test("shells after completion", () =>
    expect(names(["completion", ""])).toEqual([
      "bash",
      "zsh",
      "fish",
      "powershell",
    ]));
  test("the programs are read only when they can be the answer", () => {
    let read = 0;
    const counted = () => (read++, ["gh"]);
    complete(["--j"], counted);
    complete(["completion", ""], counted);
    expect(read).toBe(0);
  });
  test("Windows ignores case", () =>
    expect(
      complete(["GI"], () => ["git"], {
        ignoreCase: true,
      }),
    ).toEqual(["git"]));
  test("descriptions are tab-separated", () =>
    expect(complete(["comp"], programs)).toEqual([
      expect.stringMatching(/^completion\t\S/),
    ]));
});

const has = (cmd: string) => spawnSync(cmd, ["--version"]).status === 0;

// on Windows, `bash` may be the WSL launcher
describe.skipIf(process.platform === "win32")("generated scripts parse", () => {
  test("bash", () =>
    expect(
      spawnSync("bash", ["-n"], { input: completionScript("bash") }).status,
    ).toBe(0));
  test.skipIf(!has("zsh"))("zsh", () =>
    expect(
      spawnSync("zsh", ["-n"], { input: completionScript("zsh") }).status,
    ).toBe(0),
  );
  test.skipIf(!has("fish"))("fish", () =>
    expect(
      spawnSync("fish", ["-n"], { input: completionScript("fish") }).status,
    ).toBe(0),
  );

  test("bash completion end to end, with the programs in PATH", () => {
    // a PATH with two programs, the script with a stub `apphound`, then complete `apphound hound-`
    const dir = mkdtempSync(join(tmpdir(), "apphound-path-"));
    for (const n of ["hound-alpha", "hound-beta", "other"])
      writeFileSync(join(dir, n), "#!/bin/sh\n", { mode: 0o755 });
    const script = `
      apphound() { "$BUN" "$APPHOUND_CLI" "$@"; }
      ${completionScript("bash")}
      COMP_WORDS=(apphound hound-); COMP_CWORD=1; _apphound
      printf '%s\\n' "\${COMPREPLY[@]}"`;
    const r = spawnSync("bash", ["-c", script], {
      encoding: "utf8",
      // paths through the environment: spliced into the script, a space would break it
      env: {
        PATH: `${dir}${delimiter}/usr/bin${delimiter}/bin`,
        BUN: process.execPath,
        APPHOUND_CLI: join(import.meta.dir, "..", "src", "cli.ts"),
      },
    });
    expect(r.stdout.trim().split("\n")).toEqual(["hound-alpha", "hound-beta"]);
  });
});

// a stub apphound.cmd on PATH, then PowerShell's own completion engine
test.skipIf(process.platform !== "win32")(
  "powershell completion end to end",
  () => {
    const dir = mkdtempSync(join(tmpdir(), "apphound-"));
    writeFileSync(
      join(dir, "apphound.cmd"),
      `@bun "${join(import.meta.dir, "..", "src", "cli.ts")}" %*\r\n`,
    );
    writeFileSync(join(dir, "hound-alpha.cmd"), "@echo alpha\r\n");
    const script = `
    ${completionScript("powershell")}
    foreach ($line in 'apphound hound-a', 'apphound comp', 'apphound completion p') {
      (TabExpansion2 $line $line.Length).CompletionMatches.CompletionText -join ','
    }`;
    const r = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(script, "utf16le").toString("base64"),
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${dir}${delimiter}${process.env.PATH}`,
        },
      },
    );
    const [program, command, shell] = r.stdout.trim().split(/\r?\n/);
    expect(program).toBe("hound-alpha");
    // the command first, then the programs: comp.exe, compact.exe…
    expect(command?.split(",")[0]).toBe("completion");
    expect(shell).toBe("powershell");
  },
);
