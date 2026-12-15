#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LaunchdBackend } from './backend/launchd.js';
import { parseCli } from './cli-args.js';
import type { CliArgs } from './cli-args.js';
import { failed, messageOf } from './commands/context.js';
import type { Ctx, Result } from './commands/context.js';
import { runDoctor } from './commands/doctor.js';
import { runList } from './commands/list.js';
import { runOff } from './commands/off.js';
import { runOn } from './commands/on.js';
import { runStatus } from './commands/status.js';
import { loadConfig } from './config.js';
import { DuetReachError, NoUserIdError, UsageError } from './errors.js';
import { stateDir } from './paths.js';
import { realRunner } from './runner.js';
import { plistDir } from './state-layout.js';

const USAGE = `Usage: duet-reach <command> [options]

Commands:
  list              Show repos under the configured roots and their state
  on <id>           Start a remote-control server for a repo
  off <id> | --all  Stop one server, or every managed server
  status [id]       Show managed servers, or one repo
  doctor            Check config, roots, claude and trust

Options:
  --json            Print JSON instead of text
  -h, --help        Show this help`;

type Command = (ctx: Ctx) => Promise<Result>;

interface CommandDef {
  flags: string[];
  minArgs: number;
  maxArgs: number;
  build: (args: CliArgs) => Command;
}

const COMMANDS: Record<string, CommandDef> = {
  list: { flags: [], minArgs: 0, maxArgs: 0, build: () => (ctx) => runList(ctx, {}) },
  on: {
    flags: [],
    minArgs: 1,
    maxArgs: 1,
    build:
      ({ positionals: [id = ''] }) =>
      (ctx) =>
        runOn(ctx, { id }),
  },
  off: {
    flags: ['all'],
    minArgs: 0,
    maxArgs: 1,
    build: ({ all, positionals: [id] }) => {
      if (all === (id !== undefined)) throw new UsageError('off takes a repo id or --all.');
      return (ctx) => runOff(ctx, all ? { all } : { id });
    },
  },
  status: {
    flags: [],
    minArgs: 0,
    maxArgs: 1,
    build:
      ({ positionals: [id] }) =>
      (ctx) =>
        runStatus(ctx, { id }),
  },
  doctor: { flags: [], minArgs: 0, maxArgs: 0, build: () => (ctx) => runDoctor(ctx, {}) },
};

function commandFor(args: CliArgs): Command {
  const def = args.command === undefined ? undefined : COMMANDS[args.command];
  if (!def) {
    throw new UsageError(args.command ? `Unknown command: ${args.command}\n\n${USAGE}` : USAGE);
  }
  const extraFlag = args.flags.find((flag) => !def.flags.includes(flag));
  if (extraFlag) throw new UsageError(`${args.command} does not take --${extraFlag}.`);
  const count = args.positionals.length;
  if (count < def.minArgs) throw new UsageError(`${args.command} needs a repo id.`);
  if (count > def.maxArgs) {
    throw new UsageError(`Unexpected argument: ${args.positionals[def.maxArgs]}`);
  }
  return def.build(args);
}

function currentUid(): number {
  if (!process.getuid) throw new NoUserIdError();
  return process.getuid();
}

async function realCtx(): Promise<Ctx> {
  const dir = stateDir();
  return {
    cfg: await loadConfig(),
    backend: new LaunchdBackend(realRunner, plistDir(dir), currentUid()),
    stateDir: dir,
    now: () => new Date(),
    claudeJsonPath: join(homedir(), '.claude.json'),
    platform: process.platform,
  };
}

function failureOf(error: unknown): Result {
  if (error instanceof DuetReachError) return failed(error.message);
  return failed(`Unexpected error: ${messageOf(error)}`);
}

async function execute(argv: string[], buildCtx: () => Promise<Ctx>): Promise<Result> {
  const args = parseCli(argv);
  if (args.help) return { ok: true, data: { usage: USAGE }, text: USAGE };
  const command = commandFor(args);
  return command(await buildCtx());
}

export async function main(
  argv: string[],
  buildCtx: () => Promise<Ctx> = realCtx,
  print: (line: string) => void = (line) => console.log(line),
): Promise<number> {
  const result = await execute(argv, buildCtx).catch(failureOf);
  // A parse failure still honours --json, so agents always get JSON when they ask for it.
  print(argv.includes('--json') ? JSON.stringify(result.data) : result.text);
  return result.ok ? 0 : 1;
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    // npm installs the binary as a symlink, so compare real paths.
    return realpathSync(entry) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  void main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
