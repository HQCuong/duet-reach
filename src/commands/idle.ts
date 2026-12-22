import type { StatusRow } from './status-row.js';

// A dropped session usually reconnects within seconds, so a short idle spell proves nothing.
export const MIN_IDLE_MINUTES = 5;

type IdleRow = StatusRow & { idleSince: string };

export function isIdle(row: StatusRow, now: Date): row is IdleRow {
  if (row.idleSince === undefined) return false;
  return now.getTime() - Date.parse(row.idleSince) >= MIN_IDLE_MINUTES * 60 * 1000;
}

// ISO times sort as text, so the repo idle the longest comes first.
export function idleIds(rows: StatusRow[], now: Date): string[] {
  return rows
    .filter((row): row is IdleRow => isIdle(row, now))
    .sort((a, b) => a.idleSince.localeCompare(b.idleSince))
    .map((row) => row.id);
}
