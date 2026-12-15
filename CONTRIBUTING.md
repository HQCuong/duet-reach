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
- **Using an AI assistant is fine.** You still need to understand every line of your change and be
  able to explain it in review.

## Setup

You need macOS and Node 18.3 or newer.

```sh
npm install
npm run build    # compile src/ to dist/
npm test         # vitest
npm run lint     # tsc --noEmit + prettier --check
npm run format   # prettier --write
npm link         # optional: put your build on the PATH as `duet-reach`
```

| Path                                                | What it is                                                                      |
| --------------------------------------------------- | ------------------------------------------------------------------------------- |
| `src/cli.ts`, `src/cli-args.ts`                     | Argument parsing, the command table, output (`--json` or text), exit codes.     |
| `src/commands/`                                     | One file per command (`run<Name>(ctx, args)`) plus small shared helpers.        |
| `src/backend/`                                      | The `Backend` interface, the launchd implementation and an in-memory fake.      |
| `src/discover.ts`, `src/repo-id.ts`, `src/roots.ts` | Finding repos under the roots, ids, root rules.                                 |
| `src/logparse.ts`, `src/logfile.ts`                 | Reading server state from its log: pure parsing vs. file access.                |
| `src/preflight.ts`                                  | Checks run before `on` and by `doctor`.                                         |
| `test/`                                             | Mirrors `src/`; `test/fixtures/` holds real server logs and `launchctl` output. |
| `docs/superpowers/`                                 | The original design spec and implementation plan.                               |

## Ground rules

1. **Tests never touch the real launchd.** Use `FakeBackend` and temporary folders. Never start a
   real `claude remote-control` server from a test.
2. **Tests are hermetic.** Don't read the real `HOME`, config, `~/.claude.json` or the terminal's
   TTY state: inject them (see `test/commands/fixture.ts`).
3. **Add a test for any behaviour change**, and see it fail before you make it pass.
4. **No shell, no open ports, ids only.** Child processes go through the `Runner` with a fixed
   argument list. Commands accept repo ids, never raw paths or pass-through flags. A change to any
   of these needs an issue first; see [SECURITY.md](./SECURITY.md).
5. **Small files, one pattern.** Keep parsing pure and separate from file and process access. New
   errors are named classes in `src/errors.ts` extending `DuetReachError`. Comment only where the
   why isn't obvious.
6. **Keep `--json` stable.** Every failure carries `error`. If you change a command's data shape,
   update the JSON section of the README in the same pull request.
7. **New log or `launchctl` behaviour?** Add the real output you saw as a fixture under
   `test/fixtures/`, with the `claude --version` it came from in the pull request description.

## Before opening a pull request

Run the same checks the maintainer runs:

```sh
npm run build
npm test
npm run lint
```

If you changed how servers start, stop or report state, also try it by hand on one repo
(`duet-reach on`, `status`, `off`) and say in the pull request what you saw.

Then:

- **Title the PR in [Conventional Commits](https://www.conventionalcommits.org/) style**:
  `fix: ...`, `feat: ...`, `docs: ...`, `refactor: ...`, `test: ...`, `chore: ...`. Mark breaking
  changes with `!` (`feat!: ...`).
- Keep one change per pull request.

## Releasing

Releases are published to npm by the maintainer. `npm publish` runs the build, tests and lint
first (`prepublishOnly`).

## Security

Found a vulnerability? Don't open an issue; see [SECURITY.md](./SECURITY.md).

## License

By contributing, you agree that your contributions are licensed under the [MIT License](./LICENSE).
