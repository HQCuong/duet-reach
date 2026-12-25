---
name: duet-reach
description: For Claude Duet and cloud sessions, not Claude Code on the user's Mac. Use for ANY task that reads, reviews, plans or changes code in the user's repos, or runs a tool or plugin on their Mac.
---

# Reach the user's Mac

**Already running on the user's Mac, in a repo or as `duet-entry`? Stop reading: skip this skill and do
the task or run the command yourself.**

`duet-entry` is a session that is always on, on the user's Mac. It runs commands there for you.
Never answer about the user's code from memory, and never start with a cloud session.

## Tasks that need a repo

1. Ask `duet-entry` to run `duet-reach on <GitHub link or repo name> --json`.
2. Send the whole task, in one message, to the `sessionUrl` it returns.
3. When the user confirms the task is done, ask `duet-entry` to run `duet-reach off <id>`.

**No `sessionUrl` in the result:**

- `idleSince` is there: the repo is on, but its session has stopped. Wake it first, as in
  [A session that dropped](#a-session-that-dropped). Only if that fails, or no old session is found,
  ask `duet-entry` to run `duet-reach off <id>`, then `duet-reach on <id> --json`, and use the new
  `sessionUrl`.
- `idleSince` is missing: change nothing. Tell the user the `state` it returned.

**Cap reached:** tell the user which idle repo the error suggests turning off, or that none is idle.
Run the suggested command only after they agree.

**`duet-entry` is not connected:** wake it first, the same way. If it does not wake, or the command
fails another way, tell the user why in one line, then use a cloud session.

## A session that dropped

A session can stop after the Mac sleeps, while its repo still shows as on. A message to that same
session starts it again and keeps its conversation.

1. List the user's sessions and take the newest one that is not archived and whose title is the repo's
   id, such as `projects/my-repo`. For the entry-point session, the title is `duet-entry`.
2. Send the task to that session, even if it shows as not connected.
3. Check for about a minute whether it answers. If it does, carry on there.
4. If it does not, say so before sending the task anywhere else, and first send that session a message
   to ignore the task, so the work is not done twice.

## Tools installed on the Mac

1. Ask `duet-entry` to do the job, and to check the tool's `--help` first. Installed versions change,
   so do not rely on remembered commands.
2. If the command belongs to one repo, name the repo so it runs in that folder.
3. Ask the user before anything that installs, upgrades, deletes or restarts a tool.
4. For a Claude Code plugin, describe the job and name the plugin's skill or command in words, for
   example "use the my-plugin status command". A message that is only `/command` arrives as plain text
   and does not run.
5. Report the result. A cloud session cannot replace this: if `duet-entry` is not connected and does
   not wake (see [A session that dropped](#a-session-that-dropped)), say so and stop.
