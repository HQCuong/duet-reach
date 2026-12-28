#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { awakeMs } from './backend/awake.js';
import { LaunchdBackend } from './backend/launchd.js';
import { parseCli } from './cli-args.js';
import type { CliArgs } from './cli-args.js';
import { failed, messageOf } from './commands/context.js';
import type { Ctx, Result } from './commands/context.js';
import { runDoctorFrom } from './commands/doctor.js';
import { runInit } from './commands/init.js';
import { runList } from './commands/list.js';
import { runOff } from './commands/off.js';
import { runOn } from './commands/on.js';
import { runReconnect } from './commands/reconnect.js';
import { runRule } from './commands/rule.js';
import { runStatus } from './commands/status.js';
import { loadConfig } from './config.js';
import {
  DuetReachError,
  HomeMissingError,
  NoUserIdError,
  UsageError,
  redactCredentials,
} from './errors.js';
import { configPath, stateDir } from './paths.js';
import { tightenExisting } from './private-fs.js';
import { realRunner } from './runner.js';
import { jobsDir, plistDir } from './state-layout.js';
import { closest } from './suggest.js';
import { rulePlaces } from './ask-rule/store.js';
import { runProtect } from './commands/protect.js';
import { runTrust, runTrustConfirm } from './commands/trust.js';
import { packageVersion } from './version.js';

const USAGE = `Usage: duet-reach <command> [options]

Commands:
  list [text]       Show repos under the configured roots and their state
                    (--on, --trusted, --untrusted to filter)
  on <id|link>      Start a remote-control server for a repo
                    (--replace <id>: turn that idle repo off first)
  off <id|link>     Stop one server (--all: all but the entry-point session)
  status [id|link]  Show managed servers, or one repo
  reconnect [id]    Restart repos whose session is gone; running ones are left alone
                    (--enable, --disable: do it every 5 minutes)
  trust <id|link>   Show what trusting a repo turns on; changes nothing
  trust-confirm <id> <code>
                    Trust that one repo, with the code \`trust\` showed
  doctor            Check config, roots, claude and trust
  protect           Make Claude Code always ask you before a repo is trusted
                    (init does this too; --remove: undo it before uninstalling)
  init              Create the config (--root <dir> ..., --depth <n>, --yes)
  rule              Print the rule to paste into Duet (--entry <session name>)

A link is a GitHub link to the repo, a PR or an issue; it finds the repo by its git remote.

Options:
  --json            Print JSON instead of text
  -h, --help        Show this help
  -v, --version     Show the installed version`;

type Command = (ctx: Ctx) => Promise<Result>;

interface CommandBase {
  flags: string[];
  minArgs: number;
  maxArgs: number;
}

interface CtxCommandDef extends CommandBase {
  build: (args: CliArgs) => Command;
}

// Runs before any config exists, so it must not build a Ctx.
interface StandaloneCommandDef extends CommandBase {
  standalone: (args: CliArgs, io: Io) => Promise<Result>;
}

interface Io {
  env: NodeJS.ProcessEnv;
  isTTY: boolean;
}

// Builds the Ctx itself, so it can report a broken config instead of failing on it.
interface DiagnosticCommandDef extends CommandBase {
  diagnose: (buildCtx: () => Promise<Ctx>) => Promise<Result>;
}

type CommandDef = CtxCommandDef | StandaloneCommandDef | DiagnosticCommandDef;
type Execution = (buildCtx: () => Promise<Ctx>) => Promise<Result>;

const COMMANDS: Record<string, CommandDef> = {
  list: {
    flags: ['on', 'trusted', 'untrusted'],
    minArgs: 0,
    maxArgs: 1,
    build:
      ({ positionals: [query], on, trust }) =>
      (ctx) =>
        runList(ctx, { query, on, trust }),
  },
  on: {
    flags: ['replace'],
    minArgs: 1,
    maxArgs: 1,
    build:
      ({ positionals: [id = ''], replace }) =>
      (ctx) =>
        runOn(ctx, { id, replace }),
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
  reconnect: {
    flags: ['enable', 'disable', 'quiet'],
    minArgs: 0,
    maxArgs: 1,
    build: ({ enable, disable, quiet, positionals: [id] }) => {
      if (enable && disable) throw new UsageError('Use --enable or --disable, not both.');
      if (id !== undefined && (enable || disable)) {
        throw new UsageError('--enable and --disable are for all repos; leave out the id.');
      }
      return (ctx) => runReconnect(ctx, { id, enable, disable, quiet });
    },
  },
  trust: {
    flags: [],
    minArgs: 1,
    maxArgs: 1,
    build:
      ({ positionals: [id = ''] }) =>
      (ctx) =>
        runTrust(ctx, { id }),
  },
  'trust-confirm': {
    flags: [],
    minArgs: 1,
    maxArgs: 2,
    build:
      ({ positionals: [id = '', code] }) =>
      (ctx) =>
        runTrustConfirm(ctx, { id, code }),
  },
  doctor: { flags: [], minArgs: 0, maxArgs: 0, diagnose: runDoctorFrom },
  init: {
    flags: ['root', 'depth', 'yes'],
    minArgs: 0,
    maxArgs: 0,
    standalone: ({ roots, depth, yes }, { env, isTTY }) =>
      runInit({ roots, depth, yes, env, isTTY }),
  },
  // Needs no config, so the rule can still be removed when the config is broken or gone.
  protect: {
    flags: ['remove'],
    minArgs: 0,
    maxArgs: 0,
    standalone: ({ remove }, { env }) => {
      if (!env.HOME) throw new HomeMissingError();
      return runProtect(rulePlaces(env.HOME, stateDir(env)), { remove });
    },
  },
  rule: {
    flags: ['entry'],
    minArgs: 0,
    maxArgs: 0,
    standalone: ({ entry }) => runRule({ entry }),
  },
};

function unknownCommand(name: string): string {
  const guess = closest(name, Object.keys(COMMANDS));
  const hint = guess ? `. Did you mean "${guess}"?` : '';
  return `Unknown command: ${redactCredentials(name)}${hint}\n\n${USAGE}`;
}

function commandFor(args: CliArgs, io: Io): Execution {
  // hasOwn keeps inherited names such as "constructor" from looking like commands.
  const def =
    args.command !== undefined && Object.hasOwn(COMMANDS, args.command)
      ? COMMANDS[args.command]
      : undefined;
  if (!def) throw new UsageError(args.command ? unknownCommand(args.command) : USAGE);
  const extraFlag = args.flags.find((flag) => !def.flags.includes(flag));
  if (extraFlag) throw new UsageError(`${args.command} does not take --${extraFlag}.`);
  const count = args.positionals.length;
  if (count < def.minArgs) throw new UsageError(`${args.command} needs a repo id.`);
  if (count > def.maxArgs) {
    throw new UsageError(
      `Unexpected argument: ${redactCredentials(args.positionals[def.maxArgs] ?? '')}`,
    );
  }
  if ('standalone' in def) return () => def.standalone(args, io);
  if ('diagnose' in def) return (buildCtx) => def.diagnose(buildCtx);
  const command = def.build(args);
  return async (buildCtx) => command(await buildCtx());
}

function currentUid(): number {
  if (!process.getuid) throw new NoUserIdError();
  return process.getuid();
}

// What a background run needs to find the same config and state, and launchctl.
function ownEnv({ XDG_CONFIG_HOME, XDG_STATE_HOME }: NodeJS.ProcessEnv): Record<string, string> {
  return {
    HOME: homedir(),
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    ...(XDG_CONFIG_HOME === undefined ? {} : { XDG_CONFIG_HOME }),
    ...(XDG_STATE_HOME === undefined ? {} : { XDG_STATE_HOME }),
  };
}

export async function realCtx(): Promise<Ctx> {
  const dir = stateDir();
  await tightenExisting(dir, configPath());
  return {
    cfg: await loadConfig(),
    backend: new LaunchdBackend(realRunner, plistDir(dir), currentUid()),
    awakeMs: () => awakeMs(realRunner),
    jobs: new LaunchdBackend(realRunner, jobsDir(dir), currentUid()),
    self: { argv: [process.execPath, fileURLToPath(import.meta.url)], env: ownEnv(process.env) },
    stateDir: dir,
    now: () => new Date(),
    claudeJsonPath: join(homedir(), '.claude.json'),
    platform: process.platform,
    unloadWait: { intervalMs: 250, timeoutMs: 10_000 },
  };
}

function failureOf(error: unknown): Result {
  if (error instanceof DuetReachError) return failed(error.message);
  return failed(`Unexpected error: ${messageOf(error)}`);
}

async function execute(argv: string[], buildCtx: () => Promise<Ctx>, io: Io): Promise<Result> {
  const args = parseCli(argv);
  if (args.help) return { ok: true, data: { usage: USAGE }, text: USAGE };
  if (args.version) {
    const version = packageVersion();
    return { ok: true, data: { version }, text: version };
  }
  return commandFor(args, io)(buildCtx);
}

export async function main(
  argv: string[],
  buildCtx: () => Promise<Ctx> = realCtx,
  print: (line: string) => void = (line) => console.log(line),
  io: Io = { env: process.env, isTTY: process.stdin.isTTY === true },
): Promise<number> {
  const result = await execute(argv, buildCtx, io).catch(failureOf);
  // A parse failure still honours --json, so agents always get JSON when they ask for it.
  const text = argv.includes('--json') ? JSON.stringify(result.data) : result.text;
  // Nothing to say, as in a quiet run that found nothing: no empty line in the log.
  if (text !== '') print(text);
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
