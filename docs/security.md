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
- `on` refuses a relative `claudePath` or `env.PATH` entry, since each server runs inside its repo.
- The config, plists, sidecars and logs folder are owner-only (folders `0700`, files `0600`).
- Child processes are started with a fixed argument list and no shell.
- No network listener and no port are opened.
- launchd plists live in the tool's state folder (`~/.local/state/duet-reach/`), never in
  `~/Library/LaunchAgents`.

To report a vulnerability, see [SECURITY.md](../SECURITY.md).
