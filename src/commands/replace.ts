import type { Check } from '../preflight.js';
import type { Ctx, Result } from './context.js';
import type { Target } from './find-target.js';
import { MIN_IDLE_MINUTES, isIdle } from './idle.js';
import { statusRow } from './status-row.js';

// Read again at the moment of the swap: a session may have opened since the swap was suggested.
export async function checkReplace(ctx: Ctx, { id, label }: Target): Promise<Check> {
  if (id === ctx.cfg.entry) {
    return { name: 'replace', ok: false, message: `${id} is the entry-point session; kept on.` };
  }
  if (isIdle(await statusRow(ctx, label, id), ctx.now())) {
    return { name: 'replace', ok: true, message: `${id} is idle.` };
  }
  return {
    name: 'replace',
    ok: false,
    message: `${id} has an open session or had one in the last ${MIN_IDLE_MINUTES} minutes, so nothing was changed.`,
  };
}

export function withReplaced(result: Result, id: string): Result {
  return {
    ...result,
    data: { ...(result.data as object), replaced: id },
    text: `${id} is off.\n${result.text}`,
  };
}
