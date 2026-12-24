// One installer per test: a file tree laid out as the installer does, and its commands' answers.
import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { detect, inspect, report } from "../src/detect.ts";
import { bare } from "../src/files.ts";
import type { Target } from "../src/model.ts";
import { links } from "../src/path.ts";
import { candidates } from "../src/system.ts";
import { fakeCtx, tree } from "./helpers.ts";

// A Linux or macOS layout: symlinks, executable bits, / paths and a PATH split on ":", which a
// Windows file system can't stand for (C:\x splits in two). Windows' own layouts have their own tests.
const posix = test.skipIf(process.platform === "win32");

const target = (file: string, name = bare(file)): Target => {
  const l = links(file);
  return { name, file, links: l, real: l.at(-1) ?? file };
};

/** A Target at a path that need not exist, with the links given. */
const at = (file: string, ...l: string[]): Target => ({
  name: bare(file),
  file,
  links: l,
  real: l.at(-1) ?? file,
});

const exec = (s = "#!/bin/sh\necho 1.0.0\n") => ({ exec: s });

describe("Node.js", () => {
  posix(
    "npm global package under nvm's Node.js: package.json's name and version",
    async () => {
      const root = tree({
        ".nvm/versions/node/v24.16.0/lib/node_modules/@scope/tool/package.json":
          '{"name":"@scope/tool","version":"1.2.3"}',
        ".nvm/versions/node/v24.16.0/lib/node_modules/@scope/tool/cli.js":
          exec(),
        ".nvm/versions/node/v24.16.0/bin/tool": {
          link: "../lib/node_modules/@scope/tool/cli.js",
        },
      });
      const ctx = fakeCtx({
        fetch: {
          "https://registry.npmjs.org/@scope%2Ftool/latest": {
            version: "1.3.0",
          },
        },
      });
      const i = detect(
        target(join(root, ".nvm/versions/node/v24.16.0/bin/tool")),
        ctx,
      );
      expect(i).toMatchObject({
        installer: "npm",
        package: "@scope/tool",
        version: "1.2.3",
        update: "npm install -g @scope/tool@latest",
      });
      expect(i.note).toContain("nvm's Node.js 24.16.0");
      expect(await i.latest!()).toEqual({ version: "1.3.0", newer: true });
    },
  );

  posix("bun global package", () => {
    const root = tree({
      ".bun/install/global/node_modules/cp/package.json":
        '{"name":"cp","version":"2.0.0"}',
      ".bun/install/global/node_modules/cp/bin/cp": exec(),
      ".bun/bin/cp": { link: "../install/global/node_modules/cp/bin/cp" },
    });
    expect(
      detect(target(join(root, ".bun/bin/cp")), fakeCtx({})),
    ).toMatchObject({
      installer: "bun",
      version: "2.0.0",
      update: "bun add -g cp@latest",
    });
  });

  test("pnpm's shell shim: the last node_modules path it names", () => {
    const root = tree({
      "pnpm/global/5/node_modules/.pnpm/pkg@4.0.0/node_modules/pkg/package.json":
        '{"name":"pkg","version":"4.0.0"}',
      "pnpm/pkg": exec(
        '#!/bin/sh\nbasedir=$(dirname "$0")\nexport NODE_PATH="/x/node_modules/.pnpm/node_modules"\nexec node "$basedir/global/5/node_modules/.pnpm/pkg@4.0.0/node_modules/pkg/bin/pkg.js" "$@"\n',
      ),
    });
    expect(detect(target(join(root, "pnpm/pkg")), fakeCtx({}))).toMatchObject({
      installer: "pnpm",
      package: "pkg",
      version: "4.0.0",
    });
  });

  test("npm's .cmd shim on Windows", () => {
    const root = tree({
      "npm/node_modules/typescript/package.json":
        '{"name":"typescript","version":"5.9.0"}',
      "npm/tsc.cmd":
        '@ECHO off\r\nSET dp0=%~dp0\r\n"%dp0%\\node_modules\\typescript\\bin\\tsc" %*\r\n',
    });
    expect(
      detect(
        target(join(root, "npm/tsc.cmd"), "tsc"),
        fakeCtx({ platform: "win32" }),
      ),
    ).toMatchObject({
      installer: "npm",
      package: "typescript",
      version: "5.9.0",
    });
  });

  test("npm's own npm.cmd, whose last path is a variable's", () => {
    const root = tree({
      "nodejs/node_modules/npm/package.json":
        '{"name":"npm","version":"11.6.0"}',
      "nodejs/npm.cmd":
        ':: Created by npm, please don\'t edit manually.\r\n@ECHO OFF\r\nSET "NPM_PREFIX_JS=%~dp0\\node_modules\\npm\\bin\\npm-prefix.js"\r\nSET "NPM_CLI_JS=%~dp0\\node_modules\\npm\\bin\\npm-cli.js"\r\nFOR /F "delims=" %%F IN (\'CALL "%NODE_EXE%" "%NPM_PREFIX_JS%"\') DO (\r\n  SET "NPM_PREFIX_NPM_CLI_JS=%%F\\node_modules\\npm\\bin\\npm-cli.js"\r\n)\r\n"%NODE_EXE%" "%NPM_CLI_JS%" %*\r\n',
    });
    expect(
      detect(
        target(join(root, "nodejs/npm.cmd"), "npm"),
        fakeCtx({ platform: "win32" }),
      ),
    ).toMatchObject({ installer: "npm", package: "npm", version: "11.6.0" });
  });

  test("a script that mentions node_modules is not a package", () => {
    const root = tree({
      "bin/x": exec("#!/bin/sh\nrm -rf node_modules/foo\n"),
    });
    expect(
      detect(target(join(root, "bin/x")), fakeCtx({ run: {} })).installer,
    ).toBe("manual");
  });

  test("nvm's Node.js: the latest of the same major version", async () => {
    const ctx = fakeCtx({
      fetch: {
        "https://nodejs.org/dist/index.json": [
          { version: "v26.1.0" },
          { version: "v24.17.0" },
          { version: "v24.16.0" },
        ],
      },
    });
    const i = detect(at("/h/.nvm/versions/node/v24.16.0/bin/node"), ctx);
    expect(i).toMatchObject({
      installer: "nvm",
      version: "24.16.0",
      update: "nvm install 24 --reinstall-packages-from=24.16.0",
    });
    expect(await i.latest!()).toEqual({ version: "24.17.0", newer: true });
  });

  test("nvm-windows: the update names the new version", async () => {
    const ctx = fakeCtx({
      platform: "win32",
      fetch: {
        "https://nodejs.org/dist/index.json": [{ version: "v24.17.0" }],
      },
    });
    const i = detect(
      at(
        "C:\\nvm4w\\nodejs\\node.exe",
        "C:\\Users\\me\\AppData\\Local\\nvm\\v24.15.0\\node.exe",
      ),
      ctx,
    );
    expect(i.installer).toBe("nvm-windows");
    expect(await i.latest!()).toEqual({
      version: "24.17.0",
      newer: true,
      update: "nvm install 24.17.0 && nvm use 24.17.0",
    });
  });

  posix("Volta's shim: volta which names the program", () => {
    const root = tree({
      ".volta/bin/volta-shim": exec(),
      ".volta/bin/node": { link: "volta-shim" },
      ".volta/tools/image/node/22.3.0/bin/node": exec(),
    });
    const node = join(root, ".volta/tools/image/node/22.3.0/bin/node");
    const ctx = fakeCtx({
      env: { PATH: join(root, ".volta/bin") },
      run: { "volta which node": `${node}\n` },
    });
    const [f] = inspect("node", ctx);
    expect(f?.shimFor).toBe(node);
    expect(f?.install).toMatchObject({
      installer: "volta",
      version: "22.3.0",
      update: "volta install node@22",
    });
  });
});

describe("version managers", () => {
  posix("mise's shim, and its npm backend's tool name", () => {
    const root = tree({
      "mise/shims/prettier": exec(),
      "mise/installs/npm-prettier/3.3.0/bin/prettier": exec(),
    });
    const real = join(root, "mise/installs/npm-prettier/3.3.0/bin/prettier");
    const ctx = fakeCtx({
      env: { PATH: join(root, "mise/shims") },
      run: { "mise which prettier": real },
    });
    expect(inspect("prettier", ctx)[0]?.install).toMatchObject({
      installer: "mise",
      package: "npm:prettier",
      version: "3.3.0",
      update: "mise upgrade npm:prettier",
    });
  });

  posix("a shim with no version set here", () => {
    const root = tree({ ".asdf/shims/ruby": exec() });
    const ctx = fakeCtx({ env: { PATH: join(root, ".asdf/shims") } });
    const [f] = inspect("ruby", ctx);
    expect(f?.install.installer).toBe("asdf");
    expect(f?.install.note).toContain("asdf which ruby found nothing");
  });

  test("asdf install", async () => {
    const ctx = fakeCtx({ run: { "asdf latest golang": "1.24.1\n" } });
    const i = detect(at("/h/.asdf/installs/golang/1.23.0/go/bin/go"), ctx);
    expect(i).toMatchObject({ installer: "asdf", version: "1.23.0" });
    expect(await i.latest!()).toEqual({ version: "1.24.1", newer: true });
  });
});

describe("Python", () => {
  posix("uv tool: a link into the tool's venv", async () => {
    const root = tree({
      "share/uv/tools/ruff/uv-receipt.toml": "[tool]\n",
      "share/uv/tools/ruff/lib/python3.12/site-packages/ruff-0.9.0.dist-info/METADATA":
        "Metadata-Version: 2.1\nName: ruff\nVersion: 0.9.0\n",
      "share/uv/tools/ruff/bin/ruff": exec(),
      "bin/ruff": { link: "../share/uv/tools/ruff/bin/ruff" },
    });
    const ctx = fakeCtx({
      env: { XDG_DATA_HOME: join(root, "share") },
      fetch: {
        "https://pypi.org/pypi/ruff/json": { info: { version: "0.9.0" } },
      },
    });
    const i = detect(target(join(root, "bin/ruff")), ctx);
    expect(i).toMatchObject({
      installer: "uv",
      version: "0.9.0",
      update: "uv tool upgrade ruff",
    });
    expect(await i.latest!()).toEqual({ version: "0.9.0", newer: false });
  });

  test("uv tool on Windows: a copy its receipt lists", () => {
    const root = tree({
      "bin/ruff.exe": "MZ",
      "tools/ruff/Lib/site-packages/ruff-0.8.0.dist-info/METADATA":
        "Name: ruff\nVersion: 0.8.0\n",
    });
    const bin = join(root, "bin/ruff.exe");
    const receipt = `[tool]\nentrypoints = [\n    { name = "ruff", install-path = ${JSON.stringify(bin)}, from = "ruff" },\n]\n`;
    writeFileSync(join(root, "tools/ruff/uv-receipt.toml"), receipt);
    const ctx = fakeCtx({
      platform: "win32",
      env: { UV_TOOL_DIR: join(root, "tools") },
    });
    expect(detect(at(bin), ctx)).toMatchObject({
      installer: "uv",
      version: "0.8.0",
    });
  });

  posix("pipx", () => {
    const root = tree({
      "pipx/venvs/black/pipx_metadata.json":
        '{"main_package":{"package":"black","package_version":"24.1.0","apps":["black","blackd"]}}',
      "pipx/venvs/black/bin/black": exec(),
      "bin/black": { link: "../pipx/venvs/black/bin/black" },
    });
    const ctx = fakeCtx({ env: { PIPX_HOME: join(root, "pipx") } });
    expect(detect(target(join(root, "bin/black")), ctx)).toMatchObject({
      installer: "pipx",
      package: "black",
      version: "24.1.0",
      update: "pipx upgrade black",
    });
  });

  test("pip --user: the dist-info whose console script it is", () => {
    const root = tree({
      ".local/bin/http": exec(),
      ".local/lib/python3.12/site-packages/httpie-3.2.4.dist-info/METADATA":
        "Name: httpie\nVersion: 3.2.4\n",
      ".local/lib/python3.12/site-packages/httpie-3.2.4.dist-info/entry_points.txt":
        "[console_scripts]\nhttp = httpie.__main__:main\nhttps = httpie.__main__:main_https\n",
    });
    const ctx = fakeCtx({ home: root });
    expect(detect(target(join(root, ".local/bin/http")), ctx)).toMatchObject({
      installer: "pip",
      package: "httpie",
      version: "3.2.4",
      update: "python3 -m pip install --user --upgrade httpie",
    });
  });
});

describe("Rust and Go", () => {
  test("cargo install, from .crates2.json", async () => {
    const root = tree({
      ".cargo/bin/rg": exec(),
      ".cargo/.crates2.json": JSON.stringify({
        installs: {
          "ripgrep 14.1.0 (registry+https://github.com/rust-lang/crates.io-index)":
            { bins: ["rg"] },
        },
      }),
    });
    const ctx = fakeCtx({
      home: root,
      fetch: {
        "https://crates.io/api/v1/crates/ripgrep": {
          crate: { max_stable_version: "14.1.1" },
        },
      },
    });
    const i = detect(target(join(root, ".cargo/bin/rg")), ctx);
    expect(i).toMatchObject({
      installer: "cargo",
      package: "ripgrep",
      version: "14.1.0",
      update: "cargo install ripgrep",
    });
    expect(await i.latest!()).toEqual({ version: "14.1.1", newer: true });
  });

  test("rustup's proxies", () => {
    const root = tree({ ".cargo/bin/rustc": exec() });
    expect(
      detect(target(join(root, ".cargo/bin/rustc")), fakeCtx({ home: root })),
    ).toMatchObject({ installer: "rustup", update: "rustup update" });
  });

  posix("go install: go version -m names the module", async () => {
    const root = tree({ "go/bin/gopls": exec() });
    const file = join(root, "go/bin/gopls");
    const ctx = fakeCtx({
      home: root,
      run: {
        [`go version -m ${file}`]: `${file}: go1.24.0\n\tpath\tgolang.org/x/tools/gopls\n\tmod\tgolang.org/x/tools/gopls\tv0.18.0\th1:abc=\n`,
      },
      fetch: {
        "https://proxy.golang.org/golang.org/x/tools/gopls/@latest": {
          Version: "v0.18.1",
        },
      },
    });
    const i = detect(target(file), ctx);
    expect(i).toMatchObject({
      installer: "go",
      version: "0.18.0",
      update: "go install golang.org/x/tools/gopls@latest",
    });
    expect(await i.latest!()).toEqual({ version: "0.18.1", newer: true });
  });
});

describe("system packages", () => {
  test("apt: the package of the real file, apt-cache's candidate", async () => {
    const python3 = at("/usr/bin/python3", "/usr/bin/python3.12");
    const ctx = fakeCtx({
      run: {
        [`dpkg-query -S ${candidates(python3).join(" ")}`]:
          "python3.12-minimal: /usr/bin/python3.12\npython3-minimal: /usr/bin/python3\n",
        "dpkg-query -W -f=${Version} python3.12-minimal": "3.12.3-1",
        "apt-cache policy python3.12-minimal":
          "python3.12-minimal:\n  Installed: 3.12.3-1\n  Candidate: 3.12.3-1ubuntu1\n",
      },
    });
    const i = detect(python3, ctx);
    expect(i).toMatchObject({
      installer: "apt",
      package: "python3.12-minimal",
      version: "3.12.3-1",
    });
    expect(await i.latest!()).toEqual({
      version: "3.12.3-1ubuntu1",
      newer: true,
    });
  });

  test("dnf", async () => {
    const ctx = fakeCtx({
      run: {
        "rpm -qf --qf %{NAME}\t%{EVR}\n /usr/bin/gh": "gh\t2.40.0-1.fc40\n",
        "dnf -q --cacheonly repoquery --upgrades --qf %{evr}\n gh":
          "2.41.0-1.fc40\n",
      },
    });
    const i = detect(at("/usr/bin/gh"), ctx);
    expect(i).toMatchObject({
      installer: "dnf",
      update: "sudo dnf upgrade gh",
    });
    expect(await i.latest!()).toEqual({
      version: "2.41.0-1.fc40",
      newer: true,
    });
  });

  test("pacman: a full upgrade, never one package", async () => {
    const ctx = fakeCtx({
      run: {
        "pacman -Qo /usr/bin/gh":
          "/usr/bin/gh is owned by github-cli 2.40.0-1\n",
        "pacman -Qu github-cli": "github-cli 2.40.0-1 -> 2.41.0-1\n",
      },
    });
    const i = detect(at("/usr/bin/gh"), ctx);
    expect(i).toMatchObject({
      package: "github-cli",
      update: "sudo pacman -Syu",
    });
    expect(await i.latest!()).toEqual({ version: "2.41.0-1", newer: true });
  });

  test("snap, through an alias", () => {
    const ctx = fakeCtx({
      run: {
        "snap list microk8s":
          "Name      Version  Rev   Tracking  Publisher  Notes\nmicrok8s  v1.31.0  7000  1.31      canonical  classic\n",
      },
    });
    expect(
      detect(
        at("/snap/bin/kubectl", "/snap/bin/microk8s.kubectl", "/usr/bin/snap"),
        ctx,
      ),
    ).toMatchObject({ package: "microk8s", version: "v1.31.0" });
  });

  test("Homebrew formula", async () => {
    const ctx = fakeCtx({
      run: {
        "brew info --json=v2 --formula jq": JSON.stringify({
          formulae: [{ versions: { stable: "1.7.1" } }],
        }),
      },
    });
    const i = detect(
      at("/opt/homebrew/bin/jq", "/opt/homebrew/Cellar/jq/1.7.1_1/bin/jq"),
      ctx,
    );
    expect(i).toMatchObject({
      installer: "brew",
      version: "1.7.1_1",
      update: "brew upgrade jq",
    });
    expect(await i.latest!()).toEqual({ version: "1.7.1", newer: false });
  });

  test("macOS's own programs are never run", () => {
    const ctx = fakeCtx({
      platform: "darwin",
      run: { "sw_vers -productVersion": "15.2\n" },
    });
    expect(detect(at("/usr/bin/git"), ctx)).toMatchObject({
      installer: "macos",
      label: "macOS 15.2",
    });
    expect(ctx.ran).not.toContain("/usr/bin/git --version");
  });
});

describe("Windows", () => {
  const FR = `Nom        ID         Version Disponible Source
-----------------------------------------------
GitHub CLI GitHub.cli 2.106.0 2.108.0    winget
`;

  test("an installed program that winget knows", async () => {
    const programs = JSON.stringify([
      {
        DisplayName: "GitHub CLI",
        DisplayVersion: "2.106.0",
        InstallLocation: "",
        DisplayIcon: "C:\\Program Files\\GitHub CLI\\gh.exe,0",
      },
      { DisplayName: "Broad", InstallLocation: "C:\\Program Files\\" },
    ]);
    const ctx = fakeCtx({
      platform: "win32",
      run: {
        "winget list --name GitHub CLI --exact --disable-interactivity --accept-source-agreements":
          FR,
      },
    });
    const run = ctx.run;
    ctx.run = (cmd, args) =>
      cmd === "powershell.exe" && args.at(-1)!.includes("Uninstall")
        ? { ok: true, out: programs, err: "" }
        : run(cmd, args);
    const i = detect(at("C:\\Program Files\\GitHub CLI\\gh.exe"), ctx);
    expect(i).toMatchObject({
      installer: "program",
      version: "2.106.0",
      update: "winget upgrade --id GitHub.cli",
    });
    expect(await i.latest!()).toEqual({ version: "2.108.0", newer: true });
  });

  test("winget portable package", async () => {
    const ctx = fakeCtx({
      platform: "win32",
      run: {
        "winget list --id Oven-sh.Bun --exact --disable-interactivity --accept-source-agreements":
          "\r-\r\\\rName ID          Version Source\r\n-------------------------------\r\nBun  Oven-sh.Bun 1.5.0   winget\r\n",
      },
    });
    const i = detect(
      at(
        "C:\\Users\\me\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Oven-sh.Bun_Microsoft.Winget.Source_8wekyb3d8bbwe\\bun-windows-x64\\bun.exe",
      ),
      ctx,
    );
    expect(i).toMatchObject({
      installer: "winget",
      package: "Oven-sh.Bun",
      version: "1.5.0",
    });
    expect(await i.latest!()).toEqual({ version: "1.5.0", newer: false });
  });

  test("Scoop shim, and the latest version in its buckets", async () => {
    const root = tree({
      "scoop/shims/jq.exe": "MZ",
      "scoop/shims/jq.shim":
        'path = "C:\\Users\\me\\scoop\\apps\\jq\\current\\jq.exe"\n',
      "scoop/apps/jq/current/manifest.json": '{"version":"1.7.0"}',
      "scoop/buckets/main/bucket/jq.json": '{"version":"1.7.1"}',
    });
    const i = detect(
      at(join(root, "scoop/shims/jq.exe")),
      fakeCtx({ platform: "win32" }),
    );
    expect(i).toMatchObject({
      installer: "scoop",
      version: "1.7.0",
      update: "scoop update jq",
    });
    expect(await i.latest!()).toEqual({ version: "1.7.1", newer: true });
  });

  test("Chocolatey shim: the lib package holding the program", () => {
    const root = tree({
      "chocolatey/bin/rg.exe": "MZ",
      "chocolatey/lib/ripgrep/ripgrep.nuspec":
        "<package><metadata><version>14.1.0</version></metadata></package>",
      "chocolatey/lib/ripgrep/tools/ripgrep-14.1.0/rg.exe": "MZ",
    });
    expect(
      detect(
        at(join(root, "chocolatey/bin/rg.exe")),
        fakeCtx({ platform: "win32" }),
      ),
    ).toMatchObject({
      installer: "choco",
      package: "ripgrep",
      version: "14.1.0",
    });
  });

  test("Windows' own programs, and Store aliases", () => {
    const ctx = fakeCtx({
      platform: "win32",
      env: { SystemRoot: "C:\\Windows" },
    });
    expect(detect(at("C:\\Windows\\System32\\curl.exe"), ctx).installer).toBe(
      "windows",
    );
    const alias = "C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps";
    const pkg =
      "C:\\Program Files\\WindowsApps\\Microsoft.DesktopAppInstaller_1.30.320.0_x64__8wekyb3d8bbwe";
    expect(
      detect(at(`${alias}\\winget.exe`, `${pkg}\\winget.exe`), ctx),
    ).toMatchObject({
      installer: "store",
      package: "Microsoft.DesktopAppInstaller",
      version: "1.30.320.0",
    });
    expect(
      detect(
        at(`${alias}\\python.exe`, `${pkg}\\AppInstallerPythonRedirector.exe`),
        ctx,
      ).note,
    ).toContain("Python isn't installed");
  });

  test("from WSL, a program on a Windows drive", () => {
    expect(
      detect(at("/mnt/c/Program Files/Git/cmd/git.exe"), fakeCtx({})).installer,
    ).toBe("windows-program");
  });
});

describe("the rest", () => {
  test("a tool that updates itself", async () => {
    const root = tree({ ".bun/bin/bun": exec("#!/bin/sh\necho 1.5.0\n") });
    const file = join(root, ".bun/bin/bun");
    const ctx = fakeCtx({
      run: { [`${file} --version`]: "1.5.0\n" },
      fetch: { "https://registry.npmjs.org/bun/latest": { version: "1.5.1" } },
    });
    const i = detect(target(file), ctx);
    expect(i).toMatchObject({
      installer: "self",
      version: "1.5.0",
      update: "bun upgrade",
    });
    expect(await i.latest!()).toEqual({ version: "1.5.1", newer: true });
  });

  test("a hound installed by install.sh: its version read from the bundle, not run", () => {
    const root = tree({
      ".local/bin/envhound": exec(
        '#!/usr/bin/env node\nvar Q={name:"envhound",version:"0.6.0",description:"…"};\n',
      ),
      ".local/bin/apphound": exec(
        '#!/usr/bin/env node\nvar S={name:"@michelsalib/apphound",version:"0.1.0"};\n',
      ),
    });
    for (const [name, version] of [
      ["envhound", "0.6.0"],
      ["apphound", "0.1.0"],
    ] as const) {
      const i = detect(target(join(root, ".local/bin", name)), fakeCtx({}));
      expect(i).toMatchObject({
        installer: "self",
        version,
        update: `${name} upgrade`,
      });
      expect(i.versionFrom).toBeUndefined();
    }
  });

  test("manual: its --version, and no update command", () => {
    const root = tree({ "bin/thing": exec() });
    const file = join(root, "bin/thing");
    const i = detect(
      target(file),
      fakeCtx({
        run: { [`${file} --version`]: "thing version 0.24.1 (abc)\n" },
      }),
    );
    expect(i).toMatchObject({
      installer: "manual",
      version: "0.24.1",
      versionFrom: "--version",
    });
    expect(i.update).toBeUndefined();
  });

  posix("every copy in PATH, the same file through a link once", async () => {
    const root = tree({
      "usr/bin/tool": exec(),
      bin: { link: "usr/bin" },
      "opt/tool": exec(),
    });
    const ctx = fakeCtx({
      env: {
        PATH: [
          join(root, "usr/bin"),
          join(root, "bin"),
          join(root, "opt"),
        ].join(":"),
      },
    });
    const r = await report("tool", ctx);
    expect(r.found.map((f) => f.file)).toEqual([
      join(root, "usr/bin/tool"),
      join(root, "bin/tool"),
      join(root, "opt/tool"),
    ]);
    expect(r.found[1]?.sameAs).toBe(join(root, "usr/bin/tool"));
    expect(r.found[2]?.sameAs).toBeUndefined();
  });

  posix("a registry that fails is reported, not thrown", async () => {
    const root = tree({ ".bun/bin/bun": exec() });
    const ctx = fakeCtx({ env: { PATH: join(root, ".bun/bin") } });
    const r = await report("bun", ctx);
    expect(r.latest).toEqual({
      error: "offline: https://registry.npmjs.org/bun/latest",
    });
  });
});
