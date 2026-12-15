#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LaunchdBackend } from './backend/launchd.js';
import { parseCli } from './cli-args.js';
import type { CliArgs } from './cli-args.js';
import { runDoctor } from './commands/doctor.js';
import { runList } from './commands/list.js';
import { runOff } from './commands/off.js';
import { runOn } from './commands/on.js';
import { runStatus } from './commands/status.js';
import type { Ctx, Result } from './commands/context.js';
import { loadConfig } from './config.js';
import { DuetReachError, UsageError } from './errors.js';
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

function requireId(args: CliArgs): string {
  if (!args.id) throw new UsageError(`${args.command} needs a repo id.`);
  return args.id;
}

function commandFor(args: CliArgs): Command {
  switch (args.command) {
    case 'list':
      return (ctx) => runList(ctx, {});
    case 'on': {
      const id = requireId(args);
      return (ctx) => runOn(ctx, { id });
    }
    case 'off': {
      const target = args.all ? { all: true } : { id: requireId(args) };
      return (ctx) => runOff(ctx, target);
    }
    case 'status':
      return (ctx) => runStatus(ctx, { id: args.id });
    case 'doctor':
      return (ctx) => runDoctor(ctx, {});
    default:
      throw new UsageError(args.command ? `Unknown command: ${args.command}\n\n${USAGE}` : USAGE);
  }
}

async function realCtx(): Promise<Ctx> {
  const dir = stateDir();
  return {
    cfg: await loadConfig(),
    backend: new LaunchdBackend(realRunner, plistDir(dir), process.getuid?.() ?? 0),
    stateDir: dir,
    now: () => new Date(),
    claudeJsonPath: join(homedir(), '.claude.json'),
  };
}

function failure(error: DuetReachError): Result {
  return { ok: false, data: { error: error.message }, text: error.message };
}

async function execute(
  argv: string[],
  buildCtx: () => Promise<Ctx>,
): Promise<Result & { json: boolean }> {
  let json = argv.includes('--json');
  try {
    const args = parseCli(argv);
    json = args.json;
    if (args.help) return { ok: true, data: { usage: USAGE }, text: USAGE, json };
    const command = commandFor(args);
    return { ...(await command(await buildCtx())), json };
  } catch (error) {
    if (error instanceof DuetReachError) return { ...failure(error), json };
    throw error;
  }
}

export async function main(
  argv: string[],
  buildCtx: () => Promise<Ctx> = realCtx,
  print: (line: string) => void = (line) => console.log(line),
): Promise<number> {
  const result = await execute(argv, buildCtx);
  print(result.json ? JSON.stringify(result.data) : result.text);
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
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
}
