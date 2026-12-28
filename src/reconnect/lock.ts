import { mkdir, rmdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { whileInterruptible } from '../commands/interrupt.js';
import { ensurePrivateDir } from '../private-fs.js';
import { reconnectDir } from '../state-layout.js';

// Longer than any run takes. A lock this old was left by a run that was killed.
const STALE_MS = 15 * 60 * 1000;

async function take(path: string): Promise<number | undefined> {
  try {
    await mkdir(path);
    return (await stat(path)).ino;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    return undefined;
  }
}

// One run at a time, or two would restart the same server. undefined when another one is busy.
export async function withReconnectLock<T>(
  stateDir: string,
  work: () => Promise<T>,
): Promise<T | undefined> {
  await ensurePrivateDir(reconnectDir(stateDir));
  const path = join(reconnectDir(stateDir), 'lock');
  let mine = await take(path);
  if (mine === undefined) {
    const info = await stat(path).catch(() => undefined);
    if (info && Date.now() - info.mtimeMs < STALE_MS) return undefined;
    await rmdir(path).catch(() => undefined);
    mine = await take(path);
    if (mine === undefined) return undefined;
  }
  const release = async () => {
    const now = await stat(path).catch(() => undefined);
    if (now?.ino === mine) await rmdir(path).catch(() => undefined);
  };
  try {
    return await whileInterruptible(work, release);
  } finally {
    await release();
  }
}
