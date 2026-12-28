# Changelog

All notable changes to `duet-reach` are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). While the version is `0.x`, minor
releases may include breaking changes, which are always called out below.

## [Unreleased]

## [0.7.1] - 2026-12-28

### Changed

- Automatic reconnect acts only once the Mac has been awake for more than 5 minutes without a break. Before,
  the short wakes of a sleeping Mac could use up its 3 tries, and the session was still lost in the morning.
- `duet-reach reconnect` run by hand no longer waits for the 6-hour rest after 3 tries. A session that may
  still run is never touched, as before.

## [0.7.0] - 2026-12-28

### Added

- `duet-reach reconnect` restarts, in place, a repo whose session died, for example while the Mac slept. It
  never touches a session that runs, and does nothing when in doubt.
- `duet-reach reconnect --enable` does that every 5 minutes, the entry-point session included. It is off
  until you turn it on; `--disable` turns it off. Turn it off before you uninstall.
- `status` tells a lost session from an idle repo: `(session lost)`, and `lostSince` and `reconnectGaveUp`
  in the JSON. `doctor` says whether automatic reconnect is on.

### Changed

- The skill, the guide and `duet-reach rule` no longer say to message a session that dropped: in practice a
  message often can't reach it. They use `duet-reach reconnect`. Update your copy of the skill.

## [0.6.0] - 2026-12-25

### Added

- A ready-made [skill](./skills/duet-reach/SKILL.md) for Claude Duet, and a guide to set it up
  with Duet's Rules and adapt it. It also covers Claude Code plugins on your Mac.
- The skill and troubleshooting guide wake a session that dropped, for example after the Mac slept, by
  messaging it before restarting anything or using a cloud session.
- `duet-reach trust <id>` shows a repo's git origin and what trusting it turns on, and changes nothing.
  `duet-reach trust-confirm <id> <code>` then trusts that one repo, so a new repo no longer needs a
  terminal. Claude Code's approval question shows in the entry-point session, not in the Duet chat, so the
  skill has Duet send you a link to it.
- The skill tells Duet how to ask for your yes, so a session on the Mac can act on it without asking again.
- For a folder that is not a git repo yet, `on`, `trust` and `status` say so and suggest `git init`.
- `duet-reach protect` adds one `ask` rule to `~/.claude/settings.json`, so Claude Code always asks you before
  a repo is trusted. `init` does it too. **If you set up duet-reach before this version, run it once:**
  `trust-confirm` refuses without the rule, and `doctor` warns. Run `duet-reach protect --remove` before you
  uninstall.
- If you locked down the entry-point session, add the new `allow` and `ask` rules from the
  [guide](./docs/duet.md#locking-down-the-entry-point-session).

### Fixed

- A git worktree of a trusted repo is no longer refused: like Claude Code, duet-reach uses the trust of
  the main checkout.

### Changed

- `on` and `doctor` name `duet-reach trust` when a repo is not trusted.
- The README is a short overview with a diagram; the reference moved to [`docs/`](./docs).
- The README no longer has the rule to paste into Duet; the skill and Rules replace it. The
  `duet-reach rule` command still prints it.
- `duet-reach rule`: when the entry-point session is not connected, Duet messages it to wake it before
  using a cloud session, and if it does not wake, tells it to ignore the task. The rule now also covers
  files and tools on your Mac.

## [0.5.0] - 2026-12-22

### Added

- `on <id> --replace <other>` turns an idle repo off and yours on in one command. It checks the other
  repo first and changes nothing if it has an open session or had one in the last 5 minutes. At the
  cap, `on` now suggests this command (or `off`, if more servers run than the cap allows).
- `entry` in the config names the repo that runs your entry-point session. It takes no place under
  the cap, is never suggested for turning off, and `off --all` keeps it. `doctor` says when it is off.
- `--json`: `on --replace` returns `replaced`, and `off --all` returns `kept` when it leaves the
  entry-point session on.
- README: how to run the entry-point session in the background, every config setting, and how to
  update and uninstall.

### Changed

- `duet-reach rule` and the README rule: at the cap, Duet runs the suggested command after your OK.
  Paste the rule into Duet again to get this.

## [0.4.0] - 2026-12-22

### Added

- At the cap, `on` says which repos have been idle for 5 minutes or more and suggests turning off the one idle the longest.
- `on`, `status` and `off` take a GitHub `owner/name`, matched against git remotes when it matches
  no repo id.
- `status --json` rows carry `idleSince` when no session is open.

### Changed

- `duet-reach rule` and the README rule: at the cap, Duet passes on the suggestion and waits for
  your OK instead of moving to a cloud session. Paste the rule into Duet again to get this.

### Fixed

- With two sessions open in a repo, one of them ending no longer makes the repo read as idle.

## [0.3.3] - 2026-12-18

### Security

- An unknown command, a stray argument or a bad `--depth` value no longer echoes a credential.
  Redaction also covers `%40`, query strings and fragments, and a link whose owner part carries a
  query no longer matches.
- Config values of the wrong type (for example a non-numeric `cap`, which turned the cap off) are
  refused with a clear message.
- Very long repo ids no longer crash `on` and `status`: the label is capped in length. An id whose
  label part is over 100 characters gets a new label, so a server already running under the old one
  is not seen by `on`; stop it first with `duet-reach off --all`.
- Folders whose names hold control characters, line separators or bidi overrides are no longer
  scanned, and such roots are refused, so they cannot forge or reorder rows in `list` output.
- `.git/config` is opened once, non-blocking, and checked through the same handle.

### Added

- A security test suite (`test/security/`): no secret in any output for every command and
  position, hostile ids and folder names, root containment inside `on`, owner-only files, trust
  edge cases, plist and label properties, and guards on the source, the package and the workflows.

## [0.3.2] - 2026-12-18

### Changed

- `duet-reach rule` and the README rule are down to three lines. They put the Mac first and fall
  back to a cloud session only when the entry-point session can't be reached, with a one-line
  reason.

### Security

- Errors no longer echo credentials. An ambiguous link names the normalised remote, and any query
  or stray argument is shown with everything up to its last `@` masked. Userinfo (up to the last
  `@` before the first `/`) is dropped before a link is matched, so a `@` later in the link, such as
  `@scope` in a path, still finds the right repo.
- `on` now refuses when the trust prompt can't be verified (unreadable or unexpected
  `~/.claude.json`), instead of warning and starting. `doctor` reports this as a failure.
- `init` ignores relative `PATH` entries when looking for `claude` and `node`. `on` and `doctor`
  refuse a relative `claudePath` or `env.PATH` entry and point to `duet-reach init --yes`; `off`
  and `status` keep working. A relative entry would resolve inside each repo the server runs in.
- The config, plists, sidecars and logs folder are owner-only (`0700` folders, `0600` files).
  Every command tightens what older versions created.

### Added

- README troubleshooting: what to do when Duet shows the entry-point session as not connected after
  the Mac slept.

## [0.3.1] - 2026-12-16

### Changed

- `duet-reach rule` and the README rule now cover tasks that only read code (explain, review, plan,
  estimate), tell Duet not to guess about code, and fall back to `list <repo name>` when there is
  no link.

## [0.3.0] - 2026-12-16

### Added

- `on`, `status` and `off` take a GitHub link to the repo, a PR or an issue, or a git remote
  address, and find the repo by its git remotes. Only main checkouts match a link.
- `duet-reach rule` prints the rule to paste into Duet (`--entry <name>` for another entry-point
  session name). The rule now turns a repo on from the task's link, with no name matching.

## [0.2.0] - 2026-12-16

### Added

- `list` filters: text in the repo id (`list web`), `--on`, `--trusted` and `--untrusted`. They
  combine, and the JSON shape is unchanged.
- `--version` (`-v`) prints the installed version.
- A mistyped command suggests the closest one (`lst` → `list`).

### Changed

- `doctor` names at most 3 repos that still need the trust prompt, and points to
  `duet-reach list --untrusted` for the rest.

## [0.1.1] - 2026-12-15

### Fixed

- The CLI failed to start on Node 18.3 (`node:fs/promises` has no `constants` export before
  Node 18.4). Found by the new CI run on Node 18.3.

### Changed

- The package no longer ships the in-memory backend used only by the tests.

## [0.1.0] - 2026-12-15

### Added

- First release: `init`, `list`, `on`, `off`, `status` and `doctor`.
- Each repo's `claude remote-control` server runs as its own launchd job, outlives the session
  that started it, restarts after a crash and is off after a reboot.
- `--json` on every command, with an `error` field on every failure.
- `list` and `doctor` show which repos still need Claude Code's one-time trust prompt.
