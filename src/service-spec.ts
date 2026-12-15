import { labelFor } from './backend/label.js';
import type { ServiceSpec } from './backend/types.js';
import type { Config } from './config.js';
import type { Repo } from './repo-id.js';
import { logPath } from './state-layout.js';

export function serverArgv(cfg: Config, id: string): string[] {
  return [
    cfg.claudePath,
    'remote-control',
    '--name',
    id,
    '--spawn',
    'same-dir',
    '--capacity',
    String(cfg.capacity),
  ];
}

export function buildSpec(cfg: Config, repo: Repo, stateDir: string): ServiceSpec {
  const label = labelFor(repo.id, repo.path);
  return {
    label,
    cwd: repo.path,
    argv: serverArgv(cfg, repo.id),
    env: { ...cfg.env },
    logPath: logPath(stateDir, label),
  };
}
