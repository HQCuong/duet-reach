# duet-reach

[![npm version](https://img.shields.io/npm/v/duet-reach.svg)](https://www.npmjs.com/package/duet-reach)
[![npm downloads](https://img.shields.io/npm/dm/duet-reach.svg)](https://www.npmjs.com/package/duet-reach)
[![CI](https://github.com/HQCuong/duet-reach/actions/workflows/ci.yml/badge.svg)](https://github.com/HQCuong/duet-reach/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
![Platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey.svg)
![Node >= 18.3](https://img.shields.io/badge/node-%3E%3D18.3-brightgreen.svg)

**Every repo. One message away.**

duet-reach lets Claude Duet work in any repo on your Mac, the moment you ask for it. No terminal, and
no servers left running for repos you aren't using.

![You ask in Claude Duet. duet-entry, a small session always on on your Mac, turns the repo on. Duet then works inside that repo, while your other repos stay off.](https://raw.githubusercontent.com/HQCuong/duet-reach/main/docs/images/how-it-works.svg)

1. **You ask in Duet**, in your own words: "Fix the rounding bug in my-repo."
2. **`duet-entry` turns the repo on.** It's a small Claude session on your Mac that runs duet-reach for
   Duet.
3. **Duet works inside the repo**, with the repo's own `CLAUDE.md`, skills and tools. When you're done,
   the repo is turned off again.

## Why

Duet can only open a Claude Code session in a folder where a Remote Control server is already running.
So you either stop to start one by hand, or keep one running for every repo, just in case.

| Without duet-reach                                | With duet-reach                                    |
| ------------------------------------------------- | -------------------------------------------------- |
| Open Terminal, find the folder, start a server    | Ask in Duet; ready in about 5 seconds in our tests |
| Work from a parent folder and lose the repo setup | Work in the repo's own folder, setup included      |
| A background server for every repo                | Only the repos you're using, 5 at most by default  |

## Get started

You need macOS, Node 18.3 or newer, and Claude Code.

**1. Install it and say where your repos are**

```sh
npm i -g duet-reach
claude remote-control                 # once: answer y, then Ctrl+C when connected
duet-reach init --root ~/projects     # the folder that holds your repos
```

**2. Trust each repo you want to use**, once

```sh
cd ~/projects/my-repo && claude       # accept the prompt, then type /exit
```

**3. Try it**

```sh
duet-reach doctor                     # checks the setup
duet-reach on my-repo                 # prints a session link
duet-reach off my-repo
```

**4. Connect Duet.** [Start `duet-entry` and give Duet the skill](./docs/duet.md). From then on, you only
talk to Duet.

## Everyday use

| Tell Duet                             | What happens                                              |
| ------------------------------------- | --------------------------------------------------------- |
| "Explain how login works in my-repo." | The repo is turned on and Duet answers from the real code |
| "Fix this issue: _GitHub link_"       | duet-reach finds the repo from the link                   |
| "Which repos are on?"                 | You get the list, idle ones included                      |
| "I'm done with my-repo."              | It is turned off                                          |

## Good to know

- **Your Mac must be awake and logged in**, with `duet-entry` running.
- **After a restart, everything is off.** Start `duet-entry` again; nothing else starts by itself.
- **Nothing is turned off behind your back.** At the limit, duet-reach suggests an idle repo and waits
  for you.
- **Whoever controls your claude.ai account can reach these repos.** Use two-factor authentication, and
  read the [security model](./docs/security.md).

## Documentation

| Page                                         | What's in it                                                 |
| -------------------------------------------- | ------------------------------------------------------------ |
| [Setup](./docs/setup.md)                     | One-time steps, settings, update and uninstall               |
| [Use it from Duet](./docs/duet.md)           | `duet-entry`, the skill and Rules, and how to customise them |
| [Commands](./docs/commands.md)               | Every command, JSON output, states and limits                |
| [Security model](./docs/security.md)         | What is checked, and what isn't protected                    |
| [Troubleshooting](./docs/troubleshooting.md) | What to do when something doesn't work                       |

## Prior art

[devsecopsinc/claude-remote-control](https://github.com/devsecopsinc/claude-remote-control) is a
bash, tmux-based tool with a broader scope. `duet-reach` is narrower: launchd services, one repo
per server, and a JSON interface for agents.

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](./CONTRIBUTING.md) and the
[Code of Conduct](./CODE_OF_CONDUCT.md).

## License

[MIT](./LICENSE)
