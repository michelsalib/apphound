# Changelog

All notable changes to apphound. Versions follow [semantic versioning](https://semver.org).

## 0.1.0 (2026-12-24)

The first release.

### Added

- `apphound NAME`: every `NAME` in `PATH` and the one that runs, through symlinks and version
  manager shims; which installer put it there, its version, whether that installer has a newer one,
  and the command that updates it. `--json` for scripts.
- Installers: apt, dnf, pacman, Homebrew, snap, Flatpak, npm, pnpm and bun globals, nvm, mise, asdf,
  Volta, uv tool, pipx, pip, cargo, go install; on macOS the system, `.pkg` installers and apps; on
  Windows Scoop, Chocolatey, winget, the Microsoft Store, nvm-windows and installed programs; tools
  that update themselves. Anything else is a manual install.
- `apphound` alone: every program in `PATH` with its installer, in a full-screen list to search and
  open; piped or with `--json`, as text.
- Shell completion for bash, zsh, fish and PowerShell (`apphound completion SHELL`), with the
  program names in `PATH`.
- A weekly update check, and `apphound upgrade` for `install.sh` and `install.ps1` installs.
- `install.sh`, `install.ps1`, standalone binaries for Linux, macOS and Windows, and the npm package
  `@michelsalib/apphound`.
