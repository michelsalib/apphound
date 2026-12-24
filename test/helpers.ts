import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Ctx, Env, RunResult } from "../src/model.ts";

/**
 * A Ctx whose commands and registries answer from tables: run's key is the command and its
 * arguments joined by spaces; a string answer is a success printing it. Anything else fails.
 */
export function fakeCtx(o: {
  platform?: NodeJS.Platform;
  env?: Env;
  home?: string;
  run?: Record<string, string | RunResult>;
  fetch?: Record<string, unknown>;
}): Ctx & { ran: string[] } {
  const ran: string[] = [];
  return {
    platform: o.platform ?? "linux",
    env: o.env ?? {},
    home: o.home ?? "/home/me",
    ran,
    run(cmd, args) {
      const key = [cmd, ...args].join(" ");
      ran.push(key);
      const a = o.run?.[key];
      if (a === undefined) return { ok: false, out: "", err: "not found" };
      return typeof a === "string" ? { ok: true, out: a, err: "" } : a;
    },
    async fetchJson(url) {
      if (!(url in (o.fetch ?? {}))) throw new Error(`offline: ${url}`);
      return o.fetch![url];
    },
  };
}

/** A temporary directory holding `files`: a string is a file's content, { link } a symlink. */
export function tree(
  files: Record<string, string | { link: string } | { exec: string }>,
): string {
  // resolved: on macOS the temp folder is under /var, a symlink to /private/var, and apphound
  // follows links to the real file, so fake answers keyed on /var would never match
  const root = realpathSync(mkdtempSync(join(tmpdir(), "apphound-")));
  for (const [path, v] of Object.entries(files)) {
    const p = join(root, path);
    mkdirSync(dirname(p), { recursive: true });
    if (typeof v === "string") writeFileSync(p, v);
    else if ("link" in v) symlinkSync(v.link, p);
    else {
      writeFileSync(p, v.exec);
      chmodSync(p, 0o755);
    }
  }
  return root;
}
