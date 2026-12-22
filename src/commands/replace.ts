import type { Check } from '../preflight.js';
import type { Ctx, Result } from './context.js';
import { isEntry } from './entry.js';
import type { Target } from './find-target.js';
import { MIN_IDLE_MINUTES, isIdle } from './idle.js';
import { statusRow } from './status-row.js';

// Read again at the moment of the swap: a session may have opened since the swap was suggested.
export async function checkReplace(ctx: Ctx, { id, label }: Target): Promise<Check> {
  if (isEntry(ctx, id)) {
    return { name: 'replace', ok: false, message: `${id} is the entry-point session; kept on.` };
  }
  const row = await statusRow(ctx, label, id);
  if (isIdle(row, ctx.now())) {
    return { name: 'replace', ok: true, message: `${id} is idle.` };
  }
  const reason =
    row.state === 'on'
      ? `has an open session or had one in the last ${MIN_IDLE_MINUTES} minutes`
      : `is ${row.state}`;
  return { name: 'replace', ok: false, message: `${id} ${reason}, so nothing was changed.` };
}

export function withReplaced(result: Result, id: string): Result {
  return {
    ...result,
    data: { ...(result.data as object), replaced: id },
    text: `${id} is off.\n${result.text}`,
  };
}
