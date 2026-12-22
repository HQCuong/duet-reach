import { readLog } from '../logfile.js';
import { classify, parseLog } from '../logparse.js';
import type { ServerState } from '../logparse.js';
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
}

export async function statusRow(ctx: Ctx, label: string, id: string): Promise<StatusRow> {
  const status = await ctx.backend.status(label);
  const log = logPath(ctx.stateDir, label);
  const info = parseLog(await readLog(log), ctx.now());
  const state = classify(status.loaded, info);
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
  };
}

export function formatStatusRow(row: StatusRow): string {
  const pid = row.pid === undefined ? '' : `  pid ${row.pid}`;
  const session = row.sessionUrl ?? (row.state === 'on' ? '(idle)' : '');
  return `${row.id}  ${row.state}${pid}${session && `  ${session}`}`;
}
