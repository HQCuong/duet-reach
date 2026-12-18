import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isEnoent } from './errno.js';
import { logsDir, plistDir, servicesDir } from './state-layout.js';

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

async function chmodIfPresent(path: string, mode: number): Promise<void> {
  try {
    await chmod(path, mode);
  } catch (error) {
    if (!isEnoent(error)) throw error;
  }
}

// Tightens what older versions created with default modes, on every command.
export async function tightenExisting(stateDir: string, configFile: string): Promise<void> {
  const dirs = [stateDir, plistDir(stateDir), logsDir(stateDir), servicesDir(stateDir)];
  await Promise.all([
    ...[...dirs, dirname(configFile)].map((dir) => chmodIfPresent(dir, 0o700)),
    chmodIfPresent(configFile, 0o600),
  ]);
}
