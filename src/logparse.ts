export interface LogInfo {
  lastServingAt?: Date;
  connected: boolean;
  environmentId?: string;
  sessionUrl?: string;
  servingCountLast5Min: number;
}

export type ServerState = 'on' | 'starting' | 'crash-looping' | 'off';

const WINDOW_MS = 5 * 60 * 1000;
const CRASH_LOOP_SERVINGS = 3;

const SERVING = /^\[([^\]]+)\] Serving /;
const ENVIRONMENT_ID = /Environment ID: (env_\S+)/;
const DISCONNECTED = /^\[[^\]]+\] (Shutting down|Session disconnected)/;
const CONNECTED = /^\[[^\]]+\] Connected · (https:\/\/claude\.ai\/code\/session_[^\s?]+)/;

interface ServingLine {
  at?: Date;
  environmentId?: string;
}

// Any Serving line is a run boundary, even if its details fail to parse, so a
// format change can never leave a previous run's Connected line in force.
function parseServing(line: string): ServingLine | undefined {
  const match = SERVING.exec(line);
  if (!match) return undefined;
  const at = new Date(match[1] ?? '');
  return {
    at: Number.isNaN(at.getTime()) ? undefined : at,
    environmentId: ENVIRONMENT_ID.exec(line)?.[1],
  };
}

function lastSessionUrl(lines: string[]): string | undefined {
  let url: string | undefined;
  for (const line of lines) {
    if (DISCONNECTED.test(line)) url = undefined;
    else url = parseConnectedUrl(line) ?? url;
  }
  return url;
}

function parseConnectedUrl(line: string): string | undefined {
  return CONNECTED.exec(line)?.[1];
}

export function parseLog(text: string, now: Date): LogInfo {
  const lines = text.split('\n');
  const servings: { index: number; line: ServingLine }[] = [];
  lines.forEach((raw, index) => {
    const line = parseServing(raw);
    if (line) servings.push({ index, line });
  });

  const last = servings.at(-1);
  const sessionUrl = lastSessionUrl(lines.slice((last?.index ?? -1) + 1));
  const windowStart = now.getTime() - WINDOW_MS;

  return {
    lastServingAt: last?.line.at,
    connected: sessionUrl !== undefined,
    environmentId: last?.line.environmentId,
    sessionUrl,
    servingCountLast5Min: servings.filter(
      ({ line }) =>
        line.at !== undefined &&
        line.at.getTime() > windowStart &&
        line.at.getTime() <= now.getTime(),
    ).length,
  };
}

export function classify(loaded: boolean, info: LogInfo): ServerState {
  if (!loaded) return 'off';
  if (info.connected) return 'on';
  return info.servingCountLast5Min >= CRASH_LOOP_SERVINGS ? 'crash-looping' : 'starting';
}
