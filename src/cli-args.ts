import { parseArgs } from 'node:util';
import { UsageError } from './errors.js';

export interface CliArgs {
  command?: string;
  id?: string;
  json: boolean;
  all: boolean;
  help: boolean;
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

function parseDepth(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) throw new UsageError(`--depth must be a whole number, got "${value}".`);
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
  if (positionals.length > 2) throw new UsageError(`Unexpected argument: ${positionals[2]}`);
  return {
    command: positionals[0],
    id: positionals[1],
    json: values.json ?? false,
    all: values.all ?? false,
    help: values.help ?? false,
    yes: values.yes ?? false,
    roots: values.root ?? [],
    depth: parseDepth(values.depth),
  };
}
