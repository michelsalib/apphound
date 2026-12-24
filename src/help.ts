// apphound --help.

export const TAGLINE =
  "find how a program was installed, where it lives, and how to update it";

/** The tagline beside the logo, in short lines. */
export const TAGLINE_LINES = [
  "find how a program",
  "was installed, where it",
  "lives, and how to update it",
];

export function help(): string {
  return `Usage: apphound [NAME] [OPTIONS]
       apphound completion SHELL
       apphound upgrade

Without NAME, lists every program in PATH with how it was installed: at a
terminal, a full-screen list to search (/) and open (enter) one program's
report; piped or with --json, one line (or object) per program.

With NAME, finds every NAME in PATH and the one that runs, with the symlinks
and version manager shims (mise, asdf, Volta) it goes through. For the one that
runs: which installer put it there, its version, whether that installer has a
newer one, and the command that updates it.

Installers: apt, dnf, pacman, Homebrew, snap, Flatpak, npm, pnpm and bun
globals, uv tool, pipx, pip, cargo, go install, nvm, mise, asdf, Volta; on
macOS the system, .pkg installers and apps; on Windows Scoop, Chocolatey,
winget, the Microsoft Store, nvm-windows and installed programs. Tools that
update themselves (claude, bun, deno, uv…) get their own command. Anything
else is a manual install.

Asking for the latest version may use the network: npm, PyPI, crates.io, the Go
proxy, nodejs.org, GitHub; apt, dnf, pacman, Homebrew, Scoop and winget answer
from what they last downloaded. Exits 1 when NAME is not in PATH.

Commands:
  completion SHELL  print the completion script: bash, zsh, fish or powershell
  upgrade           update apphound to the latest release, when install.sh or
                    install.ps1 installed it; otherwise print the command
A program named completion or upgrade: apphound -- upgrade

Once a week apphound asks npm, in the background, whether it has a newer
version, and says so after a command, with the command that updates it. Never
with --json, in CI or with APPHOUND_NO_UPDATE_CHECK=1.

Options:
  --json         machine-readable output
  -h, --help     show this help
  -v, --version  show the version

Examples:
  apphound
  apphound gh
  apphound node --json

From the same pack:
  envhound, which startup file sets each environment variable: npx @michelsalib/envhound
  nethound, what listens on each port and who reaches it:      npx @michelsalib/nethound
`;
}
