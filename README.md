# duet-reach

Turn `claude remote-control` servers on and off per repo on macOS, so Claude Duet can open a session in any repo without anyone typing in a terminal.

## Problem

Claude Duet can only open a session in a repo if `claude remote-control` is already running in that folder. Leaving one server running for every repo means too many background processes. `duet-reach` starts a server for one repo on request and stops it when you are done. Servers run under launchd, so they do not depend on the shell that started them.

## Install

Requires macOS and Node 18.3 or newer.

```sh
npm i -g duet-reach
```

Install globally rather than using `npx` for daily use. `npx` works for one-off commands, but the entry-point session's allow-list (see below) matches the `duet-reach` command name, and a global install keeps that name on the PATH.

## One-time setup

1. Run `claude remote-control` once by hand in a terminal and accept its consent prompt.
2. Run `claude` once in each repo you want to reach and accept the folder trust prompt. With no terminal, an untrusted folder makes the server exit with "Workspace not trusted" ([docs](https://code.claude.com/docs/en/remote-control)). `duet-reach on` refuses repos that are not trusted yet.
3. Point `duet-reach` at the folders that hold your repos:

```sh
duet-reach init --root ~/projects --root ~/work
duet-reach doctor
```

`init` writes `~/.config/duet-reach/config.json` (or under `XDG_CONFIG_HOME`). Options: `--depth <n>` (how deep to look for repos, default 3) and `--yes` (overwrite an existing config). Relative roots are saved as absolute paths. Two roots may not share a folder name (for example `~/a/projects` and `~/b/projects`), because repo ids start with the root's folder name; `init` refuses such roots and `doctor` reports them in an existing config.

## Commands

```sh
duet-reach list            # repos under your roots and their state
duet-reach on <id>         # start a server, print the session URL
duet-reach off <id>        # stop one server
duet-reach off --all       # stop every managed server
duet-reach status [id]     # managed servers, or one repo
duet-reach doctor          # check config, roots, claude and trust
```

An id is the repo path relative to its root, prefixed with the root folder name, for example `projects/team/my-repo`. Any unique suffix works (`my-repo`). An ambiguous suffix is an error that lists the matches.

Add `--json` to any command for machine-readable output. The JSON is the command's data only:

- Every failure has an `error` string. Refusals (failed preflight checks) also carry `checks`.
- `list` returns `{ repos, missingRoots, warnings }`.
- `on` success returns `id`, `label`, `state`, `pid`, `environmentId`, `sessionUrl`, `logPath`, `warnings` (always present, may be empty) and `alreadyRunning`.
- `off <id>` returns `{ id, wasRunning }`. `off --all` returns `{ stopped, failed }`.
- `status` returns `{ servers }`: a list of rows with `id`, `state`, `pid`, `since`, `runs`, `lastExit`, `logPath`, `environmentId` and `sessionUrl`. `status <id>` returns the same shape with one row.

Fields with no value (for example `pid` before launchd reports one) are left out of the JSON.

After a fresh start, `on` returns `state: "on"` and `alreadyRunning: false`. If the repo is already running, `on` returns ok without restarting it: `alreadyRunning` is `true`, `warnings` is empty, and the status fields `since`, `runs` and `lastExit` are added. Read `state` in that case: the server may be crash-looping.

## Usage with Claude Duet

1. Keep one always-on "entry-point session" on the Mac, started in a dedicated folder (see next section).
2. From Duet, message that session, for example:
   - "List my repos."
   - "Turn on my-repo."
   - "Turn off my-repo."
3. The session runs `duet-reach on my-repo`, which prints the session URL once the server has connected (up to 45 s).
4. Open the new session in that repo from Duet. When finished, ask the entry-point session to turn it off.

## Locking down the entry-point session

The entry-point session needs a shell, so what it is allowed to run is the real security boundary. Start it in a dedicated folder whose `.claude/settings.json` allows only these commands:

```json
{
  "permissions": {
    "allow": [
      "Bash(duet-reach list*)",
      "Bash(duet-reach on *)",
      "Bash(duet-reach off *)",
      "Bash(duet-reach status*)",
      "Bash(duet-reach doctor*)"
    ]
  }
}
```

Never run this session with bypassPermissions.

`duet-reach` has its own guards (below), but they only constrain the CLI. They do not limit a session that has a general shell, so the allow-list is what actually protects you.

## Security model

- Input is a repo id only: never a path, never extra flags. For `on` and `status`, the id must match a scanned repo. `off <id>` also matches managed servers by their saved id, so it can stop a repo whose folder was moved or deleted. It tries an exact id first (managed, then scanned) and only then a suffix across both, so `foo` never stops a running `x/foo` when a repo with id `foo` exists.
- The repo's real path (symlinks resolved) must sit inside a configured root.
- Child processes are started with a fixed argument list and no shell.
- No network listener and no port are opened.
- launchd plists live in the tool's state folder (`~/.local/state/duet-reach/`), never in `~/Library/LaunchAgents`.

## Behaviour

States shown by `list` and `status`:

| State           | Meaning                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------ |
| `on`            | Server reachable (a session may or may not be attached; `status` shows `(idle)` when none is)                |
| `starting`      | Loaded, not connected yet                                                                                    |
| `crash-looping` | Loaded, but restarting repeatedly (3 or more `Serving` log lines in 5 minutes, none followed by `Connected`) |
| `off`           | Not loaded                                                                                                   |

- **Reboot or login:** everything is off. Nothing starts by itself.
- **Crash:** launchd restarts the server and it reattaches the same session. A server that had been running a while came back after about 3 s (observed in the owner's end-to-end test, 2026-12-15); the 30 s throttle only applies when it crashes right after starting (design spike, see `docs/superpowers/specs/2026-12-15-duet-reach-design.md` section 3).
- **Start timeout:** if the server does not connect within 45 s, `on` stops it, removes it and prints the last log lines.
- **Cap:** at most 5 servers run at once (configurable). At the cap, `on` fails and lists what is running by repo id (or by internal launchd label, `dev.duetreach.<slug>.<hash>`, if its saved id is missing). It never stops anything for you.
- **Worktrees:** can be turned on and are marked in `list`. Each needs its own trust prompt.
- Logs: `~/.local/state/duet-reach/logs/`, one file per repo, rotated on each `on`.

## Limits

- macOS only. You must be logged in at the Mac (launchd `gui` domain); behaviour with a locked screen is untested.
- A network loss of about 10 minutes is untested. Claude's docs say the server gives up and exits after that.

## Prior art

[devsecopsinc/claude-remote-control](https://github.com/devsecopsinc/claude-remote-control) is a bash, tmux-based tool with a broader scope. `duet-reach` is narrower: launchd services, one repo per server, and a JSON interface for agents.

## License

MIT
