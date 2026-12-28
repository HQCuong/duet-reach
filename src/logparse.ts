// A session whose process died, with none connected since.
export interface LostSession {
  id: string;
  at: Date;
}

export interface LogInfo {
  lastServingAt?: Date;
  connected: boolean;
  environmentId?: string;
  sessionUrl?: string;
  idleSince?: Date;
  lost?: LostSession;
  // Any session connected since the server last started.
  hadSession: boolean;
  // The server itself lost its connection and is still retrying.
  offline: boolean;
  servingCountLast5Min: number;
}

export type ServerState = 'on' | 'starting' | 'crash-looping' | 'off';

const WINDOW_MS = 5 * 60 * 1000;
const CRASH_LOOP_SERVINGS = 3;

const SERVING = /^\[([^\]]+)\] Serving /;
const ENVIRONMENT_ID = /Environment ID: (env_\S+)/;
const READY = /^\[[^\]]+\] Ready\b/;
const SHUTTING_DOWN = /^\[[^\]]+\] Shutting down/;
const SESSION_ENDED = /^\[([^\]]+)\] Session (?:disconnected|completed)\b.*\b(?:session|cse)_(\w+)/;
const SESSION_FAILED = /^\[([^\]]+)\] Session failed (?:session|cse)_(\w+)/;
const RECONNECTING = /^\[[^\]]+\] Reconnecting\b/;
const RECONNECTED = /^\[[^\]]+\] Reconnected\b/;
const CONNECTED = /^\[[^\]]+\] Connected · (https:\/\/claude\.ai\/code\/session_([^\s?]+))/;

interface ServingLine {
  at?: Date;
  environmentId?: string;
}

function parseTime(text = ''): Date | undefined {
  const at = new Date(text);
  return Number.isNaN(at.getTime()) ? undefined : at;
}

// Any Serving line is a run boundary, even if its details fail to parse, so a
// format change can never leave a previous run's Connected line in force.
function parseServing(line: string): ServingLine | undefined {
  const match = SERVING.exec(line);
  if (!match) return undefined;
  return {
    at: parseTime(match[1]),
    environmentId: ENVIRONMENT_ID.exec(line)?.[1],
  };
}

interface RunState {
  connected: boolean;
  sessionUrl?: string;
  lastEndedAt?: Date;
  lost?: LostSession;
  hadSession: boolean;
  offline: boolean;
}

// An idle server (every session ended, still serving) stays connected, just with no session.
function runState(lines: string[]): RunState {
  const open = new Map<string, string>();
  let connected = false;
  let lastEndedAt: Date | undefined;
  let lost: LostSession | undefined;
  let offline = false;
  let hadSession = false;
  for (const line of lines) {
    const [, url, id] = CONNECTED.exec(line) ?? [];
    const [, endedAt, endedId] = SESSION_ENDED.exec(line) ?? [];
    const [, failedAt, failedId] = SESSION_FAILED.exec(line) ?? [];
    if (url && id) {
      connected = true;
      offline = false;
      hadSession = true;
      // Whoever opened another session moved on: the lost one is not brought back over it.
      lost = undefined;
      open.set(id, url);
    } else if (failedId) {
      open.delete(failedId);
      const time = parseTime(failedAt);
      lastEndedAt = time ?? lastEndedAt;
      lost = time && { id: failedId, at: time };
    } else if (RECONNECTING.test(line)) offline = true;
    else if (RECONNECTED.test(line)) offline = false;
    else if (READY.test(line)) connected = true;
    else if (SHUTTING_DOWN.test(line)) {
      connected = false;
      open.clear();
    } else if (endedId && open.delete(endedId)) lastEndedAt = parseTime(endedAt);
  }
  return {
    connected,
    sessionUrl: [...open.values()].at(-1),
    lastEndedAt,
    lost,
    hadSession,
    offline,
  };
}

export function parseLog(text: string, now: Date): LogInfo {
  const lines = text.split('\n');
  const servings: { index: number; line: ServingLine }[] = [];
  lines.forEach((raw, index) => {
    const line = parseServing(raw);
    if (line) servings.push({ index, line });
  });

  const last = servings.at(-1);
  const { connected, sessionUrl, lastEndedAt, lost, hadSession, offline } = runState(
    lines.slice((last?.index ?? -1) + 1),
  );
  const windowStart = now.getTime() - WINDOW_MS;

  return {
    lastServingAt: last?.line.at,
    connected,
    environmentId: last?.line.environmentId,
    sessionUrl,
    idleSince: connected && !sessionUrl ? (lastEndedAt ?? last?.line.at) : undefined,
    lost,
    hadSession,
    offline,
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
