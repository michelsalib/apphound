import { expect, test } from "bun:test";
import { join } from "node:path";
import { type Entry, listCtx, listInstalls, search } from "../src/list.ts";
import { listCommands } from "../src/path.ts";
import { fakeCtx, tree } from "./helpers.ts";

// A Linux or macOS layout: symlinks, executable bits, / paths and a PATH split on ":", which a
// Windows file system can't stand for (C:\x splits in two). Windows' own layouts have their own tests.
const posix = test.skipIf(process.platform === "win32");

const entry = (name: string, installer: string, file: string): Entry => ({
  name,
  file,
  dir: "/x",
  index: 1,
  links: [],
  copies: 1,
  install: { installer, label: `${installer} (run through something)` },
});

test("search: every word, in name, installer or path, names first; not the label's prose", () => {
  const entries = [
    entry("addgnupghome", "apt", "/usr/sbin/addgnupghome"),
    entry("explorer.exe", "windows-program", "/mnt/c/x/explorer.exe"),
    entry("gh", "apt", "/usr/bin/gh"),
    entry("ghostscript", "apt", "/usr/bin/ghostscript"),
    entry("tsc", "npm", "/home/me/.nvm/bin/tsc"),
  ];
  expect(search(entries, "gh").map((e) => e.name)).toEqual([
    "gh",
    "ghostscript",
    "addgnupghome",
  ]);
  expect(search(entries, "npm").map((e) => e.name)).toEqual(["tsc"]);
  expect(search(entries, "apt usr/bin").map((e) => e.name)).toEqual([
    "gh",
    "ghostscript",
  ]);
  expect(search(entries, "")).toEqual(entries);
});

posix(
  "listCommands: each name once, its files in PATH order, with their PATH positions",
  () => {
    const root = tree({
      "a/tool": { exec: "#!/bin/sh\n" },
      "a/notes.txt": "not a program",
      "b/tool": { exec: "#!/bin/sh\n" },
      "b/other": { exec: "#!/bin/sh\n" },
    });
    // positions count every entry, empty and repeated ones too, as `echo $PATH` shows them
    const all = listCommands(
      { PATH: `${join(root, "a")}::${join(root, "a")}:${join(root, "b")}` },
      "linux",
    );
    expect([...all.keys()].sort()).toEqual(["other", "tool"]);
    expect(all.get("tool")!.map((m) => [m.file, m.index])).toEqual([
      [join(root, "a/tool"), 1],
      [join(root, "b/tool"), 4],
    ]);
  },
);

test("listCtx answers dpkg from one query, and never runs a program", () => {
  const ctx = fakeCtx({
    run: {
      "dpkg-query -S /usr/bin/gh /usr/bin/jq":
        "gh: /usr/bin/gh\njq: /usr/bin/jq\n",
      "dpkg-query -W -f=${binary:Package}\t${Version}\n":
        "gh\t2.106.0\njq\t1.7.1\n",
    },
  });
  const quick = listCtx(ctx, ["/usr/bin/gh", "/usr/bin/jq"]);
  expect(quick.run("dpkg-query", ["-S", "/usr/bin/jq", "/bin/jq"]).out).toBe(
    "jq: /usr/bin/jq\n",
  );
  expect(quick.run("dpkg-query", ["-W", "-f=${Version}", "gh"]).out).toBe(
    "2.106.0",
  );
  expect(quick.run("/usr/bin/thing", ["--version"]).ok).toBe(false);
  expect(quick.run("winget", ["list"]).ok).toBe(false);
  expect(ctx.ran).toHaveLength(2);
});

posix(
  "listInstalls: the program that runs for each name, how many copies, by name",
  () => {
    const root = tree({
      "bin/zeta": { exec: "#!/bin/sh\n" },
      "bin/alpha": { exec: "#!/bin/sh\n" },
      "opt/alpha": { exec: "#!/bin/sh\n" },
    });
    const entries = listInstalls(
      fakeCtx({ env: { PATH: `${join(root, "bin")}:${join(root, "opt")}` } }),
    );
    expect(entries.map((e) => [e.name, e.copies, e.install.installer])).toEqual(
      [
        ["alpha", 2, "manual"],
        ["zeta", 1, "manual"],
      ],
    );
    // in a list, a program's version is not asked: that would run every one of them
    expect(entries[0]!.install.version).toBeUndefined();
  },
);
