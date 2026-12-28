import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { jobsDir, logsDir, plistDir, reconnectDir, servicesDir } from './state-layout.js';

// Owner-only: these files hold repo paths, session URLs and environment ids.
// chmod after create, because mode only applies to paths that did not exist yet.
export async function ensurePrivateDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true, mode: 0o700 });
  await chmod(path, 0o700);
}

export async function writePrivateFile(path: string, content: string): Promise<void> {
  await writeFile(path, content, { mode: 0o600 });
  await chmod(path, 0o600);
}

// Best effort: a missing or foreign-owned path must never block a command such as `off`.
async function tryChmod(path: string, mode: number): Promise<void> {
  await chmod(path, mode).catch(() => undefined);
}

// Tightens what older versions created with default modes, on every command.
export async function tightenExisting(stateDir: string, configFile: string): Promise<void> {
  const dirs = [
    stateDir,
    ...[plistDir, logsDir, servicesDir, jobsDir, reconnectDir].map((d) => d(stateDir)),
  ];
  await Promise.all([
    ...[...dirs, dirname(configFile)].map((dir) => tryChmod(dir, 0o700)),
    tryChmod(configFile, 0o600),
  ]);
}
