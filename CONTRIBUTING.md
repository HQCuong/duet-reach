# Contributing

Thanks for helping out. Bug reports, docs fixes and pull requests are all welcome.

Everyone taking part is expected to follow the [Code of Conduct](./CODE_OF_CONDUCT.md).

## Before you start

- **Bug or small fix?** Open a pull request directly, or an issue if you're not sure it's a bug.
  A bug report is most useful with your macOS version, `claude --version`, the output of
  `duet-reach doctor --json` and the last lines of the repo's log
  (`~/.local/state/duet-reach/logs/`). Remove session URLs and paths you'd rather not share.
- **New command, new option or a change to a default?** Open an issue first so we can agree on the
  shape before you write the code.
- **AI tools are welcome for writing code**, but a person must test the change and check its
  output. See [AI tools and testing by hand](#ai-tools-and-testing-by-hand).

## AI tools and testing by hand

`duet-reach` starts and stops background processes on people's Macs. Unit tests run against a fake
launchd, so they cannot show that a change works for real. Only a person running it on a real Mac
can. That is the one part of a contribution that cannot be handed to an AI.

You can use AI tools to write code, tests and docs, and you do not need to say so. The rules are
the same for everyone:

- **You use `duet-reach` yourself.** You have run `init`, `on`, `status` and `off` on your own
  repos before changing how they work.
- **You test your change by hand, on a real Mac, in your own terminal.** Run the commands your
  change affects yourself and read what they print. Try the cases around it too: a repo that is
  already on, one that is off, an untrusted repo, an id that matches two repos, `off` right after
  `on`.
- **If your change touches how servers start, stop or report state, check it from Claude Duet or
  claude.ai/code as well:** open a session in the repo you turned on and send a message.
- **A script or an agent is not a test by hand.** Output from an AI agent, a Claude session running
  the commands for you, or a script that drives the CLI does not count, even if it looks right.
- **You paste what you saw into the pull request**: the commands you ran and their output, copied
  from your terminal. Replace session URLs, environment ids and your home folder path with
  placeholders before posting.
- **You understand your code.** If you cannot explain a line, do not send it.
- **You answer review comments yourself.** Do not let an AI agent reply for you.

A pull request that does not follow these rules is closed without review.

## Setup

You need macOS. Users need Node 18.3 or newer; the dev tools (vitest, TypeScript) need Node
22.12 or newer, and [`.nvmrc`](./.nvmrc) pins the version CI uses (`nvm use`).

```sh
npm install
npm run build    # compile src/ to dist/
npm test         # vitest
npm run lint     # tsc --noEmit + prettier --check
npm run format   # prettier --write
npm link         # optional: put your build on the PATH as `duet-reach`
```

| Path                                                           | What it is                                                                        |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `src/cli.ts`, `src/cli-args.ts`                                | Argument parsing, the command table, output (`--json` or text), exit codes.       |
| `src/commands/`                                                | One file per command (`run<Name>(ctx, args)`) plus small shared helpers.          |
| `src/backend/`                                                 | The `Backend` interface, the launchd implementation and an in-memory fake.        |
| `src/discover.ts`, `src/repo-id.ts`, `src/roots.ts`            | Finding repos under the roots, ids, root rules.                                   |
| `src/config.ts`, `src/config-check.ts`                         | Loading, defaults and validation of the config.                                   |
| `src/repo-link.ts`, `src/remote-url.ts`, `src/git-remotes.ts`  | Matching links and `owner/name` to a repo's git remotes.                          |
| `src/service-spec.ts`, `src/sidecar.ts`, `src/state-layout.ts` | What launchd runs for a repo, and the tool's state files.                         |
| `src/logparse.ts`, `src/logfile.ts`                            | Reading server state from its log: pure parsing vs. file access.                  |
| `src/preflight.ts`                                             | Checks run before `on` and by `doctor`.                                           |
| `test/`                                                        | Mirrors `src/`; `test/fixtures/` holds sample server logs and `launchctl` output. |

## Ground rules

1. **Tests never touch the real launchd.** Use `FakeBackend` and temporary folders. Never start a
   real `claude remote-control` server from a test.
2. **Tests are hermetic.** Don't read the real `HOME`, config, `~/.claude.json` or the terminal's
   TTY state: inject them (see `test/commands/fixture.ts`).
3. **Add a test for any behaviour change**, and see it fail before you make it pass.
4. **No shell, no open ports, no paths.** Child processes go through the `Runner` with a fixed
   argument list. Commands accept a repo id, a GitHub `owner/name` or a link, never raw paths or pass-through flags. A change to any
   of these needs an issue first; see [SECURITY.md](./SECURITY.md).
5. **Small files, one pattern.** Keep parsing pure and separate from file and process access. New
   errors are named classes in `src/errors.ts` extending `DuetReachError`. Comment only where the
   why isn't obvious.
6. **Keep `--json` stable.** Every failure carries `error`. If you change a command's data shape,
   update the JSON section of `docs/commands.md` in the same pull request.
7. **New log or `launchctl` behaviour?** Add the real output you saw as a fixture under
   `test/fixtures/`, with the `claude --version` it came from in the pull request description.

## Before opening a pull request

Run the same checks the maintainer runs:

```sh
npm run build
npm test
npm run lint
```

Then test it by hand and paste what you saw into the pull request, as described in
[AI tools and testing by hand](#ai-tools-and-testing-by-hand). Docs-only changes are the
exception.

Then:

- **Title the PR in [Conventional Commits](https://www.conventionalcommits.org/) style**:
  `fix: ...`, `feat: ...`, `docs: ...`, `refactor: ...`, `test: ...`, `chore: ...`. Mark breaking
  changes with `!` (`feat!: ...`).
- Keep one change per pull request.

## Releasing

Releases are published by [`release.yml`](.github/workflows/release.yml) when a version tag is
pushed. npm access uses Trusted Publishing, so no token is stored.

1. Move the entries under `## [Unreleased]` in [CHANGELOG.md](./CHANGELOG.md) to a new
   `## [x.y.z] - YYYY-MM-DD` section. Those lines become the GitHub Release notes; a release with
   none fails.
2. Set `version` in `package.json` to `x.y.z` (`npm version x.y.z --no-git-tag-version`), commit,
   and get it onto `main`.
3. Tag that commit on `main` and push the tag: `git tag vx.y.z && git push origin vx.y.z`.

The workflow refuses a tag that is not on `main` or does not match `package.json`, runs lint, the
tests and the build again, publishes to npm and creates the GitHub Release. A version with a hyphen
(`0.2.0-beta.1`) is published under the `next` tag and marked as a pre-release.

Every pull request and push to `main` runs [`ci.yml`](.github/workflows/ci.yml) on macOS: lint,
type-check, tests, build, a check of what the package ships, and a smoke run of the built CLI
(`--help`, `init`, `list`) on Node 18.3, 20 and 22.

## Security

Found a vulnerability? Don't open an issue; see [SECURITY.md](./SECURITY.md).

## License

By contributing, you agree that your contributions are licensed under the [MIT License](./LICENSE).
