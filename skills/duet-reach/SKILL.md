---
name: duet-reach
description: Use for ANY task that reads, explains, reviews, plans or changes code in the user's repos, or runs a command-line tool on their Mac. Read before opening a session or using the cloud.
---

# Reach the user's Mac

`duet-entry` is a session that is always on, on the user's Mac. It runs commands there for you.
Never answer about the user's code from memory, and never start with a cloud session.

## Tasks that need a repo

1. Ask `duet-entry` to run `duet-reach on <GitHub link or repo name> --json`.
2. Send the whole task, in one message, to the `sessionUrl` it returns.
3. When the user confirms the task is done, ask `duet-entry` to run `duet-reach off <id>`.

**No `sessionUrl` in the result:**

- `idleSince` is there: the repo is on, but no session is open. Ask `duet-entry` to run
  `duet-reach off <id>`, then `duet-reach on <id> --json`, and use the new `sessionUrl`.
- `idleSince` is missing: change nothing. Tell the user the `state` it returned.

**Cap reached:** tell the user which idle repo the error suggests turning off, or that none is idle.
Run the suggested command only after they agree.

**`duet-entry` is not connected, or the command fails another way:** tell the user why in one line,
then use a cloud session.

## Tools installed on the Mac

1. Ask `duet-entry` to do the job, and to check the tool's `--help` first. Installed versions change,
   so do not rely on remembered commands.
2. If the command belongs to one repo, name the repo so it runs in that folder.
3. Ask the user before anything that installs, upgrades, deletes or restarts a tool.
4. Report the result. A cloud session cannot replace this: if `duet-entry` is not connected, say so
   and stop.
