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

const SERVING = /^\[([^\]]+)\] Serving .*Environment ID: (env_\S+)/;
const CONNECTED = /^\[[^\]]+\] Connected · (https:\/\/claude\.ai\/code\/session_[^\s?]+)/;

interface ServingLine {
  at: Date;
  environmentId: string;
}

function parseServing(line: string): ServingLine | undefined {
  const match = SERVING.exec(line);
  if (!match) return undefined;
  const at = new Date(match[1] ?? '');
  if (Number.isNaN(at.getTime())) return undefined;
  return { at, environmentId: match[2] ?? '' };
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
  const sessionUrl = lines
    .slice((last?.index ?? -1) + 1)
    .map(parseConnectedUrl)
    .filter((url) => url !== undefined)
    .at(-1);
  const windowStart = now.getTime() - WINDOW_MS;

  return {
    lastServingAt: last?.line.at,
    connected: sessionUrl !== undefined,
    environmentId: last?.line.environmentId,
    sessionUrl,
    servingCountLast5Min: servings.filter(
      ({ line }) => line.at.getTime() > windowStart && line.at <= now,
    ).length,
  };
}

export function classify(loaded: boolean, info: LogInfo): ServerState {
  if (!loaded) return 'off';
  if (info.connected) return 'on';
  return info.servingCountLast5Min >= CRASH_LOOP_SERVINGS ? 'crash-looping' : 'starting';
}
