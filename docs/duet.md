# Use it from Claude Duet

Do the [setup](./setup.md) first. Then start the entry-point session and teach Duet to use it.

## How it goes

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

## What has to keep running

| Part                    | Keep it running?                                                                                           | Notes                                                                                                                                                                                                                                                           |
| ----------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `duet-reach` itself     | No                                                                                                         | Each command runs for a few seconds and exits. Nothing of its own runs in the background.                                                                                                                                                                       |
| Repo servers            | No terminal needed                                                                                         | launchd runs them, independent of any window, and restarts them after a crash. After a reboot they are all off.                                                                                                                                                 |
| The entry-point session | **Yes**, in one terminal window or [in the background](#running-the-entry-point-session-in-the-background) | Without it Duet has nobody to ask to turn a repo on. Logging out or rebooting stops it, as does closing its terminal window; start it again afterwards.                                                                                                         |
| The Mac                 | Awake and logged in                                                                                        | Claude Code's own help: "Keep this computer awake and this command running, or the session stops." Nothing is reachable while the Mac sleeps. Remote Control usually reconnects afterwards; `duet-reach reconnect --enable` brings back a session that dropped. |

Set up its folder once:

```sh
mkdir -p ~/duet-entry/.claude         # save settings.json in here, see "Locking down" below
cd ~/duet-entry
claude                                # accept the trust prompt, then /exit
```

Then start it, and leave that window open:

```sh
cd ~/duet-entry
claude remote-control --name duet-entry
```

## Teach Duet to use it

Without this, Duet may open a session in a repo with its own "create session" tool. In our test that
session stayed pending, waiting for a server that wasn't running. A skill and four Rules make Duet go
through duet-reach instead, so you can just say "update this PR", "fix this issue" or "explain how
this works". Your Mac comes first; for repo work only, Duet falls back to a cloud session when the
entry-point session can't be reached, and says why.

The skill tells Duet _how_ to use duet-reach. The Rules tell it _when_ to, and what to ask you first.
This setup is new: we haven't confirmed yet how reliably Duet opens the skill by itself, so do the
check in step 3.

**1. Add the skill.** Download [`SKILL.md`](../skills/duet-reach/SKILL.md), put it in a folder named
`duet-reach`, zip that folder and add it under Skills in Claude's settings. Or attach the file in Duet
and ask it to save the skill to your account without rewriting it.

**2. Add four Rules** in Duet's settings:

| Action                                                                                                                             | Claude         |
| ---------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `Answer about my repos' code or open a cloud session for it without first trying duet-entry on my Mac, using the duet-reach skill` | Won't do this  |
| `Turn off a repo to make room for another one, including by messaging duet-entry`                                                  | Asks you first |
| `Trust a repo on my Mac (duet-reach trust-confirm), including by messaging duet-entry`                                             | Asks you first |
| `Install, upgrade, delete or restart a tool on my Mac, including by messaging duet-entry`                                          | Asks you first |

If Duet asks for approval each time it messages a session, you can also add
`Send a message to another Claude session or Claude Code session` as "Usually doesn't ask". It covers
every session, not only `duet-entry`.

**3. Check it.** If you pasted the rule from an earlier version into Duet, remove it. Then start a new
conversation and try:

| Ask Duet                                        | It works if                                                            |
| ----------------------------------------------- | ---------------------------------------------------------------------- |
| "Explain how the code in my-repo is organised." | It asks `duet-entry` to turn `my-repo` on, then answers from the code. |
| "Write a short email asking for a day off."     | It doesn't contact `duet-entry`.                                       |

If Duet skips the skill, make the skill's `description` closer to how you ask.

**Make it yours.** The skill and the Rules are a starting point; edit them to fit how you work:

- **Names:** if your entry-point session or your skill has another name, change it everywhere in the
  skill and in the Rules. The command stays `duet-reach`.
- **Cloud sessions:** to never use them, replace rule 3 in the skill with "Never use a cloud session. If
  `duet-entry` does not come back or its command fails, tell the user why and stop."
- **Asking first:** pick another choice for a Rule, or add your own.
- **Other tools on your Mac:** name the ones you use in the skill's `description`. If you only want
  repos, delete the skill's "Files and tools on the Mac" section, what its description and rules say
  about files and tools, and the Duet Rule about tools. If you
  [locked down the entry-point session](#locking-down-the-entry-point-session), its allow-list covers
  only `duet-reach`, so other tools need your approval or their own entry. Each one you add widens
  what that session can do.

Two tasks in the same repo at the same time share one working tree, so they can get in each
other's way (for example by switching branches). Finish one before starting the next.

## Running the entry-point session in the background

duet-reach can also run the entry-point session itself, as one more repo: no window to keep open,
and launchd restarts it after a crash. The folder must be a git repo under one of your roots (here
`~/projects`):

```sh
mkdir ~/projects/duet-entry && cd ~/projects/duet-entry
git init
claude                                # accept the trust prompt, then /exit
```

1. Add the `.claude/settings.json` from
   [Locking down](#locking-down-the-entry-point-session) to that folder.
2. Turn it on: `duet-reach on projects/duet-entry`.
3. In `~/.config/duet-reach/config.json`, add `"entry": "projects/duet-entry"`, using the full id
   `duet-reach list` shows. It then takes no place under the cap, is never suggested for turning off,
   and `off --all` leaves it on. `doctor` tells you when it is off.
4. Close the entry-point session you ran in a terminal, so Duet doesn't message the wrong one.
5. The session is now named after its repo id. Change `duet-entry` to that name (here
   `projects/duet-entry`) in the skill and in Duet's Rules.

Worth knowing:

- `duet-reach off projects/duet-entry` still stops it. Don't do that from Duet: nothing would be left
  to turn it on again.
- After a reboot it is off like every other repo. Run `duet-reach on projects/duet-entry` once.
- It can still drop after the Mac slept: launchd restarts the server, not a session that stopped
  inside it. Run `duet-reach reconnect --enable` once and duet-reach brings such a session back by itself,
  usually within 10 minutes of the Mac waking. This only covers an entry-point session that duet-reach runs, not one in a terminal window.

## Locking down the entry-point session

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
      "Bash(duet-reach doctor*)",
      "Bash(duet-reach trust *)",
      "Bash(duet-reach reconnect)",
      "Bash(duet-reach reconnect --json)"
    ],
    "ask": ["Bash(*trust-confirm*)"]
  }
}
```

Keep `trust-confirm` out of `allow`, and don't allow `duet-reach *`: that command trusts a repo, so you
must approve it each time. **The question shows in the entry-point session itself, not in your Duet chat.**
Open that session to approve; the skill has Duet send you its link. The `ask` rule makes Claude Code ask you even in auto mode
([docs](https://code.claude.com/docs/en/permissions)). `duet-reach init` or `duet-reach protect` adds the
same rule to `~/.claude/settings.json`, for your other sessions.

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
(see the [security model](./security.md)) only constrain the CLI.
