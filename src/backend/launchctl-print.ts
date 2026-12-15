import type { ServiceStatus } from './types.js';

// Exactly one leading tab: nested blocks (coalitions etc.) repeat keys like `state`.
const TOP_LEVEL_FIELD = /^\t([^\t=][^=]*?) = (.*)$/;

function topLevelFields(text: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (const line of text.split('\n')) {
    const match = TOP_LEVEL_FIELD.exec(line);
    if (match?.[1] && match[2] !== undefined) fields.set(match[1], match[2]);
  }
  return fields;
}

function toInt(value: string | undefined): number | undefined {
  return value !== undefined && /^-?\d+$/.test(value) ? Number(value) : undefined;
}

export function parseLaunchctlPrint(text: string): ServiceStatus {
  const fields = topLevelFields(text);
  const status: ServiceStatus = { loaded: true };
  const pid = toInt(fields.get('pid'));
  const runs = toInt(fields.get('runs'));
  const lastExit = fields.get('last exit code');
  if (pid !== undefined) status.pid = pid;
  if (runs !== undefined) status.runs = runs;
  if (lastExit !== undefined) status.lastExit = toInt(lastExit) ?? lastExit;
  return status;
}
