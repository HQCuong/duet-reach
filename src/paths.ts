import { homedir } from 'node:os';
import { join } from 'node:path';

export function expandHome(p: string, home: string = homedir()): string {
  const expanded = p === '~' || p.startsWith('~/') ? home + p.slice(1) : p;
  return expanded.length > 1 ? expanded.replace(/\/+$/, '') : expanded;
}

function homeOf(env: NodeJS.ProcessEnv): string {
  return env.HOME ?? homedir();
}

export function configPath(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.XDG_CONFIG_HOME ?? join(homeOf(env), '.config');
  return join(base, 'duet-reach', 'config.json');
}

export function stateDir(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.XDG_STATE_HOME ?? join(homeOf(env), '.local', 'state');
  return join(base, 'duet-reach');
}
