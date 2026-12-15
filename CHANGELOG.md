# Changelog

All notable changes to `duet-reach` are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). While the version is `0.x`, minor
releases may include breaking changes, which are always called out below.

## [Unreleased]

## [0.1.0] - 2026-12-15

### Added

- First release: `init`, `list`, `on`, `off`, `status` and `doctor`.
- Each repo's `claude remote-control` server runs as its own launchd job, outlives the session
  that started it, restarts after a crash and is off after a reboot.
- `--json` on every command, with an `error` field on every failure.
- `list` and `doctor` show which repos still need Claude Code's one-time trust prompt.
