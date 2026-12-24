export type Env = Record<string, string | undefined>;

/** What a command printed; `ok` is false when it couldn't start or exited non-zero. */
export interface RunResult {
  ok: boolean;
  out: string;
  err: string;
}

/** Everything detection reads from outside the file system, so tests can replace it. */
export interface Ctx {
  platform: NodeJS.Platform;
  env: Env;
  home: string;
  run(cmd: string, args: string[]): RunResult;
  fetchJson(url: string): Promise<unknown>;
}

export interface Latest {
  version: string;
  /** True when `version` is newer than the installed one. */
  newer: boolean;
  /** An update command naming this version, in place of Install.update. */
  update?: string;
}

export interface Install {
  /** Short id: apt, brew, npm, uv, winget, manual… */
  installer: string;
  /** How the installer is shown: "apt (package gh)", "uv tool ruff". */
  label: string;
  package?: string;
  version?: string;
  /** Where the version comes from when the installer doesn't say: the program's own --version. */
  versionFrom?: "--version" | "file properties";
  /** The command that updates it; undefined when there is none to give. */
  update?: string;
  /** Said when there is no update command, or along with it. */
  note?: string;
  /** Asks the installer (or its registry) for the latest version. */
  latest?: () => Promise<Latest>;
}

export interface Found {
  /** The file PATH finds. */
  file: string;
  /** The PATH entry it is in. */
  dir: string;
  /** That entry's position in PATH, from 1, as in `echo $PATH`. */
  index: number;
  /** Each symlink it goes through, ending with the file that runs. */
  links: string[];
  /** For a version manager's shim (mise, asdf, volta): the program it runs. */
  shimFor?: string;
  /** The same file as an earlier match (through links). */
  sameAs?: string;
  install: Install;
}

export interface Report {
  name: string;
  /** In PATH order: the first one runs, the others are hidden by it. */
  found: Found[];
  /** For the one that runs: what its installer says is the latest version. */
  latest?: Latest | { error: string };
}

/** The file a detector looks at. */
export interface Target {
  /** The command's name, as typed. */
  name: string;
  /** The file PATH finds (or a shim's program). */
  file: string;
  /** Its symlinks, ending with the real file; empty when it is one. */
  links: string[];
  /** The file that runs. */
  real: string;
}

export type Detector = (t: Target, ctx: Ctx) => Install | undefined;
