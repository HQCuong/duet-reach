import { parseArgs } from 'node:util';
import { UsageError, redactCredentials } from './errors.js';

export interface CliArgs {
  command?: string;
  positionals: string[];
  // Command-specific options that were given; `--json` and `--help` apply to every command.
  flags: string[];
  json: boolean;
  help: boolean;
  version: boolean;
  all: boolean;
  on: boolean;
  trust?: 'trusted' | 'untrusted';
  yes: boolean;
  remove: boolean;
  quiet: boolean;
  disable: boolean;
  enable: boolean;
  roots: string[];
  depth?: number;
  entry?: string;
  replace?: string;
}

const OPTIONS = {
  json: { type: 'boolean' },
  all: { type: 'boolean' },
  on: { type: 'boolean' },
  trusted: { type: 'boolean' },
  untrusted: { type: 'boolean' },
  root: { type: 'string', multiple: true },
  depth: { type: 'string' },
  entry: { type: 'string' },
  replace: { type: 'string' },
  yes: { type: 'boolean' },
  remove: { type: 'boolean' },
  quiet: { type: 'boolean' },
  disable: { type: 'boolean' },
  enable: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const;

const GLOBAL_FLAGS = new Set(['json', 'help', 'version']);

function parseDepth(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value) || Number(value) < 1) {
    throw new UsageError(
      `--depth must be a positive whole number, got "${redactCredentials(value)}".`,
    );
  }
  return Number(value);
}

function parseTrust(trusted = false, untrusted = false): CliArgs['trust'] {
  if (trusted && untrusted) throw new UsageError('Use --trusted or --untrusted, not both.');
  if (trusted) return 'trusted';
  return untrusted ? 'untrusted' : undefined;
}

export function parseCli(argv: string[]): CliArgs {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
  const { values, positionals } = parsed;
  return {
    command: positionals[0],
    positionals: positionals.slice(1),
    flags: Object.keys(values).filter((name) => !GLOBAL_FLAGS.has(name)),
    json: values.json ?? false,
    help: values.help ?? false,
    version: values.version ?? false,
    all: values.all ?? false,
    on: values.on ?? false,
    trust: parseTrust(values.trusted, values.untrusted),
    yes: values.yes ?? false,
    remove: values.remove ?? false,
    quiet: values.quiet ?? false,
    disable: values.disable ?? false,
    enable: values.enable ?? false,
    roots: values.root ?? [],
    depth: parseDepth(values.depth),
    entry: values.entry,
    replace: values.replace,
  };
}
