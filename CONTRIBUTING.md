# Contributing to apphound

Bug reports, ideas and pull requests are welcome. For anything bigger than a fix, open an issue
first so we can agree on the approach.

## Setting up

You need [Bun](https://bun.sh) (the version in `.bun-version`) and Node 20 or newer.

```sh
bun install
bun run dev -- gh          # run from source
bun test                    # unit tests, the installers, the built file on node
bun check                   # type check
bun lint                    # `bun lint --fix` fixes most of it
bun fmt                     # format
bun run build:bin           # dist/bin: the standalone binary for this machine
```

Each installer's detection is tested on a fake file tree (`test/helpers.ts`): its files, and the
commands apphound runs, with their output. A new installer needs such a test; when you can, also say
in the pull request what `apphound NAME` printed on a real install.

## Pull requests

- Keep each pull request to one change, with a test that fails without it.
- CI must pass on Linux, macOS and Windows; `main` only accepts pull requests with green checks.
- Write commit messages that say what changed and why, in plain sentences.
- User-visible changes go in `CHANGELOG.md`, under "Unreleased".

## Releasing (maintainers)

1. In a pull request, move the "Unreleased" notes of `CHANGELOG.md` under the new version and bump
   `version` in `package.json`.
2. Once it's merged, tag the merge commit and push the tag: `git tag vX.Y.Z && git push origin vX.Y.Z`.
3. The release workflow tests on every OS and builds the files, then waits for approval in the
   `release` environment. Approve it to publish to npm and create the GitHub release.
4. Package managers: the publish job then opens a pull request in the Homebrew tap
   (`michelsalib/homebrew-apphound`) and in the Scoop bucket (`michelsalib/scoop-apphound`), each
   merged by its own install CI. It uses `PACKAGES_TOKEN`, a secret of the `release` environment: a
   fine-grained token limited to those two repositories, with Contents and Pull requests (read and
   write). Without it the job only warns, and the update is by hand:
   `bun scripts/packages.ts X.Y.Z SHA256SUMS dist/packages`, then
   `sh scripts/update-package-repos.sh X.Y.Z dist/packages`. `scripts/packages.ts` also writes the
   winget manifests (a pull request to `microsoft/winget-pkgs`, not automated).
