import { parseArgs } from 'node:util';
import { UsageError } from './errors.js';

export interface CliArgs {
  command?: string;
  positionals: string[];
  // Command-specific options that were given; `--json` and `--help` apply to every command.
  flags: string[];
  json: boolean;
  help: boolean;
  all: boolean;
  yes: boolean;
  roots: string[];
  depth?: number;
}

const OPTIONS = {
  json: { type: 'boolean' },
  all: { type: 'boolean' },
  root: { type: 'string', multiple: true },
  depth: { type: 'string' },
  yes: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const;

const GLOBAL_FLAGS = new Set(['json', 'help']);

function parseDepth(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value) || Number(value) < 1) {
    throw new UsageError(`--depth must be a positive whole number, got "${value}".`);
  }
  return Number(value);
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
    all: values.all ?? false,
    yes: values.yes ?? false,
    roots: values.root ?? [],
    depth: parseDepth(values.depth),
  };
}
