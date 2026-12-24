# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately, through GitHub:
**[Report a vulnerability](https://github.com/michelsalib/apphound/security/advisories/new)**.
Don't open a public issue for them.

You'll get an answer within a week. Once a fix is released, the advisory is published with credit
to you, unless you'd rather not be named.

Only the latest release gets security fixes.

## What apphound does with your machine

These are worth knowing when you judge what counts as a vulnerability:

- **It only reads.** apphound never installs, updates or removes anything: it prints the update
  command, and you run it. The one exception is `apphound upgrade`, which replaces apphound itself.
- **It runs installers' query commands**, such as `dpkg-query`, `rpm -qf`, `brew info`, `snap list`,
  `winget list` or `go version -m`, and reads their files. It runs the program you asked about
  (`NAME --version`) only when no installer records its version: a tool that updates itself (claude,
  bun, deno, uv…), or a manual install on Linux and macOS. An unknown program on Windows is never run:
  its file's version properties are read instead. The list runs none of the programs it lists.
- **Network:** for the latest version of a program, it asks the registry of its installer: npm, PyPI,
  crates.io, the Go module proxy, nodejs.org or GitHub. Once a week a background process asks the npm
  registry for apphound's own latest version (`APPHOUND_NO_UPDATE_CHECK=1` turns it off), and
  `apphound upgrade` downloads the new release. None of these requests carries anything about you
  or your machine.

## Verifying a release

Every release is built by GitHub Actions from the tagged commit, and its files carry signed build
provenance, also attached to the release as `apphound.intoto.jsonl`:

```sh
# the GitHub release files: apphound.js, the installers and the standalone binaries
gh attestation verify apphound.js -R michelsalib/apphound
sha256sum --check --ignore-missing SHA256SUMS
# the npm package
npm audit signatures
```

The build is reproducible: `git checkout vX.Y.Z && bun install --frozen-lockfile && bun run build`
gives the same `dist/apphound.js` as the release's `SHA256SUMS` (with the Bun version in
`.bun-version`).

`apphound upgrade` checks this for you before replacing itself: the file must match the release's
`SHA256SUMS` and be byte for byte the one in the npm package of the same version. A standalone
binary must match `SHA256SUMS` on GitHub and the copy of `SHA256SUMS` published in the npm package.

The sources are analysed by CodeQL on every pull request, and the project's practices are tracked by
[OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/michelsalib/apphound).
