<p align="center">
  <img src="assets/logo.svg" width="128" height="128" alt="apphound logo: a friendly hound in an open cardboard box, paws on its edge, beside a shipping label with a barcode and a green check">
</p>

<h1 align="center">apphound</h1>

<p align="center">Find how a program was installed, where it lives, which version it is, and how to update it.</p>

Is that `node` nvm's, Homebrew's or apt's? Why is `npm` still the old one after an update? Which
`gh` runs when there are two, and what is the command that updates it? apphound answers those in one
command, by finding every copy in `PATH` and asking the installer that put each one there.

```
$ apphound gh
gh 2.106.0 · apt (package gh)
  /usr/bin/gh (PATH #12)
! 2.108.0 is available
  update: sudo apt update && sudo apt install --only-upgrade gh

Also in PATH, hidden by it:
  /bin/gh (PATH #14), the same file

Aliases, functions and builtins come before PATH: type gh shows them.
Who put each directory in PATH, and where: npx @michelsalib/envhound path
```

```
$ apphound node
node 24.16.0 · nvm
  ~/.nvm/versions/node/v24.16.0/bin/node (PATH #3)
! 24.24.0 is available
  update: nvm install 24 --reinstall-packages-from=24.16.0
```

```
PS> apphound gh
gh 2.106.0 · Windows installer (GitHub CLI, winget: GitHub.cli)
  C:\Program Files\GitHub CLI\gh.exe (PATH #9)
! 2.108.0 is available
  update: winget upgrade --id GitHub.cli
```

Sister of [envhound](https://github.com/michelsalib/envhound) and [nethound](https://github.com/michelsalib/nethound).

## Install

apphound is a single JavaScript file that runs on Node ≥ 20 or Bun, on Linux, macOS and Windows.
Without either, the installers fetch a standalone binary instead, which needs nothing.

```sh
npx @michelsalib/apphound gh                # or: bunx @michelsalib/apphound gh, nothing to install
npm install -g @michelsalib/apphound        # or: bun add -g @michelsalib/apphound
curl -fsSL https://github.com/michelsalib/apphound/releases/latest/download/install.sh | sh
```

On Windows, in PowerShell:

```powershell
irm https://github.com/michelsalib/apphound/releases/latest/download/install.ps1 | iex
```

With a package manager, which installs the standalone binary:

```sh
brew install michelsalib/apphound/apphound                    # Homebrew, macOS and Linux
scoop bucket add apphound https://github.com/michelsalib/scoop-apphound
scoop install apphound/apphound                               # Scoop, Windows
```

To pin a version, or to read the script before running it:

```sh
curl -fsSL https://github.com/michelsalib/apphound/releases/download/v0.1.0/install.sh -o install.sh
less install.sh && sh install.sh
gh attestation verify install.sh -R michelsalib/apphound   # optional: proves GitHub Actions built it
```

`install.sh` puts `apphound` in `~/.local/bin` (`APPHOUND_INSTALL_DIR` to change it,
`APPHOUND_VERSION=0.1.0` to pin a version), checks it against the release's `SHA256SUMS`, and runs it
on Node, or on Bun when there is no Node ≥ 20. With neither, or with `APPHOUND_BINARY=1`, it installs
the standalone binary for your system (Linux and macOS, x64 and arm64; about 45 MB, as it carries the
Bun runtime). It also installs bash completion where bash-completion loads it, and fish completion
when fish is installed; it never edits your startup files, so for zsh it prints the line to add.

`install.ps1` does the same on Windows: it puts `apphound.mjs` and an `apphound.cmd` launcher (or,
without Node or Bun, `apphound.exe`) in `%LOCALAPPDATA%\Programs\apphound` (same
`APPHOUND_INSTALL_DIR` and `APPHOUND_VERSION`), checks it against `SHA256SUMS`, and prints the line for
PowerShell completion and, if needed, the one that puts it in your `Path`.

The binaries are release files too (`apphound-linux-x64`, `apphound-linux-arm64`,
`apphound-darwin-x64`, `apphound-darwin-arm64`, `apphound-windows-x64.exe`), listed in `SHA256SUMS`
and attested like the rest.

**Updates.** Once a week apphound asks the npm registry, in the background, whether a newer version
exists, and when there is one says so after a command, at most once a week, with the update command
for how you installed it: `apphound upgrade` for `install.sh` and `install.ps1`,
`npm install -g @michelsalib/apphound@latest`, `npx @michelsalib/apphound@latest`, and so on. It stays
quiet in scripts, CI, with `--json`, and with `APPHOUND_NO_UPDATE_CHECK=1`.

`apphound upgrade` never runs anything it downloads. It fetches the latest `apphound.js` (or binary)
from the GitHub release, checks it against the release's `SHA256SUMS`, and requires it to be byte for
byte the file published in the npm package of the same version, so a tampered release would have to
be tampered with on both GitHub and npm. Only then does it replace itself, in one rename. Downloads
are https only. See [SECURITY.md](SECURITY.md).

## Usage

```sh
apphound                # every program in PATH: search it, open one
apphound NAME           # where NAME runs from, how it was installed, how to update it
apphound NAME --json    # the same, machine-readable
```

For the copy that runs, apphound shows its version, the installer and package behind it, whether that
installer has a newer version, and the command that updates it. Then the copies it hides, each with
its own installer, or `the same file` when a link leads to the one that runs. Symlinks are followed
one hop at a time, and version managers' shims (mise, asdf, Volta) to the program they run here.
Each file comes with its position in `PATH`, as `echo $PATH` numbers them; which startup file line
(or, on Windows, which registry value) put that directory there is
[envhound](https://github.com/michelsalib/envhound)'s job: `envhound path`.
Exits 1 when `NAME` is not in `PATH`.

Without a name, at a terminal, apphound lists every program in `PATH`, the one that runs for each
name, with its version and installer:

```
apphound  7 of 2127 programs matching "gh"
NAME                  VERSION       INSTALLED BY                   RUNS
gh                    2.106.0       apt (package gh)               /usr/bin/gh (+1)
gh.exe                              Windows program (run through … /mnt/c/Program Files/GitHub CLI/gh.exe
addgnupghome          2.4.4-2ubunt… apt (package gnupg-utils)      /usr/sbin/addgnupghome (+1)
```

<kbd>/</kbd> searches as you type (every word must match the name, installer, package, version or
path; names first), <kbd>enter</kbd> opens one program's full report (its other copies, whether its
installer has a newer version, the update command), <kbd>esc</kbd> goes back, <kbd>?</kbd> shows the keys and what apphound is, <kbd>q</kbd> quits. The
mouse works too: click a row to select it, click it again to open it, scroll with the wheel.

Listing stays fast (about 2 seconds for 2,000 programs) because the system's package database is read
once for all of them, and nothing slow runs per program: no program's `--version`, no winget, no
network. Those happen for the one you open. Piped, or with `--json`, `apphound` prints the list
instead, one program per line.

## What it recognises

| Installer                    | Recognised by                                                                    | Latest version from                                  | Update                                                     |
| ---------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------- |
| apt                          | `dpkg-query -S`                                                                  | `apt-cache policy` (as of the last `apt update`)     | `sudo apt install --only-upgrade PKG`                      |
| dnf                          | `rpm -qf`                                                                        | `dnf repoquery --upgrades`, from its cache           | `sudo dnf upgrade PKG`                                     |
| pacman                       | `pacman -Qo`                                                                     | `pacman -Qu`                                         | `sudo pacman -Syu`                                         |
| Homebrew                     | `Cellar/` or `Caskroom/` in its path                                             | `brew info`                                          | `brew upgrade PKG`                                         |
| snap, Flatpak                | `/snap/bin`, `flatpak/exports/bin`                                               | `snap refresh --list`, `flatpak remote-ls --updates` | `sudo snap refresh`, `flatpak update`                      |
| npm, pnpm, bun globals       | the package's `package.json`, through its link or shim (`.cmd` on Windows)       | npm                                                  | `npm install -g PKG@latest`…                               |
| nvm, nvm-windows, Volta      | their folders                                                                    | nodejs.org, same major version                       | `nvm install 24`…                                          |
| mise, asdf                   | `installs/TOOL/VERSION`; their shims through `mise which`, `asdf which`          | `mise latest`, `asdf latest`                         | `mise upgrade TOOL`…                                       |
| uv tool, pipx, pip           | the tool's receipt, pipx's metadata, the `.dist-info` whose console script it is | PyPI                                                 | `uv tool upgrade`, `pipx upgrade`, `pip install --upgrade` |
| cargo install, rustup        | `~/.cargo/.crates2.json`; rustup's proxies                                       | crates.io                                            | `cargo install CRATE`, `rustup update`                     |
| go install                   | `go version -m`                                                                  | the Go module proxy                                  | `go install PATH@latest`                                   |
| macOS                        | its own programs, `.pkg` installs (`pkgutil`), app bundles                       |                                                      | Software Update                                            |
| Scoop, Chocolatey            | their shims and `apps\`, `lib\`                                                  | Scoop's buckets, `choco search`                      | `scoop update`, `choco upgrade`                            |
| winget                       | its portable packages; installed programs winget recognises                      | `winget list`'s Available column                     | `winget upgrade --id ID`                                   |
| Microsoft Store, Windows     | `WindowsApps` aliases, `%SystemRoot%`                                            |                                                      | the Store, Windows Update                                  |
| Tools that update themselves | claude, bun, deno, uv, mise, oh-my-posh, envhound, nethound, apphound            | npm, PyPI, crates.io, GitHub                         | `claude update`, `bun upgrade`…                            |

Anything else is a manual install: apphound says so, with the version the program prints for
`--version` (on Windows, the one in its file properties: an unknown `.exe` is never run). From WSL, a
program on a Windows drive is shown as one; run apphound in Windows to see how it was installed there.

## Shell completion

`install.sh` sets up bash and fish completion for you. Otherwise:

```sh
eval "$(apphound completion bash)"                                # in ~/.bashrc
eval "$(apphound completion zsh)"                                 # in ~/.zshrc, after compinit
apphound completion fish > ~/.config/fish/completions/apphound.fish
```

In PowerShell, save the script next to your profile, and load it from there:

```powershell
apphound completion powershell > "$(Split-Path $PROFILE)\apphound.ps1"
Add-Content $PROFILE '. "$PSScriptRoot\apphound.ps1"'
```

Completion is dynamic: on each <kbd>Tab</kbd> the script asks `apphound` for candidates, so
`apphound gi<Tab>` offers the programs in your `PATH` now, `git` among them.

`completion` and `upgrade` are commands; for a program with one of those names, put `--` before it:
`apphound -- upgrade`.

## How it works

apphound searches `PATH` as the shell does (on Windows, with each `PATHEXT` extension), then asks
each installer about the file, cheapest first: where it is (`Cellar/`, `node_modules/`, a uv tool's
venv), then what the installer recorded (dpkg's database, `.crates2.json`, `pipx_metadata.json`,
Windows' installed programs). It runs a program only to read its version when no installer records one.

For the latest version, apt, dnf, pacman, Homebrew, Scoop and winget answer from what they last
downloaded; npm, PyPI, crates.io, the Go proxy, nodejs.org and GitHub are asked over the network
(10 seconds at most). When that fails, apphound says so and still shows the update command.

## Status

Linux (Ubuntu, Fedora and Arch checked for real), Windows 11 (checked with winget, nvm-windows, npm,
installed programs and Store aliases) and macOS (from the layouts of Homebrew and macOS; not yet run on
a Mac).

## Development

```sh
bun install
bun run dev -- gh        # run from source
bun test                 # unit tests + the built CLI on node
bun check                # type check
bun lint && bun fmt      # lint, format
bun run build            # dist/apphound.js, plain JS for node >= 20
bun run build:bin        # dist/bin: the standalone binary for this machine
```

See [CONTRIBUTING.md](CONTRIBUTING.md), and its "Releasing" part for how a release is made.

Source uses only `node:` APIs, so the build runs on both Node and Bun.
