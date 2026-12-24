# duet-reach

[![npm version](https://img.shields.io/npm/v/duet-reach.svg)](https://www.npmjs.com/package/duet-reach)
[![npm downloads](https://img.shields.io/npm/dm/duet-reach.svg)](https://www.npmjs.com/package/duet-reach)
[![CI](https://github.com/HQCuong/duet-reach/actions/workflows/ci.yml/badge.svg)](https://github.com/HQCuong/duet-reach/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
![Platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey.svg)
![Node >= 18.3](https://img.shields.io/badge/node-%3E%3D18.3-brightgreen.svg)

**Every repo. One message away.**

duet-reach lets Claude Duet open a session in any repo on your Mac, the moment you ask for it.
No terminal. No detour. No servers left running for repos you aren't using.

## You live in Duet. Your code doesn't.

Duet is where your day happens: the plan, the tasks, the conversation. But Duet can only open a
Claude Code session in a folder where a Remote Control server is already running. And every repo
has its own world: its `CLAUDE.md`, its skills, its own tools and settings. They only load when the
session starts _in that repo_.

So you end up working around it:

- You leave Duet, open Terminal, `cd` into the repo, start `claude remote-control`, then come back
  and look for the session.
- Or you open the session in a parent folder, and lose everything that made the repo's setup worth
  having.
- Or you keep a server running for every repo, just in case, and your Mac carries dozens of
  background processes you'll never use.

The flow you built in Duet breaks every time the work moves to a new repo.

## So we built duet-reach.

One small tool that turns a repo's Remote Control server on when you need it, and off when you
don't. You ask in Duet. It does the rest.

- **On in seconds.** In our tests a repo was ready for Duet about 5 seconds after asking.
- **The real repo, every time.** The session starts in the repo's own folder, so its `CLAUDE.md`,
  skills and project tools load exactly as they would in a terminal there.
- **Nothing left behind.** Turn a repo off and its server is gone. Restart your Mac and everything
  is off.
- **It looks after itself.** If a server crashes, it comes back on its own, in the same session.
- **Made to be asked.** Short repo names instead of paths, and a machine-readable answer for every
  command, so the session in Duet always knows what happened.

## A morning with duet-reach

> _An illustrative example. The repo names are made up. Turning a repo on and off, the timings and
> reusing an idle server come from our own end-to-end test; the conversation with the entry-point
> session follows the setup described below._

**8:50, once a day.** You open Terminal in a small folder of its own and start the entry-point
session, the one Claude session that knows how to use duet-reach:

```sh
cd ~/duet-entry
claude remote-control --name duet-entry
```

You leave that window open and go to Duet. From now on, `duet-entry` is your front desk for every
repo on the Mac.

**9:10.** A bug report lands: checkout totals are off by a cent. You're in Duet, planning the day.
The fix lives in `checkout-api`, a repo with its own `CLAUDE.md`, a set of team skills and a project
tool that knows the database schema.

**Before duet-reach**, you'd switch to Terminal, find the folder, start a Remote Control server,
wait, switch back to Duet and hunt for the new session. Or you'd skip all that, open a session
somewhere higher up, and explain the project to Claude from scratch.

**With duet-reach**, you stay where you are and message `duet-entry`:

> **You → duet-entry:** Turn on checkout-api.
>
> **duet-entry:** _runs `duet-reach on checkout-api`_
>
> **duet-entry:** `checkout-api` is on. Here's the session: _claude.ai/code/session_…_

A few seconds later you're in a session inside `checkout-api`. Claude already has the project's
instructions and tools. You find the rounding bug, fix it, run the tests, open the pull request.

**10:30.** You close that session and open a new one in the same repo for the follow-up: the server
is still there, idle, ready. No need to ask `duet-entry` again.

**12:00.** Back to `duet-entry`:

> **You → duet-entry:** What's running? Turn off checkout-api.
>
> **duet-entry:** _runs `duet-reach status`, then `duet-reach off checkout-api`_
>
> **duet-entry:** Only `checkout-api` was on. It's off now.

Nothing keeps running except `duet-entry`, waiting for the next repo. Tomorrow, a different repo,
same one message.

## Get started

```sh
npm i -g duet-reach
claude remote-control                 # once: answer y, wait for "Connected", then Ctrl+C
(cd ~/projects/my-repo && claude)     # once per repo: accept the trust prompt, then /exit
duet-reach init --root ~/projects     # the folder that holds your repos
duet-reach doctor
duet-reach on my-repo
```

The one-time steps are explained in [One-time setup](#one-time-setup). To use it from Duet, also
[start the entry-point session](#what-has-to-keep-running) and
[teach Duet to use it](#teach-duet-to-use-it).

## Technical reference

Everything below is for setting up, scripting and troubleshooting duet-reach.

### How it works

```
Claude Duet ──message──▶ entry-point session (always on, on your Mac)
                              │  runs: duet-reach on my-repo
                              ▼
                         duet-reach ──▶ launchd job for my-repo
                                            │  runs: claude remote-control
                                            ▼
Claude Duet ◀──opens a session in my-repo── server (in the repo's folder)
```

1. `on` checks the repo (inside your roots, trusted by Claude Code, under the server cap), writes a
   launchd job for it and starts it.
2. launchd runs `claude remote-control` in the repo's folder, so project settings and tools load
   as they would in a terminal there.
3. `on` watches the server's log and returns once the server has connected, with the session URL.
4. `off` removes the job and waits until the server is gone.

### Install

Requires macOS and Node 18.3 or newer.

```sh
npm i -g duet-reach
```

Install globally rather than using `npx` for daily use. `npx` works for one-off commands, but the
entry-point session's allow-list (see below) matches the `duet-reach` command name, and a global
install keeps that name on the PATH.

### One-time setup

`duet-reach` runs servers in the background, with no terminal attached. Claude Code asks two
yes/no questions the first time, and in the background nobody is there to answer them: the server
would stop. So you answer them once by hand first.

| Step                                    | Once per… | Why                                                                                                                                                                                                             | Already done if…                                                               |
| --------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1. Allow Remote Control                 | Mac       | Claude asks "Enable Remote Control? (y/n)" the first time `claude remote-control` runs.                                                                                                                         | You have used Remote Control on this Mac before.                               |
| 2. Trust each repo                      | repo      | Claude asks whether you trust a folder before working in it. With no terminal, an untrusted folder makes the server exit with "Workspace not trusted" ([docs](https://code.claude.com/docs/en/remote-control)). | You have opened Claude in that repo before. `duet-reach list` shows `trusted`. |
| 3. Tell duet-reach where your repos are | Mac       | So it can find repos by id.                                                                                                                                                                                     | `duet-reach doctor` shows `ok config`.                                         |

**1. Allow Remote Control.** In a terminal:

```sh
claude remote-control   # answer y, wait for the "Connected" line, then press Ctrl+C
```

**2. Trust each repo you want to reach.** In a terminal, in that repo's folder:

```sh
cd ~/projects/my-repo
claude                  # accept the trust prompt, then type /exit
```

You only need this for repos you will actually use. `duet-reach list` shows `untrusted` for the
ones still missing it, `duet-reach doctor` counts them and names the first three, and `duet-reach on` refuses them with the
same instruction. Git worktrees count as separate folders, so each needs its own trust.

**3. Tell duet-reach where your repos are.**

```sh
duet-reach init --root ~/projects --root ~/work
duet-reach doctor
```

`init` writes `~/.config/duet-reach/config.json` (or under `XDG_CONFIG_HOME`). Options:
`--depth <n>` (how deep to look for repos, default 3) and `--yes` (replace an existing config; settings you
added, such as `cap` or `entry`, are lost).
Relative roots are saved as absolute paths. Two roots may not share a folder name (for example
`~/a/projects` and `~/b/projects`), because repo ids start with the root's folder name; `init`
refuses such roots and `doctor` reports them in an existing config.

Other settings, all optional, go in the same file:

| Key           | Default | What it does                                                                                                                       |
| ------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `cap`         | 5       | How many servers may be on at once                                                                                                 |
| `capacity`    | 2       | How many sessions each repo may have at once. Turn a running repo off and on to apply it                                           |
| `waitSeconds` | 45      | How long `on` waits for a server to connect                                                                                        |
| `entry`       | none    | The repo that runs your entry-point session, if you [run it in the background](#running-the-entry-point-session-in-the-background) |

`init` also saves `claudePath` and `env` (the `PATH` and `HOME` the servers get).

### Update

```sh
npm i -g duet-reach@latest
duet-reach rule            # paste it into Duet again if the changelog says the rule changed
```

If you use the skill instead of the rule, update your copy when the changelog says it changed.

Servers that are on keep running.

### Uninstall

```sh
duet-reach off --all
duet-reach off projects/duet-entry    # only if the entry-point session runs in the background
npm rm -g duet-reach
rm -r ~/.config/duet-reach ~/.local/state/duet-reach
```

Then close the entry-point session's terminal, if it has one, and remove the rule, or the
skill and its Rules, from Duet.

### Commands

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
duet-reach doctor          # check config, roots, claude and trust
duet-reach rule            # print the rule to paste into Duet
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

#### JSON output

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
  returns `{ configPath, config, nextSteps }`.
- `rule` returns `{ rule }`. A link gives the same JSON as the repo's id.
- `status` returns `{ servers }`: a list of rows with `id`, `state`, `pid`, `since`, `runs`,
  `lastExit`, `logPath`, `environmentId`, `sessionUrl` and `idleSince` (only when no session is open). `status <id>` returns the same shape
  with one row.

Fields with no value (for example `pid` before launchd reports one, or `sessionUrl` on an idle
server) are left out of the JSON.

After a fresh start, `on` returns `state: "on"` and `alreadyRunning: false`. If the repo is already
running, `on` returns ok without restarting it: `alreadyRunning` is `true`, `warnings` is empty,
and the status fields `since`, `runs`, `lastExit` and, when idle, `idleSince` are added. Read `state` in that case: the
server may be crash-looping.

#### States

| State           | Meaning                                                                                                                           |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `on`            | Server reachable (a session may or may not be attached; `status` shows `(idle)` when none is)                                     |
| `starting`      | Loaded, not connected yet                                                                                                         |
| `crash-looping` | Loaded, but restarting repeatedly (3 or more `Serving` log lines in 5 minutes, the latest not followed by `Connected` or `Ready`) |
| `off`           | Not loaded                                                                                                                        |

### Usage with Claude Duet

1. Keep one always-on "entry-point session" on the Mac, in a dedicated folder (see
   [What has to keep running](#what-has-to-keep-running)).
2. From Duet, message that session, for example:
   - "List my repos."
   - "Turn on my-repo."
   - "Turn off my-repo."
3. The session runs `duet-reach on my-repo`, which prints the session URL once the server has
   connected (up to 45 s).
4. Open the new session in that repo from Duet. You can close it and open new ones while the
   server is on. When finished, ask the entry-point session to turn it off.

#### Teach Duet to use it

Duet doesn't know about duet-reach until you tell it. There are two ways; pick one:

- **[A skill and three Rules](#a-skill-and-rules)**: nothing long in Duet's instructions, and
  easy to adapt.
- **[One pasted rule](#add-a-rule)**: three lines of text. Use it if you can't add skills, or for
  another agent.

#### A skill and Rules

The skill tells Duet _how_ to use duet-reach. The Rules tell it _when_ to, and what to ask you first.
This setup is new: we haven't confirmed yet how reliably Duet opens the skill by itself, so do the
check in step 3.

**1. Add the skill.** Download [`SKILL.md`](./skills/duet-reach/SKILL.md), put it in a folder named
`duet-reach`, zip that folder and add it under Skills in Claude's settings. Or attach the file in Duet
and ask it to save the skill to your account without rewriting it.

**2. Add three Rules** in Duet's settings:

| Action                                                                                                                             | Claude         |
| ---------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `Answer about my repos' code or open a cloud session for it without first trying duet-entry on my Mac, using the duet-reach skill` | Won't do this  |
| `Turn off a repo to make room for another one, including by messaging duet-entry`                                                  | Asks you first |
| `Install, upgrade, delete or restart a tool on my Mac, including by messaging duet-entry`                                          | Asks you first |

If Duet asks for approval each time it messages a session, you can also add
`Send a message to another Claude session or Claude Code session` as "Usually doesn't ask". It covers
every session, not only `duet-entry`.

**3. Check it.** Remove the pasted rule if you had one, start a new conversation and try:

| Ask Duet                                        | It works if                                                            |
| ----------------------------------------------- | ---------------------------------------------------------------------- |
| "Explain how the code in my-repo is organised." | It asks `duet-entry` to turn `my-repo` on, then answers from the code. |
| "Write a short email asking for a day off."     | It doesn't contact `duet-entry`.                                       |

If Duet skips the skill, make the skill's `description` closer to how you ask, or use the pasted rule.

**Make it yours.** The skill and the Rules are a starting point; edit them to fit how you work:

- **Names:** if your entry-point session or your skill has another name, change it everywhere in the
  skill and in the Rules. The command stays `duet-reach`.
- **Cloud sessions:** to never use them, replace "then use a cloud session" with "then stop".
- **Asking first:** pick another choice for a Rule, or add your own.
- **Other tools on your Mac:** name the ones you use in the skill's `description`, or delete that
  section and its Rule if you only want repos. If you
  [locked down the entry-point session](#locking-down-the-entry-point-session), its allow-list covers
  only `duet-reach`, so other tools need your approval or their own entry. Each one you add widens
  what that session can do.

#### Add a rule

This is the second way: one rule to paste, no skill needed. Without a rule or the skill, Duet may
open a session in a repo with its own "create session" tool. In our test that session stayed pending, waiting for a server that wasn't running. Add a rule so Duet goes
through duet-reach instead, and you can just say "update this PR" or "fix this issue".

The rule covers tasks that only read code too: explaining how something works, reviewing, planning
or estimating. In our use, a rule limited to code changes left Duet answering those from memory
instead of opening the repo. It also puts your Mac first: in our use, Duet without it went straight
to a cloud session. It still falls back to the cloud when the entry-point session can't be reached,
and says why. Add the rule to:

- **Claude Duet**: its instructions
- **Claude Code**: `CLAUDE.md`
- Or the equivalent in your agent

**The rule.** `duet-reach rule` prints it, ready to paste. If your entry-point session has another
name, pass it: `duet-reach rule --entry front-desk`.

```txt
For any task that needs code from my repos (reading or changing it), don't guess: ask "duet-entry" to run `duet-reach on <GitHub link or repo name> --json`, then send the task to the sessionUrl it returns.
If the cap is reached, tell me which idle repo it suggests turning off (or that none is idle), and run its suggestion only after my OK. If duet-entry is not connected or the command fails otherwise, tell me why in one line, then use a cloud session.
When I confirm the task is done, ask duet-entry to run `duet-reach off <id>`.
```

Two tasks in the same repo at the same time share one working tree, so they can get in each
other's way (for example by switching branches). Finish one before starting the next.

#### What has to keep running

| Part                    | Keep it running?                                                                                           | Notes                                                                                                                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `duet-reach` itself     | No                                                                                                         | Each command runs for a few seconds and exits. Nothing of its own runs in the background.                                                                                                |
| Repo servers            | No terminal needed                                                                                         | launchd runs them, independent of any window, and restarts them after a crash. After a reboot they are all off.                                                                          |
| The entry-point session | **Yes**, in one terminal window or [in the background](#running-the-entry-point-session-in-the-background) | Without it Duet has nobody to ask to turn a repo on. Logging out or rebooting stops it, as does closing its terminal window; start it again afterwards.                                  |
| The Mac                 | Awake and logged in                                                                                        | Claude Code's own help: "Keep this computer awake and this command running, or the session stops." Remote Control reconnects after sleep, but nothing is reachable while the Mac sleeps. |

Set up its folder once:

```sh
mkdir -p ~/duet-entry/.claude         # save the settings.json below in here
cd ~/duet-entry
claude                                # accept the trust prompt, then /exit
```

Then start it, and leave that window open:

```sh
cd ~/duet-entry
claude remote-control --name duet-entry
```

#### Running the entry-point session in the background

duet-reach can also run the entry-point session itself, as one more repo: no window to keep open,
and launchd restarts it after a crash. The folder must be a git repo under one of your roots (here
`~/projects`):

```sh
mkdir ~/projects/duet-entry && cd ~/projects/duet-entry
git init
claude                                # accept the trust prompt, then /exit
```

1. Add the `.claude/settings.json` below to that folder.
2. Turn it on: `duet-reach on projects/duet-entry`.
3. In `~/.config/duet-reach/config.json`, add `"entry": "projects/duet-entry"`, using the full id
   `duet-reach list` shows. It then takes no place under the cap, is never suggested for turning off,
   and `off --all` leaves it on. `doctor` tells you when it is off.
4. Close the entry-point session you ran in a terminal, so Duet doesn't message the wrong one.
5. The session is now named after its repo id. Print the rule with that name and paste it into Duet
   again: `duet-reach rule --entry projects/duet-entry`. If you use the skill, change the name in the
   skill and in Duet's Rules instead.

Worth knowing:

- `duet-reach off projects/duet-entry` still stops it. Don't do that from Duet: nothing would be left
  to turn it on again.
- After a reboot it is off like every other repo. Run `duet-reach on projects/duet-entry` once.
- We are trying this as a way around Duet losing the entry-point session after the Mac slept. It is
  not confirmed yet.

#### Locking down the entry-point session

Start the entry-point session in a dedicated folder whose `.claude/settings.json` allows only these
commands:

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

This allow-list keeps the session from doing other things **by mistake**. It is **not** a security
boundary against someone who controls your claude.ai account:

- From the app, the account holder can switch a Remote Control session's permission mode and
  approve any request it forwards
  ([permission modes](https://code.claude.com/docs/en/permission-modes),
  [Remote Control](https://code.claude.com/docs/en/remote-control)).
- Threads started from a claude.ai project on this Mac may run in auto mode
  ([projects](https://code.claude.com/docs/en/claude-projects)).
- Your global Claude Code hooks, plugins, MCP servers and allow rules load into this session too.
- `duet-reach on` can open a full session in any trusted repo under your roots. That is the point of
  the tool, and it means anyone who can message the entry-point session can work in those repos.

So the real protection is your claude.ai account: use two-factor authentication, and if your
account offers Remote Control's trusted-devices setting, turn it on (see the
[Remote Control docs](https://code.claude.com/docs/en/remote-control)). `duet-reach`'s own guards
(below) only constrain the CLI.

### Security model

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

To report a vulnerability, see [SECURITY.md](./SECURITY.md).

### Behaviour

- **Reboot or login:** everything is off. Nothing starts by itself.
- **Crash:** launchd restarts the server and it reattaches the same session. A server that had been
  running a while came back after about 3 s; the 30 s throttle only applies when it crashes right
  after starting.
- **Session ends:** the server stays up and shows `on (idle)`; Duet can open a new session in the
  repo without turning it on again.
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
- **Worktrees:** can be turned on and are marked in `list`. Each needs its own trust prompt.
- **Logs:** `~/.local/state/duet-reach/logs/`, one file per repo, rotated on each fresh start (the previous one is kept as
  `.log.1`). `XDG_STATE_HOME` is honoured.

### Troubleshooting

| Symptom                                                                        | What to do                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `on` refuses: repo not trusted                                                 | Run `claude` once in that repo's folder and accept the trust prompt.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `on` times out after 45 s                                                      | Read the log lines it prints. If the one-time consent was never accepted, run `claude remote-control` once by hand.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `on` refuses: cap reached                                                      | Run the command the message suggests. If it only turns a repo off, or none is idle (pick one with `duet-reach status`, then `off` it), run `on` again.                                                                                                                                                                                                                                                                                                                                                                                     |
| A repo is missing from `list`                                                  | Check that it is a git repo, that its root is in your config (`doctor`) and that it is within `--depth` levels of the root. Repos inside another repo, hidden folders, `node_modules` and symlinked folders are not scanned.                                                                                                                                                                                                                                                                                                               |
| `status` stays `starting` or `crash-looping`                                   | Look at the repo's log in `~/.local/state/duet-reach/logs/`. Fix the cause, then `off` and `on` again.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Repo tools (MCP servers) don't load in Duet                                    | They start the same way as in a terminal in that folder. Check they work there first; a tool that needs Docker needs it running.                                                                                                                                                                                                                                                                                                                                                                                                           |
| Duet says the entry-point session is not connected (often after the Mac slept) | Its terminal may show it reconnected while Duet still shows it offline, a Remote Control sync issue others report too ([#34531](https://github.com/anthropics/claude-code/issues/34531)). In its terminal press Ctrl+C and run `claude remote-control --name duet-entry` again. If it keeps happening, try [running it in the background](#running-the-entry-point-session-in-the-background) (not confirmed to help). Already there? In any terminal, run `duet-reach off projects/duet-entry`, then `duet-reach on projects/duet-entry`. |
| Anything else                                                                  | `duet-reach doctor --json`, then open an [issue](https://github.com/HQCuong/duet-reach/issues/new) with its output.                                                                                                                                                                                                                                                                                                                                                                                                                        |

### Limits

- macOS only. You must be logged in at the Mac (launchd `gui` domain); behaviour with a locked
  screen is untested.
- A network loss of about 10 minutes is untested. Claude's docs say the server gives up and exits
  after that.

### Prior art

[devsecopsinc/claude-remote-control](https://github.com/devsecopsinc/claude-remote-control) is a
bash, tmux-based tool with a broader scope. `duet-reach` is narrower: launchd services, one repo
per server, and a JSON interface for agents.

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](./CONTRIBUTING.md) and the
[Code of Conduct](./CODE_OF_CONDUCT.md).

## License

[MIT](./LICENSE)
