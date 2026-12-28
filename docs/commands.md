# Commands

Every command, its JSON output, and how servers behave.

```sh
duet-reach init --root <dir>  # create the config
duet-reach list            # repos under your roots and their state
duet-reach list web --on   # filter: text in the id, --on, --trusted, --untrusted
duet-reach on <id>         # start a server, print the session URL
duet-reach on <link>       # the same, from a GitHub link to the repo, a PR or an issue
duet-reach on <id> --replace <other>  # turn an idle repo off, then this one on
duet-reach off <id>        # stop one server
duet-reach off --all       # stop every server except the one set as `entry`
duet-reach status [id]     # managed servers, or one repo
duet-reach reconnect [id]  # restart repos whose session is gone; running ones are left alone
duet-reach reconnect --enable   # do it every 5 minutes; --disable turns that off
duet-reach trust <id>      # show what trusting a repo turns on; changes nothing
duet-reach trust-confirm <id> <code>  # trust that one repo, with the code `trust` showed
duet-reach doctor          # check config, roots, claude and trust
duet-reach protect         # make Claude Code always ask you before a repo is trusted
duet-reach protect --remove  # undo it, before uninstalling
duet-reach rule            # print the older one-text rule for Duet (the skill replaces it)
```

An id is the repo path relative to its root, prefixed with the root folder name, for example
`projects/team/my-repo`. Any unique suffix works (`my-repo`). An ambiguous suffix is an error that
lists the matches.

`list` filters combine: `list web --untrusted` shows repos with `web` in their id (any case) that
still need the trust prompt. `duet-reach --version` prints the installed version, and a mistyped
command suggests the closest one.

`on` (and its `--replace`), `status` and `off` also take a link: a GitHub link to the repo, a PR or an issue (for
example `https://github.com/acme/my-repo/pull/12`), or a git remote address
(`git@github.com:acme/my-repo.git`). duet-reach reads each repo's git remotes, any of them, so a
fork is found by its upstream too. Only main checkouts match a link; turn a worktree on by its id.
`acme/my-repo`, the name GitHub shows, works too when it matches no id. No match, or two clones of the
same repo, is an error that says so. An exact id always wins over a
link, so a root laid out by host (`~/ghq/github.com/acme/my-repo`) still works by id. `off` with a
link or `owner/name`
needs the repo's folder in place; if it was moved or deleted, stop it by id.

## JSON output

Add `--json` to any command for machine-readable output. The JSON is the command's data only:

- Every failure has an `error` string. Refusals (failed preflight checks) also carry `checks`.
- `list` returns `{ repos, missingRoots, warnings }`. Each repo row has `id`, `path`, `worktree`,
  `state` and `trusted`: `true`, `false`, or `null` when `~/.claude.json` could not be read.
- `on` success returns `id`, `label`, `state`, `pid`, `environmentId`, `sessionUrl`, `logPath`,
  `warnings` (always present, may be empty) and `alreadyRunning`.
- `on --replace` adds `replaced` once the other repo is off, even if the new one then fails to start.
  It is absent when nothing had to be stopped: your repo was already on, or the other already off.
- `off <id>` returns `{ id, wasRunning }`. `off --all` returns `{ stopped, failed }`, plus `kept` when
  it left the entry-point session on.
- `doctor` returns `{ checks }`, each with `name`, `ok`, `message` and sometimes `warn`. `init`
  returns `{ configPath, config, nextSteps, askRule }`.
- `protect` returns `{ askRule, rule, settings }`. `askRule` is `added` or `present`; with `--remove` it is
  `removed`, `absent`, or `kept` when duet-reach didn't add the rule.
- `reconnect` returns `{ sessions }`: one row per lost session with `id`, `outcome` (`back`, `other-session`,
  `not-yet`, `waiting`, `gave-up` or `failed`), `detail` and sometimes `sessionUrl`. `busy: true` means another
  reconnect was running and nothing was checked. `--enable` and `--disable` return `{ automatic }`.
- `trust` returns `id`, `path`, `trusted: false`, `origin`, `findings` (rows of `group`, `file` and
  `detail`), `unchecked`, `notes` and `confirm`, the command that trusts the repo. `confirm` is absent when
  something is in `unchecked`. `trust-confirm` returns `{ id, path, trusted: true, changed }`. If the
  repo is not what was shown, it fails with `error` and the fields of `trust`. For a repo that is
  already trusted, both return `changed: false`.
- `rule` returns `{ rule }`. A link gives the same JSON as the repo's id.
- `status` returns `{ servers }`: a list of rows with `id`, `state`, `pid`, `since`, `runs`,
  `lastExit`, `logPath`, `environmentId`, `sessionUrl`, `idleSince` (only when no session is open), `lostSince` (its process died and it did not
  come back) and `reconnectGaveUp: true` (3 restarts did not help). `status <id>` returns the same shape
  with one row.

Fields with no value (for example `pid` before launchd reports one, or `sessionUrl` on an idle
server) are left out of the JSON.

After a fresh start, `on` returns `state: "on"` and `alreadyRunning: false`. If the repo is already
running, `on` returns ok without restarting it: `alreadyRunning` is `true`, `warnings` is empty,
and the status fields `since`, `runs`, `lastExit` and, when idle, `idleSince` are added. Read `state` in that case: the
server may be crash-looping.

## States

| State           | Meaning                                                                                                                           |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `on`            | Server reachable (a session may or may not be attached; `status` shows `(idle)` when none is)                                     |
| `starting`      | Loaded, not connected yet                                                                                                         |
| `crash-looping` | Loaded, but restarting repeatedly (3 or more `Serving` log lines in 5 minutes, the latest not followed by `Connected` or `Ready`) |
| `off`           | Not loaded                                                                                                                        |

## What happens behind a command

1. `on` checks the repo (inside your roots, trusted by Claude Code, under the server cap), writes a
   launchd job for it and starts it.
2. launchd runs `claude remote-control` in the repo's folder, so project settings and tools load
   as they would in a terminal there.
3. `on` watches the server's log and returns once the server has connected, with the session URL.
4. `off` removes the job and waits until the server is gone.

## Behaviour

- **Reboot or login:** everything is off. Nothing starts by itself.
- **Crash:** launchd restarts the server and it reattaches the same session. A server that had been
  running a while came back after about 3 s; the 30 s throttle only applies when it crashes right
  after starting.
- **Session ends:** the server stays up and shows `on (idle)`; Duet can open a new session in the
  repo without turning it on again.
- **Session drops:** a session can also stop by itself, for example after the Mac slept. The repo
  then shows `on (session lost)`, and `on` doesn't restart it. `reconnect` does, in place: that one server
  process is told to stop and launchd starts it again, so the repo is never turned off, and the same session came
  back each time we restarted one by hand. It acts only when the log says the session's process died at
  least 5 minutes ago, none connected since, the server is online, and it has no child process, checked
  again right before. In any doubt it does nothing. It also does nothing once you have opened another session in the repo. After 3 restarts that didn't last, the background check rests for 6 hours, and `status` says so. Running
  `reconnect` yourself doesn't wait for that rest; everything else is checked all the same.
- **Automatic reconnect:** `reconnect --enable` has launchd do that check every 5 minutes. It acts only once
  the Mac has been awake for more than 5 minutes without a break, so it doesn't use up its tries in the
  short wakes of a sleeping Mac. A session lost in the night is back about 5 to 10 minutes after you open
  the Mac. If the Mac can't say how long it has been awake, `--enable` refuses and `doctor` warns. It is off until you turn it on, covers every
  repo that is on, the entry-point session included, and never starts one that is off. After a reboot it
  starts again with the first `on`. What it did is in `~/.local/state/duet-reach/logs/reconnect.log`.
- **Start timeout:** if the server does not connect within 45 s, `on` stops it, removes it and
  prints the last log lines.
- **Off:** waits until the server is gone (up to 10 s), so `off` followed by `on` starts a fresh
  server.
- **Cap:** at most 5 servers run at once (`cap` in the config; the `entry` repo doesn't count). At the cap, `on` fails and lists what is
  running by repo id (or by internal launchd label, `dev.duetreach.<slug>.<hash>`, if its saved id
  is missing). It also says which repos have been idle for 5 minutes or more and suggests a swap with
  `--replace`, or just an `off` if more servers run than the cap allows. `--replace` checks the other
  repo again and changes nothing if it is the `entry` repo, is `starting` or `crash-looping`, has an
  open session or had one in the last 5 minutes. duet-reach never stops anything you didn't name.
- **Worktrees:** can be turned on and are marked in `list`. They use the trust of their main checkout.
- **Logs:** `~/.local/state/duet-reach/logs/`, one file per repo, rotated on each fresh start (the previous one is kept as
  `.log.1`). `XDG_STATE_HOME` is honoured.

- **Trust:** `on` never trusts a repo by itself. `trust-confirm` refuses while the `ask` rule from `protect` is
  missing from `~/.claude/settings.json`, and `doctor` warns about it. `trust` lists every setting in the repo's `.claude`
  settings files and `.mcp.json`, in subfolders too, the header of skills and agents that set hooks or permissions, the whole
  file if it runs a shell, and git settings a clone doesn't write. Git hooks and workflow scripts are only named. `node_modules` is not looked into. `trust-confirm`
  takes one repo and the code `trust` showed; if any of those files changed since, it refuses and shows
  them again. See the [security model](./security.md#trusting-a-repo).

## Limits

- macOS only. You must be logged in at the Mac (launchd `gui` domain); behaviour with a locked
  screen is untested.
- A network loss of about 10 minutes is untested. Claude's docs say the server gives up and exits
  after that.
