import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import { isEnoent } from './errno.js';
import { ConfigInvalidError, ConfigMissingError } from './errors.js';
import { configPath, expandHome } from './paths.js';
import { ensurePrivateDir, writePrivateFile } from './private-fs.js';
import { validateRoots } from './roots.js';

export interface Config {
  version: 1;
  roots: string[];
  depth: number;
  claudePath: string;
  env: { PATH: string; HOME: string };
  cap: number;
  capacity: number;
  waitSeconds: number;
}

export function defaultConfig(partial: Partial<Config>): Config {
  return {
    version: 1,
    roots: [],
    depth: 3,
    claudePath: 'claude',
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
    cap: 5,
    capacity: 2,
    waitSeconds: 45,
    ...partial,
  };
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function parseConfig(raw: string): Partial<Config> {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ConfigInvalidError('the file is not valid JSON.');
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new ConfigInvalidError('expected a JSON object.');
  }
  const { roots } = data as { roots?: unknown };
  if (roots !== undefined && !isStringArray(roots)) {
    throw new ConfigInvalidError('roots must be a list of folder paths.');
  }
  return data as Partial<Config>;
}

// The server runs inside each repo, so a relative program or PATH entry would resolve there.
function assertAbsolutePaths(cfg: Config): void {
  if (typeof cfg.claudePath !== 'string' || !isAbsolute(cfg.claudePath)) {
    throw new ConfigInvalidError('claudePath must be an absolute path.');
  }
  const entries = typeof cfg.env?.PATH === 'string' ? cfg.env.PATH.split(':') : [];
  if (entries.some((dir) => !isAbsolute(dir))) {
    throw new ConfigInvalidError('every env.PATH entry must be an absolute path.');
  }
}

export async function loadConfig(path: string = configPath()): Promise<Config> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (err) {
    if (isEnoent(err)) throw new ConfigMissingError(path);
    throw err;
  }
  const cfg = defaultConfig(parseConfig(raw));
  const roots = cfg.roots.map((root) => expandHome(root));
  validateRoots(roots);
  assertAbsolutePaths(cfg);
  return { ...cfg, roots };
}

export async function saveConfig(cfg: Config, path: string = configPath()): Promise<void> {
  await ensurePrivateDir(dirname(path));
  await writePrivateFile(path, `${JSON.stringify(cfg, null, 2)}\n`);
}
