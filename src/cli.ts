#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import pkg from "../package.json" with { type: "json" };
import {
  type CompletionShell,
  complete,
  completionScript,
  SHELLS,
} from "./completion.ts";
import { report } from "./detect.ts";
import { json, render, renderList } from "./format.ts";
import { help, TAGLINE, TAGLINE_LINES } from "./help.ts";
import { banner } from "./logo.ts";
import { listInstalls } from "./list.ts";
import type { Ctx } from "./model.ts";
import { commandNames } from "./path.ts";
import { runList } from "./tui/terminal.ts";
import {
  binaryName,
  compiled,
  fetchLatest,
  installKind,
  latestRelease,
  newer,
  type Release,
  replaceBinary,
  replaceScript,
  selfPath,
  stateFile,
  updateNotice,
  upgradeCommand,
} from "./update.ts";

const WINDOWS = process.platform === "win32";

/** Printed to stderr when the command ends; see update.ts. */
let notice: string | undefined;

/** Installers' output in English, whatever the language (apt-cache's Candidate:, snap's columns). */
const runEnv = {
  ...process.env,
  LC_ALL: "C",
  LANG: "C",
  HOMEBREW_NO_AUTO_UPDATE: "1",
};

const ctx: Ctx = {
  platform: process.platform,
  env: process.env,
  home: homedir(),
  run(cmd, args) {
    const r = spawnSync(cmd, args, {
      encoding: "utf8",
      env: runEnv,
      timeout: 15_000,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 << 20,
    });
    return {
      ok: !r.error && r.status === 0,
      out: r.stdout ?? "",
      err: r.stderr ?? "",
    };
  },
  async fetchJson(url) {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: {
        accept: "application/json",
        "user-agent": `apphound/${pkg.version}`,
      },
    });
    if (!res.ok)
      throw new Error(`${new URL(url).host} answered HTTP ${res.status}`);
    return res.json();
  },
};

async function main(argv: string[]): Promise<number> {
  // hidden, called by the completion scripts on every <Tab>; raw words, so no option parsing
  const programs = () => commandNames(process.env, process.platform);
  if (argv[0] === "__complete") {
    for (const c of complete(argv.slice(1), programs, { ignoreCase: WINDOWS }))
      console.log(c);
    return 0;
  }
  // the PowerShell script's form: "_" + the word being typed, then the words before it
  if (argv[0] === "__complete-powershell") {
    const words = [...argv.slice(2), (argv[1] ?? "_").slice(1)];
    for (const c of complete(words, programs, { ignoreCase: true }))
      console.log(c);
    return 0;
  }
  // hidden, started in the background by updateNotice
  if (argv[0] === "__update-check") {
    await fetchLatest(argv[1]!);
    return 0;
  }
  const { values, positionals, tokens } = parseArgs({
    args: argv,
    allowPositionals: true,
    tokens: true,
    options: {
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  // the logo only for a person at a terminal; scripts get the plain text, e.g. $(apphound --version)
  const art = process.stdout.isTTY;
  const truecolor = /^(truecolor|24bit)$/i.test(process.env.COLORTERM ?? "");
  const logo = () =>
    banner([`apphound ${pkg.version}`, "", ...TAGLINE_LINES], {
      color: !process.env.NO_COLOR,
      truecolor,
      columns: process.stdout.columns,
    });
  if (values.help) {
    process.stdout.write(
      art
        ? `${logo()}\n${help()}`
        : `apphound ${pkg.version}\n${TAGLINE}\n\n${help()}`,
    );
    return 0;
  }
  if (values.version) {
    process.stdout.write(art ? logo() : `${pkg.version}\n`);
    return 0;
  }
  // a command, unless `--` comes first: `apphound -- upgrade` looks up a program named upgrade
  // (Bun, unlike Node and the binary, drops a `--` right after the script: there it is `-- --`)
  const first = tokens.find(
    (t) => t.kind === "positional" || t.kind === "option-terminator",
  );
  const command =
    first?.kind === "positional" &&
    ["completion", "upgrade"].includes(first.value)
      ? first.value
      : undefined;
  if (command === "completion") {
    const shell = positionals[1] as CompletionShell;
    if (!SHELLS.includes(shell) || positionals.length > 2)
      return usage(`completion needs a shell: ${SHELLS.join(", ")}`);
    process.stdout.write(completionScript(shell));
    return 0;
  }
  if (command === "upgrade") {
    if (positionals.length > 1) return usage("upgrade takes no argument");
    return upgrade();
  }
  // only for a person at a terminal; never in scripts or CI
  const env = process.env;
  if (
    process.stderr.isTTY &&
    !values.json &&
    !env.CI &&
    !env.APPHOUND_NO_UPDATE_CHECK &&
    !env.NO_UPDATE_NOTIFIER
  )
    notice = updateNotice(pkg.version, selfPath(), stateFile(homedir(), env));
  const [name, ...rest] = positionals;
  if (rest.length) return usage("give one program name, e.g. apphound gh");
  const opts = {
    home: ctx.home,
    color: !!process.stdout.isTTY && !process.env.NO_COLOR,
    windows: WINDOWS,
  };
  if (!name) {
    const interactive =
      !values.json && process.stdin.isTTY && process.stdout.isTTY;
    if (interactive) process.stderr.write("reading PATH…\r");
    const entries = listInstalls(ctx);
    if (!interactive) {
      console.log(
        values.json
          ? JSON.stringify(entries, null, 2)
          : renderList(entries, opts),
      );
      return 0;
    }
    await runList(entries, (n) => report(n, ctx), {
      ...opts,
      truecolor,
      version: pkg.version,
    });
    return 0;
  }
  if (/[\\/]/.test(name))
    return usage(
      `'${name}' is a path: give a name, apphound looks it up in PATH`,
    );
  const r = await report(name, ctx);
  console.log(values.json ? json(r) : render(r, opts));
  return r.found.length ? 0 : 1;
}

/**
 * Replaces this copy with the latest release, checked against SHA256SUMS and against npm's copy
 * (see latestRelease). Nothing downloaded is ever run. Other installs get their own command.
 */
async function upgrade(): Promise<number> {
  const script = realpathSync(selfPath());
  const kind = installKind(script);
  const binary = compiled();
  const file = binary ? binaryName() : "apphound.js";
  if (!file) {
    console.error("apphound: no apphound binary is built for this platform");
    return 1;
  }
  if (kind !== "standalone") {
    console.log(
      `This apphound was not installed with ${WINDOWS ? "install.ps1" : "install.sh"}. Update it with:\n  ${upgradeCommand(kind)}`,
    );
    return 0;
  }
  let release: Release;
  try {
    release = await latestRelease(process.env, file);
  } catch (e) {
    console.error(
      `apphound: ${e instanceof Error ? e.message : e}; nothing was changed`,
    );
    return 1;
  }
  if (!newer(release.version, pkg.version)) {
    console.log(`apphound ${pkg.version} is the latest version`);
    return 0;
  }
  if (binary) replaceBinary(script, release.data);
  else replaceScript(script, release.data);
  console.log(
    `upgraded apphound ${pkg.version} to ${release.version} in ${dirname(script)}`,
  );
  return 0;
}

function usage(message: string): number {
  console.error(`apphound: ${message}\nRun 'apphound --help' for usage.`);
  return 2;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
    if (notice) process.stderr.write(`\n${notice}\n`);
  },
  (e) => {
    console.error(`apphound: ${e instanceof Error ? e.message : e}`);
    process.exitCode = e?.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION" ? 2 : 1;
  },
);
