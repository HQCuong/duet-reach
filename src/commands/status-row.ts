import { readLog } from '../logfile.js';
import { classify, parseLog } from '../logparse.js';
import type { ServerState } from '../logparse.js';
import { readRecord, stillLost } from '../reconnect/record.js';
import { MAX_TRIES, countingAttempts } from '../reconnect/decide.js';
import { logPath } from '../state-layout.js';
import type { Ctx } from './context.js';

export interface StatusRow {
  id: string;
  state: ServerState;
  pid?: number;
  since?: string;
  runs?: number;
  lastExit?: number | string;
  logPath: string;
  environmentId?: string;
  sessionUrl?: string;
  idleSince?: string;
  // Its process died and it did not come back.
  lostSince?: string;
  reconnectGaveUp?: true;
}

export async function statusRow(ctx: Ctx, label: string, id: string): Promise<StatusRow> {
  const status = await ctx.backend.status(label);
  const log = logPath(ctx.stateDir, label);
  const record = await readRecord(ctx.stateDir, label);
  const info = stillLost(parseLog(await readLog(log), ctx.now()), record);
  const state = classify(status.loaded, info);
  const lost = state === 'on' && !info.sessionUrl ? info.lost : undefined;
  const gaveUp = lost && countingAttempts(record.attempts, lost.at, ctx.now()).length >= MAX_TRIES;
  return {
    id,
    state,
    pid: status.pid,
    since: info.lastServingAt?.toISOString(),
    runs: status.runs,
    lastExit: status.lastExit,
    logPath: log,
    environmentId: info.environmentId,
    sessionUrl: info.sessionUrl,
    idleSince: state === 'on' ? info.idleSince?.toISOString() : undefined,
    lostSince: lost?.at.toISOString(),
    reconnectGaveUp: gaveUp ? true : undefined,
  };
}

function idleText({ lostSince, reconnectGaveUp }: StatusRow): string {
  if (!lostSince) return '(idle)';
  return reconnectGaveUp
    ? `(session lost; ${MAX_TRIES} restarts did not bring it back)`
    : '(session lost)';
}

export function formatStatusRow(row: StatusRow): string {
  const pid = row.pid === undefined ? '' : `  pid ${row.pid}`;
  const session = row.sessionUrl ?? (row.state === 'on' ? idleText(row) : '');
  return `${row.id}  ${row.state}${pid}${session && `  ${session}`}`;
}
