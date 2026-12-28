# Security model

What duet-reach checks and what it doesn't protect. See also [locking down the entry-point session](./duet.md#locking-down-the-entry-point-session).

- Input is a repo id, a GitHub `owner/name` or a link only: never a path, never extra flags. A link is only compared
  with the remotes in scanned repos' `.git/config`; it is never fetched or opened. Any repo under
  your roots can name any remote in its own config, so a link picks among your own clones only; the
  reply names the repo it chose. Errors never repeat the raw link, which may carry a token. For `on` and
  `status`, the id or link must match a scanned repo. `off <id>` and `--replace <id>` also match managed servers by their saved id, so they can stop a
  repo whose folder was moved or deleted. They try an exact id first (managed, then scanned) and
  only then a suffix across both, so `foo` never stops a running `x/foo` when a repo with id `foo`
  exists.
- The repo's real path (symlinks resolved) must sit inside a configured root.
- `on` refuses when it can't confirm the trust prompt was accepted (for example, an unreadable
  `~/.claude.json`).
- `on` never records trust itself. Only `trust-confirm` does, see [Trusting a repo](#trusting-a-repo).
- `on` refuses a relative `claudePath` or `env.PATH` entry, since each server runs inside its repo.
- The config, plists, sidecars and logs folder are owner-only (folders `0700`, files `0600`).
- Child processes (`launchctl`, `/bin/ps` and `/usr/sbin/sysctl`) are started with a fixed argument list and no shell.
- `reconnect --enable` adds one background job, off by default. It runs `duet-reach reconnect` every 5
  minutes, which can only restart servers duet-reach already runs: it never turns a repo on or off or
  trusts one. Like the other plists it is not in `~/Library/LaunchAgents`.
- No network listener and no port are opened.
- launchd plists live in the tool's state folder (`~/.local/state/duet-reach/`), never in
  `~/Library/LaunchAgents`.

## Trusting a repo

A trusted repo can run its own commands on your Mac: hooks and helper commands in its settings, and
tool servers. It can also allow actions without asking you
([Claude Code's docs](https://code.claude.com/docs/en/permissions#project-allow-rules-and-workspace-trust)).

- `duet-reach trust <id>` only reads and shows. `duet-reach trust-confirm <id> <code>` writes. The code
  covers the repo's path, its git config and hooks, and the content of every file in its `.claude` folders
  and every `.mcp.json`, so a change in between is refused.
- Anything it cannot read for certain or show in full, such as a look-alike file name, a link out of the
  repo or an unusual header, gives no code. You then decide in Claude Code's own prompt.
- It shows values as they are, so a key someone saved in the repo's settings appears in the chat too. Only
  a login in a web address or a login header is hidden, and it says so.
- It takes one repo. There is no "all", and it refuses worktrees, a repo that holds your home folder and
  a repo whose git data is elsewhere. Trusting a parent folder does not cover the repos in it.
- It sets one key for that repo in `~/.claude.json`, under the lock Claude Code uses, and reads it back.
  If the file is not in the format Claude Code writes, it changes nothing.
- **The code is not proof that a person agreed.** Whoever can run `trust` can read it and run
  `trust-confirm`. Your approval is what protects you. `init` and `duet-reach protect` add the `ask` rule
  `Bash(*trust-confirm*)` to `~/.claude/settings.json`, so Claude Code asks you in every session on this Mac (in the session that runs the command, not in your
  Duet chat),
  and `trust-confirm` refuses while that rule is missing. Never allow `duet-reach *`.
- The rule stops a mistake, not an attacker: a session that may edit your settings, or run any program without
  asking, can get around it. It covers the Bash tool only.
- It shows settings, not the scripts or plugin folders they point to, nor what is in `node_modules`, and
  cannot say whether a command is safe. A script outside `.claude` can change without changing the code.
  Trust also covers what the repo brings in later, for example after a `git pull`.
- To take trust back, turn the repo off and set `hasTrustDialogAccepted` to `false` for its folder in
  `~/.claude.json`.

To report a vulnerability, see [SECURITY.md](../SECURITY.md).
