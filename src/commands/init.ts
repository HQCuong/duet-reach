import { access } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { askLine } from '../ask.js';
import { defaultConfig, saveConfig } from '../config.js';
import {
  ClaudeNotFoundError,
  ConfigExistsError,
  HomeMissingError,
  NoRootsError,
} from '../errors.js';
import { configPath, expandHome, stateDir } from '../paths.js';
import { validateRoots } from '../roots.js';
import { which } from '../which.js';
import { rulePlaces } from '../ask-rule/store.js';
import { failed, messageOf } from './context.js';
import type { Result } from './context.js';
import { protect } from './protect.js';

export interface InitOptions {
  roots?: string[];
  depth?: number;
  yes?: boolean;
  env: NodeJS.ProcessEnv;
  isTTY: boolean;
  ask?: (question: string) => Promise<string>;
}

const SYSTEM_DIRS = [
  '/opt/homebrew/bin',
  '/usr/local/bin',
  '/usr/bin',
  '/bin',
  '/usr/sbin',
  '/sbin',
];

const NEXT_STEPS = [
  'Run "claude remote-control" once by hand to accept its consent prompt.',
  'Run "duet-reach trust <id>" for each repo you want to use, and confirm the ones you trust.',
];

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

function serverPath(claudePath: string, nodePath: string | undefined): string {
  const dirs = [dirname(claudePath), ...(nodePath ? [dirname(nodePath)] : []), ...SYSTEM_DIRS];
  return [...new Set(dirs)].join(':');
}

async function chooseRoots(opts: InitOptions): Promise<string[]> {
  if (opts.roots?.length) return opts.roots;
  if (!opts.isTTY) throw new NoRootsError();
  const ask = opts.ask ?? askLine;
  const answer = await ask('Folders that hold your repos (comma-separated): ');
  const roots = answer
    .split(',')
    .map((root) => root.trim())
    .filter(Boolean);
  if (roots.length === 0) throw new NoRootsError();
  return roots;
}

// The config is already saved, so a settings file that cannot be changed is only reported.
async function addAskRule(home: string, state: string): Promise<Result> {
  return protect(rulePlaces(home, state)).catch((error: unknown) => failed(messageOf(error)));
}

export async function runInit(opts: InitOptions): Promise<Result> {
  const home = opts.env.HOME;
  if (!home) throw new HomeMissingError();
  const path = configPath(opts.env);
  if (!opts.yes && (await exists(path))) throw new ConfigExistsError(path);
  const claudePath = await which('claude', opts.env.PATH);
  if (!claudePath) throw new ClaudeNotFoundError();
  const roots = (await chooseRoots(opts)).map((root) => resolve(expandHome(root)));
  validateRoots(roots);
  const nodePath = await which('node', opts.env.PATH);
  const cfg = defaultConfig({
    roots,
    claudePath,
    env: { PATH: serverPath(claudePath, nodePath), HOME: home },
    ...(opts.depth === undefined ? {} : { depth: opts.depth }),
  });
  await saveConfig(cfg, path);
  const asks = await addAskRule(home, stateDir(opts.env));
  const text = [
    `Wrote ${path}`,
    `claude: ${claudePath}`,
    `roots: ${roots.join(', ')}`,
    asks.text,
    '',
    'One-time steps:',
    ...NEXT_STEPS.map((step, i) => `${i + 1}. ${step}`),
  ].join('\n');
  return {
    ok: true,
    data: { configPath: path, config: cfg, nextSteps: NEXT_STEPS, askRule: asks.data },
    text,
  };
}
