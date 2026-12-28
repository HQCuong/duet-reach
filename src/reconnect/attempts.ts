import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ensurePrivateDir, writePrivateFile } from '../private-fs.js';
import { readSmallFile } from '../small-file.js';
import { reconnectDir } from '../state-layout.js';

const MAX_BYTES = 64 * 1024;
const fileOf = (stateDir: string, label: string) => join(reconnectDir(stateDir), `${label}.json`);

export async function readAttempts(stateDir: string, label: string): Promise<Date[]> {
  try {
    const text = (await readSmallFile(fileOf(stateDir, label), MAX_BYTES)) ?? '[]';
    const data: unknown = JSON.parse(text);
    if (!Array.isArray(data)) return [];
    const times = data.map((time) => new Date(String(time)));
    return times.filter((time) => !Number.isNaN(time.getTime()));
  } catch {
    return [];
  }
}

export async function writeAttempts(stateDir: string, label: string, times: Date[]): Promise<void> {
  await ensurePrivateDir(reconnectDir(stateDir));
  await writePrivateFile(fileOf(stateDir, label), JSON.stringify(times));
}

export async function clearAttempts(stateDir: string, label: string): Promise<void> {
  await rm(fileOf(stateDir, label), { force: true });
}
