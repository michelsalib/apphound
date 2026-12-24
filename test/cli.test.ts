// The published build must run on plain Node, not only Bun.
import { beforeAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import pkg from "../package.json" with { type: "json" };
import { render } from "../src/format.ts";
import { tree } from "./helpers.ts";

const root = join(import.meta.dir, "..");
const node = Bun.which("node");
const onWindows = process.platform === "win32";

beforeAll(() => {
  const r = spawnSync("bun", ["run", "build"], { cwd: root, encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
});

const cli = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(node ?? process.execPath, ["dist/apphound.js", ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });

test("--version and --help", () => {
  expect(cli(["--version"]).stdout).toBe(`${pkg.version}\n`);
  expect(cli(["--help"]).stdout).toStartWith(`apphound ${pkg.version}\n`);
});

test("usage errors exit 2, a name not in PATH 1", () => {
  expect(cli(["a", "b"]).status).toBe(2);
  expect(cli(["./x"]).status).toBe(2);
  expect(cli(["--nope"]).status).toBe(2);
  const r = cli(["apphound-no-such-program"], { PATH: "/nonexistent" });
  expect(r.status).toBe(1);
  expect(r.stdout).toBe("apphound-no-such-program is not in PATH\n");
});

test("completion and upgrade are commands, unless -- comes first", () => {
  expect(cli(["completion", "bash"]).stdout).toContain("apphound __complete");
  expect(cli(["completion"]).status).toBe(2);
  expect(cli(["completion", "tcsh"]).status).toBe(2);
  // a checkout: told its own command, nothing downloaded
  expect(cli(["upgrade"]).stdout).toContain("git pull && bun run build");
  const r = cli(["--", "upgrade"], { PATH: "/nonexistent" });
  expect(r.status).toBe(1);
  expect(r.stdout).toBe("upgrade is not in PATH\n");
});

test.skipIf(onWindows)(
  "without a name, piped: every program in PATH, in columns",
  () => {
    const dir = tree({
      "bin/hound-a": { exec: "#!/bin/sh\n" },
      "bin/hound-b": { exec: "#!/bin/sh\n" },
    });
    const r = cli([], { PATH: join(dir, "bin") });
    expect(r.status).toBe(0);
    expect(r.stdout.split("\n").map((l) => l.split(/\s{2,}/)[0])).toEqual([
      "NAME",
      "hound-a",
      "hound-b",
      "",
    ]);
    expect(
      JSON.parse(cli(["--json"], { PATH: join(dir, "bin") }).stdout),
    ).toHaveLength(2);
  },
);

test.skipIf(onWindows)(
  "built CLI finds a manual install on node, as JSON",
  () => {
    const dir = tree({
      "bin/hound-test": { exec: "#!/bin/sh\necho hound-test 3.1.4\n" },
    });
    const r = cli(["hound-test", "--json"], {
      PATH: `${join(dir, "bin")}:/usr/bin:/bin`,
    });
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.found[0].file).toBe(join(dir, "bin/hound-test"));
    expect(out.found[0].install).toMatchObject({
      installer: "manual",
      version: "3.1.4",
    });
  },
);

test("render: the one that runs, the update, the copies it hides, each with its PATH position", () => {
  const text = render(
    {
      name: "gh",
      found: [
        {
          file: "/usr/bin/gh",
          dir: "/usr/bin",
          index: 3,
          links: [],
          install: {
            installer: "apt",
            label: "apt (package gh)",
            version: "2.106.0",
            update: "sudo apt install --only-upgrade gh",
          },
        },
        {
          file: "/bin/gh",
          dir: "/bin",
          index: 5,
          links: ["/usr/bin/gh"],
          sameAs: "/usr/bin/gh",
          install: { installer: "apt", label: "apt (package gh)" },
        },
        {
          file: "/home/me/.local/bin/gh",
          dir: "/home/me/.local/bin",
          index: 6,
          links: [],
          install: {
            installer: "manual",
            label: "no package manager",
            version: "2.0.0",
          },
        },
      ],
      latest: { version: "2.108.0", newer: true },
    },
    { home: "/home/me", color: false },
  );
  expect(text).toBe(`gh 2.106.0 · apt (package gh)
  /usr/bin/gh (PATH #3)
! 2.108.0 is available
  update: sudo apt install --only-upgrade gh

Also in PATH, hidden by it:
  /bin/gh (PATH #5), the same file
  ~/.local/bin/gh (PATH #6) · 2.0.0 · no package manager

Aliases, functions and builtins come before PATH: type gh shows them.
Who put each directory in PATH, and where: npx @michelsalib/envhound path`);
});
