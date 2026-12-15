import { open, readFile, rename } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseLog } from './logparse.js';
import type { LogInfo } from './logparse.js';

const DEFAULT_POLL_MS = 250;

function isNotFound(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

async function readFrom(path: string, offset: number): Promise<string> {
  let handle;
  try {
    handle = await open(path, 'r');
  } catch (error) {
    if (isNotFound(error)) return '';
    throw error;
  }
  try {
    const { size } = await handle.stat();
    // A file shorter than the offset was truncated or replaced: start over.
    const start = size < offset ? 0 : offset;
    const buffer = Buffer.alloc(size - start);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
    const text = buffer.subarray(0, bytesRead).toString('utf8');
    // Ignore a half-written trailing line.
    return text.slice(0, text.lastIndexOf('\n') + 1);
  } finally {
    await handle.close();
  }
}

export async function waitForConnected(
  logPath: string,
  fromOffset: number,
  timeoutMs: number,
  pollMs = DEFAULT_POLL_MS,
): Promise<LogInfo | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const info = parseLog(await readFrom(logPath, fromOffset), new Date());
    if (info.connected) return info;
    if (Date.now() >= deadline) return null;
    await sleep(pollMs);
  }
}

export function readLog(logPath: string): Promise<string> {
  return readFrom(logPath, 0);
}

export async function rotateLog(logPath: string): Promise<void> {
  try {
    await rename(logPath, `${logPath}.1`);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
}

export async function tailLines(logPath: string, n: number): Promise<string[]> {
  let text: string;
  try {
    text = await readFile(logPath, 'utf8');
  } catch (error) {
    if (isNotFound(error)) return [];
    throw error;
  }
  return text.split('\n').filter(Boolean).slice(-n);
}
