# Setup

Install duet-reach, answer Claude Code's one-time questions, and keep it up to date. Next: [use it from Duet](./duet.md).

## Install

Requires macOS and Node 18.3 or newer.

```sh
npm i -g duet-reach
```

Install globally rather than using `npx` for daily use. `npx` works for one-off commands, but the
entry-point session's allow-list (see [Locking down](./duet.md#locking-down-the-entry-point-session)) matches the `duet-reach` command name, and a global
install keeps that name on the PATH.

## One-time setup

`duet-reach` runs servers in the background, with no terminal attached. Claude Code asks two
yes/no questions the first time, and in the background nobody is there to answer them: the server
would stop. So you answer them once by hand first.

| Step                                    | Once per… | Why                                                                                                                                                                                                             | Already done if…                                                                          |
| --------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1. Allow Remote Control                 | Mac       | Claude asks "Enable Remote Control? (y/n)" the first time `claude remote-control` runs.                                                                                                                         | You have used Remote Control on this Mac before.                                          |
| 2. Trust each repo                      | repo      | Claude asks whether you trust a folder before working in it. With no terminal, an untrusted folder makes the server exit with "Workspace not trusted" ([docs](https://code.claude.com/docs/en/remote-control)). | You have accepted Claude's prompt in that repo before. `duet-reach list` shows `trusted`. |
| 3. Tell duet-reach where your repos are | Mac       | So it can find repos by id.                                                                                                                                                                                     | `duet-reach doctor` shows `ok config`.                                                    |

**1. Allow Remote Control.** In a terminal:

```sh
claude remote-control   # answer y, wait for the "Connected" line, then press Ctrl+C
```

**2. Trust each repo you want to reach.** duet-reach can record it for you:

```sh
duet-reach trust my-repo                   # changes nothing: shows what trusting it turns on
duet-reach trust-confirm my-repo <code>    # with the code it showed
```

Read what it shows first, above all for a repo you didn't write: once trusted, a repo can run its own
commands on your Mac. Or do it by hand: run `claude` in the repo's folder, accept the prompt and type
`/exit`. `duet-reach trust` gives no code, and sends you there, when it cannot check everything. It needs
step 3 first.

You only need this for repos you will actually use. `duet-reach list` shows `untrusted` for the
ones still missing it, `duet-reach doctor` counts them and names the first three, and `duet-reach on` refuses them with the
same instruction. Git worktrees use the trust of their main checkout.

A new folder can be used once it is a git repo. Until then `on` and `trust` say so and suggest `git init`;
duet-reach never runs it for you.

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

| Key           | Default | What it does                                                                                                                                |
| ------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `cap`         | 5       | How many servers may be on at once                                                                                                          |
| `capacity`    | 2       | How many sessions each repo may have at once. Turn a running repo off and on to apply it                                                    |
| `waitSeconds` | 45      | How long `on` waits for a server to connect                                                                                                 |
| `entry`       | none    | The repo that runs your entry-point session, if you [run it in the background](./duet.md#running-the-entry-point-session-in-the-background) |

`init` also adds one `ask` rule, `Bash(*trust-confirm*)`, to `~/.claude/settings.json`, so Claude Code always
asks you before a repo is trusted. It changes nothing else there and says what it did. Don't edit that file at the same moment. If you moved
Claude Code's settings with `CLAUDE_CONFIG_DIR`, add the rule there by hand as well. Set up before this
version? Run `duet-reach protect` once to get it.

`init` also saves `claudePath` and `env` (the `PATH` and `HOME` the servers get).

## Reconnect by itself

A session can drop while the Mac sleeps. To have duet-reach bring it back, turn this on once:

```sh
duet-reach reconnect --enable     # --disable turns it off
```

It checks every 5 minutes, once the Mac has been awake for 5 minutes, and never touches a session that runs. See
[what it does exactly](./commands.md#what-happens-behind-a-command).

## Update

```sh
npm i -g duet-reach@latest
```

Coming from 0.5.0 or older, run `duet-reach protect` once (see [above](#one-time-setup)). Update your copy of the [skill](./duet.md#teach-duet-to-use-it) when the changelog says it changed. Servers that
are on keep running.

## Uninstall

```sh
duet-reach off --all
duet-reach reconnect --disable        # first, while duet-reach is still installed: the background check
duet-reach protect --remove           # and the ask rule
duet-reach off projects/duet-entry    # only if the entry-point session runs in the background
npm rm -g duet-reach
rm -r ~/.config/duet-reach ~/.local/state/duet-reach
```

`off --all` leaves the background check on, so turn it off as shown. If duet-reach is already gone, run
`launchctl bootout gui/$(id -u)/dev.duetreach.reconnect`; it also ends with a reboot.

`protect --remove` takes out the `ask` rule duet-reach added to `~/.claude/settings.json`. It leaves the
rule in place if duet-reach didn't add it. If duet-reach is already gone, delete `Bash(*trust-confirm*)` from `permissions.ask` in
that file by hand; left there, it does no harm.

Then close the entry-point session's terminal, if it has one, and remove the skill and its
Rules from Duet.
