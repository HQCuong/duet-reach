import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { ConfigMissingError } from './errors.js';
import { configPath, expandHome } from './paths.js';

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

export async function loadConfig(path: string = configPath()): Promise<Config> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new ConfigMissingError(path);
    throw err;
  }
  const cfg = defaultConfig(JSON.parse(raw) as Partial<Config>);
  return { ...cfg, roots: cfg.roots.map((root) => expandHome(root)) };
}

export async function saveConfig(cfg: Config, path: string = configPath()): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(cfg, null, 2)}\n`);
}
