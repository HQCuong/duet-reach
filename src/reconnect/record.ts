import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { LogInfo, LostSession } from '../logparse.js';
import { ensurePrivateDir, writePrivateFile } from '../private-fs.js';
import { readSmallFile } from '../small-file.js';
import { reconnectDir } from '../state-layout.js';

const MAX_BYTES = 64 * 1024;

export interface ReconnectRecord {
  attempts: Date[];
  // The session the last try was for. The log of the new server no longer mentions it.
  lost?: LostSession;
}

const fileOf = (stateDir: string, label: string) => join(reconnectDir(stateDir), `${label}.json`);

function toDate(value: unknown): Date | undefined {
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export async function readRecord(stateDir: string, label: string): Promise<ReconnectRecord> {
  try {
    const text = (await readSmallFile(fileOf(stateDir, label), MAX_BYTES)) ?? '{}';
    const data = JSON.parse(text) as { attempts?: unknown; lost?: { id?: unknown; at?: unknown } };
    const times = Array.isArray(data.attempts) ? data.attempts.map(toDate) : [];
    const attempts = times.filter((time) => time !== undefined);
    const at = toDate(data.lost?.at);
    const id = data.lost?.id;
    return typeof id === 'string' && at ? { attempts, lost: { id, at } } : { attempts };
  } catch {
    return { attempts: [] };
  }
}

export async function writeRecord(
  stateDir: string,
  label: string,
  record: ReconnectRecord,
): Promise<void> {
  await ensurePrivateDir(reconnectDir(stateDir));
  await writePrivateFile(fileOf(stateDir, label), JSON.stringify(record));
}

export async function clearRecord(stateDir: string, label: string): Promise<void> {
  await rm(fileOf(stateDir, label), { force: true });
}

// A restart after which no session ever connected has not brought the lost one back.
export function stillLost(info: LogInfo, record: ReconnectRecord): LogInfo {
  if (info.lost || info.hadSession || !record.lost) return info;
  return { ...info, lost: record.lost };
}
