#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { parseArgs } from "node:util";
import pkg from "../package.json" with { type: "json" };
import { report } from "./detect.ts";
import { json, render, renderList } from "./format.ts";
import { help, TAGLINE, TAGLINE_LINES } from "./help.ts";
import { banner } from "./logo.ts";
import { listInstalls } from "./list.ts";
import type { Ctx } from "./model.ts";
import { runList } from "./tui/terminal.ts";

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
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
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
  const [name, ...rest] = positionals;
  if (rest.length) return usage("give one program name, e.g. apphound gh");
  const opts = {
    home: ctx.home,
    color: !!process.stdout.isTTY && !process.env.NO_COLOR,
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

function usage(message: string): number {
  console.error(`apphound: ${message}\nRun 'apphound --help' for usage.`);
  return 2;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    console.error(`apphound: ${e instanceof Error ? e.message : e}`);
    process.exitCode = e?.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION" ? 2 : 1;
  },
);
