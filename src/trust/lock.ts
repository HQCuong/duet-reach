import { mkdir, rmdir, stat } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { TrustNotSavedError } from '../errors.js';

const RETRY_MS = 100;

const isTaken = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code === 'EEXIST';

async function acquire(path: string, waitMs: number): Promise<number> {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      await mkdir(path);
      return (await stat(path)).ino;
    } catch (error) {
      if (!isTaken(error)) throw error;
      if (Date.now() >= deadline) throw new TrustNotSavedError('Claude Code is using the file');
    }
    await sleep(RETRY_MS);
  }
}

// The same "<file>.lock" folder Claude Code takes before it saves. A lock left by someone else is
// waited for, never removed.
export async function withLock<T>(file: string, waitMs: number, work: () => Promise<T>) {
  const path = `${file}.lock`;
  const mine = await acquire(path, waitMs);
  try {
    return await work();
  } finally {
    const now = await stat(path).catch(() => undefined);
    if (now?.ino === mine) await rmdir(path).catch(() => undefined);
  }
}
