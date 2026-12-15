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
const READY = /^\[[^\]]+\] Ready\b/;
const SHUTTING_DOWN = /^\[[^\]]+\] Shutting down/;
const SESSION_ENDED = /^\[[^\]]+\] Session (disconnected|completed)/;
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

interface RunState {
  connected: boolean;
  sessionUrl?: string;
}

// An idle server (session ended, still serving) stays connected, just with no session.
function runState(lines: string[]): RunState {
  const state: RunState = { connected: false };
  for (const line of lines) {
    const url = CONNECTED.exec(line)?.[1];
    if (url) Object.assign(state, { connected: true, sessionUrl: url });
    else if (READY.test(line)) state.connected = true;
    else if (SHUTTING_DOWN.test(line))
      Object.assign(state, { connected: false, sessionUrl: undefined });
    else if (SESSION_ENDED.test(line)) state.sessionUrl = undefined;
  }
  return state;
}

export function parseLog(text: string, now: Date): LogInfo {
  const lines = text.split('\n');
  const servings: { index: number; line: ServingLine }[] = [];
  lines.forEach((raw, index) => {
    const line = parseServing(raw);
    if (line) servings.push({ index, line });
  });

  const last = servings.at(-1);
  const { connected, sessionUrl } = runState(lines.slice((last?.index ?? -1) + 1));
  const windowStart = now.getTime() - WINDOW_MS;

  return {
    lastServingAt: last?.line.at,
    connected,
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
