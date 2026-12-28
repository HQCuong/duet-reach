import { appendFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { classify, parseLog } from '../src/logparse.js';
import type { LogInfo } from '../src/logparse.js';
import { rotateLog, tailLines, waitForConnected } from '../src/logfile.js';

const fixture = await readFile(new URL('./fixtures/server.log', import.meta.url), 'utf8');
const idle = await readFile(new URL('./fixtures/server-idle.log', import.meta.url), 'utf8');
const NOW = new Date('2026-12-15T07:32:20Z');
const SERVING = (iso: string) =>
  `[${iso}] Serving /repo · Spawn mode: same-dir · Environment ID: env_abc\n`;
const CONNECTED = (iso: string) =>
  `[${iso}] Connected · https://claude.ai/code/session_x?from=cli\n`;

let tmp: string;
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'duet-log-'));
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe('parseLog', () => {
  test('parses environment id and session url', () => {
    const info = parseLog(fixture, NOW);
    expect(info.environmentId).toBe('env_01EXAMPLEenvironmentXYZ');
    expect(info.sessionUrl).toBeUndefined();
    expect(info.connected).toBe(false);
    expect(info.lastServingAt).toEqual(new Date('2026-12-15T07:32:09.162Z'));
    expect(info.servingCountLast5Min).toBe(2);
  });

  test('fixture truncated before shutdown is connected', () => {
    const live = fixture.slice(0, fixture.indexOf('[2026-12-15T07:34:11.097Z]'));
    const info = parseLog(live, NOW);
    expect(info.connected).toBe(true);
    expect(info.sessionUrl).toBe('https://claude.ai/code/session_01EXAMPLEsessionXYZ');
  });

  test('Shutting down after Connected means not connected', () => {
    const text = SERVING('2026-12-15T07:32:00Z') + CONNECTED('2026-12-15T07:32:01Z');
    const info = parseLog(`${text}[2026-12-15T07:32:05Z] Shutting down 1 active session…\n`, NOW);
    expect(info.connected).toBe(false);
  });

  test('idle server after its session ended is connected without a session url', () => {
    const info = parseLog(idle, new Date('2026-12-15T08:54:00Z'));
    expect(info.connected).toBe(true);
    expect(info.sessionUrl).toBeUndefined();
    expect(classify(true, info)).toBe('on');
  });

  test('Session disconnected alone keeps the server connected', () => {
    const text = SERVING('2026-12-15T07:32:00Z') + CONNECTED('2026-12-15T07:32:01Z');
    const info = parseLog(`${text}[2026-12-15T07:32:05Z] Session disconnected · session_x\n`, NOW);
    expect(info.connected).toBe(true);
    expect(info.sessionUrl).toBeUndefined();
  });

  test('one of two sessions ending is not idle and keeps the open session url', () => {
    const text = [
      '[2026-12-15T07:32:00Z] Serving /x · Environment ID: env_01',
      '[2026-12-15T07:32:01Z] Connected · https://claude.ai/code/session_A?from=cli',
      '[2026-12-15T07:32:02Z] Connected · https://claude.ai/code/session_B?from=cli',
      '[2026-12-15T07:32:03Z] Session disconnected · session_B',
      '[2026-12-15T07:32:04Z] Session completed (2s) cse_B',
    ].join('\n');
    const info = parseLog(text, NOW);
    expect(info.sessionUrl).toBe('https://claude.ai/code/session_A');
    expect(info.idleSince).toBeUndefined();
  });

  test('idle since the last session ended, not since a later reconnect', () => {
    const text = [
      '[2026-12-15T07:32:00Z] Serving /x · Environment ID: env_01',
      '[2026-12-15T07:32:01Z] Connected · https://claude.ai/code/session_A?from=cli',
      '[2026-12-15T07:32:03Z] Session disconnected · session_A',
      '[2026-12-15T07:32:04Z] Session completed (2s) cse_A',
      '[2026-12-15T07:40:00Z] Ready',
    ].join('\n');
    expect(parseLog(text, NOW).idleSince).toEqual(new Date('2026-12-15T07:32:03Z'));
  });

  test('a session that reconnects is no longer idle', () => {
    const text = [
      '[2026-12-15T07:32:00Z] Serving /x · Environment ID: env_01',
      '[2026-12-15T07:32:01Z] Connected · https://claude.ai/code/session_A?from=cli',
      '[2026-12-15T07:32:03Z] Session disconnected · session_A',
      '[2026-12-15T07:32:05Z] Connected · https://claude.ai/code/session_A?from=cli',
    ].join('\n');
    const info = parseLog(text, NOW);
    expect(info.idleSince).toBeUndefined();
    expect(info.sessionUrl).toBe('https://claude.ai/code/session_A');
  });

  test('Ready after Serving counts as connected', () => {
    const info = parseLog(SERVING('2026-12-15T07:32:00Z') + '[2026-12-15T07:32:01Z] Ready\n', NOW);
    expect(info.connected).toBe(true);
  });

  test('Serving line without environment id still ends the previous run', () => {
    const text =
      SERVING('2026-12-15T07:31:00Z') +
      CONNECTED('2026-12-15T07:31:01Z') +
      '[2026-12-15T07:32:00Z] Serving /repo · new format\n';
    const info = parseLog(text, NOW);
    expect(info.connected).toBe(false);
    expect(info.environmentId).toBeUndefined();
    expect(info.servingCountLast5Min).toBe(2);
  });

  test('Serving line with unparseable timestamp is a boundary but not counted', () => {
    const text = CONNECTED('2026-12-15T07:31:01Z') + '[not-a-date] Serving /repo\n';
    const info = parseLog(text, NOW);
    expect(info.connected).toBe(false);
    expect(info.lastServingAt).toBeUndefined();
    expect(info.servingCountLast5Min).toBe(0);
  });

  test('Connected before the last Serving does not count', () => {
    const text = CONNECTED('2026-12-15T07:31:00Z') + SERVING('2026-12-15T07:32:00Z');
    const info = parseLog(text, NOW);
    expect(info.connected).toBe(false);
    expect(info.sessionUrl).toBeUndefined();
  });

  test('only counts Serving lines within the last 5 minutes', () => {
    const text = SERVING('2026-12-15T07:20:00Z') + SERVING('2026-12-15T07:31:00Z');
    expect(parseLog(text, NOW).servingCountLast5Min).toBe(1);
  });

  test('empty or unknown text yields an empty result', () => {
    expect(parseLog('garbage\n', NOW)).toEqual({
      connected: false,
      hadSession: false,
      offline: false,
      servingCountLast5Min: 0,
    });
  });
});

describe('classify', () => {
  const base: LogInfo = {
    connected: false,
    hadSession: false,
    offline: false,
    servingCountLast5Min: 0,
  };

  test('not loaded is off', () => {
    expect(classify(false, { ...base, connected: true })).toBe('off');
  });
  test('connected is on', () => {
    expect(classify(true, { ...base, connected: true, servingCountLast5Min: 5 })).toBe('on');
  });
  test('fewer than 3 recent Serving lines is starting', () => {
    expect(classify(true, { ...base, servingCountLast5Min: 1 })).toBe('starting');
    expect(classify(true, { ...base, servingCountLast5Min: 2 })).toBe('starting');
  });
  test('3 recent Serving lines without Connected is crash-looping', () => {
    expect(classify(true, { ...base, servingCountLast5Min: 3 })).toBe('crash-looping');
  });
});

describe('waitForConnected', () => {
  test('ignores a stale Connected line before the offset', async () => {
    const log = join(tmp, 's.log');
    await writeFile(log, CONNECTED('2026-12-15T07:31:00Z'));
    const { size } = await stat(log);
    await appendFile(log, SERVING('2026-12-15T07:32:00Z'));
    expect(await waitForConnected(log, size, 300, 20)).toBeNull();
  });

  test('resolves when Connected is appended', async () => {
    const log = join(tmp, 's.log');
    await writeFile(log, '');
    const pending = waitForConnected(log, 0, 500, 20);
    setTimeout(() => {
      void appendFile(log, SERVING('2026-12-15T07:32:00Z') + CONNECTED('2026-12-15T07:32:01Z'));
    }, 60);
    const info = await pending;
    expect(info?.connected).toBe(true);
    expect(info?.sessionUrl).toBe('https://claude.ai/code/session_x');
  });

  test('treats unknown format as not connected', async () => {
    const log = join(tmp, 's.log');
    await writeFile(log, 'Connected somewhere else\nrandom\n');
    expect(await waitForConnected(log, 0, 200, 20)).toBeNull();
  });

  test('ignores a half-written trailing line', async () => {
    const log = join(tmp, 's.log');
    await writeFile(log, CONNECTED('2026-12-15T07:32:01Z').trimEnd());
    expect(await waitForConnected(log, 0, 100, 20)).toBeNull();
  });

  test('reads from 0 when the file is shorter than the offset', async () => {
    const log = join(tmp, 's.log');
    await writeFile(log, SERVING('2026-12-15T07:32:00Z') + CONNECTED('2026-12-15T07:32:01Z'));
    expect((await waitForConnected(log, 99999, 200, 20))?.connected).toBe(true);
  });

  test('waits for a log file that does not exist yet', async () => {
    expect(await waitForConnected(join(tmp, 'missing.log'), 0, 100, 20)).toBeNull();
  });
});

describe('rotateLog', () => {
  test('moves file to .1 and replaces older .1', async () => {
    const log = join(tmp, 's.log');
    await writeFile(`${log}.1`, 'old');
    await writeFile(log, 'new');
    await rotateLog(log);
    expect(await readFile(`${log}.1`, 'utf8')).toBe('new');
    await expect(stat(log)).rejects.toThrow();
  });

  test('is a no-op when the log is absent', async () => {
    await expect(rotateLog(join(tmp, 'none.log'))).resolves.toBeUndefined();
  });
});

describe('tailLines', () => {
  test('returns the last n non-empty lines', async () => {
    const log = join(tmp, 's.log');
    await writeFile(log, 'a\nb\nc\nd\n');
    expect(await tailLines(log, 2)).toEqual(['c', 'd']);
  });

  test('returns an empty list when the log is absent', async () => {
    expect(await tailLines(join(tmp, 'none.log'), 5)).toEqual([]);
  });
});
