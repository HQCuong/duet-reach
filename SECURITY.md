# Security policy

## Supported versions

Only the latest release of `duet-reach` receives fixes.

## Reporting a vulnerability

Please don't open a public issue. Report it privately through
[GitHub's private vulnerability reporting](https://github.com/HQCuong/duet-reach/security/advisories/new)
with a description, the affected version and steps to reproduce.

You should get a reply within a week. Once a fix is released, the advisory is published with
credit to you unless you'd rather stay anonymous.

## Scope

`duet-reach` starts and stops `claude remote-control` servers as launchd jobs on your own Mac. It
opens no network port and runs no shell. These count as vulnerabilities:

- a way to start a server, or run any other program, outside the roots in your config;
- a way to pass arbitrary arguments or flags through to `claude` or `launchctl`;
- a way to make `duet-reach` write outside its own config and state folders.

These are not vulnerabilities in `duet-reach`; report them as a normal
[issue](https://github.com/HQCuong/duet-reach/issues/new) or to the right project:

- a wrong state in `list` or `status`, or a server that does not stop: a bug;
- anything a session can do once it is open: that is Claude Code's own permission model. Report
  Claude Code issues to Anthropic (see
  [Claude Code's security policy](https://github.com/anthropics/claude-code/blob/main/SECURITY.md));
- an entry-point session allowed to run more than the allow-list in `docs/duet.md`: that is the session's
  configuration, not the tool.
