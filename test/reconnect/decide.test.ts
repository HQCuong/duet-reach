import { describe, expect, test } from 'vitest';
import { parseLog } from '../../src/logparse.js';
import { decide } from '../../src/reconnect/decide.js';
import type { Facts } from '../../src/reconnect/decide.js';

const at = (time: string) => `2026-12-15T${time}Z`;
const line = (time: string, text: string) => `[${at(time)}] ${text}\n`;
const CONNECTED = 'Connected · https://claude.ai/code/session_A?from=cli';
const UP = line('00:00:00', 'Serving /r · Environment ID: env_1') + line('00:00:02', CONNECTED);
const DIED =
  line('02:00:00', 'Session disconnected · session_A') +
  line('02:00:00', 'Session failed cse_A: Process exited with error') +
  line('02:00:00', 'Ready');

function facts(log: string, now: string, changes: Partial<Facts> = {}): Facts {
  const date = new Date(at(now));
  return {
    loaded: true,
    info: parseLog(log, date),
    hasChild: false,
    attempts: [],
    now: date,
    byHand: false,
    ...changes,
  };
}
const verdict = (log: string, now: string, changes?: Partial<Facts>) =>
  decide(facts(log, now, changes)).action;

describe('a session is restarted only when it is surely gone', () => {
  test('it failed 5 minutes ago or more, and the server has no child process', () => {
    expect(verdict(UP + DIED, '02:05:00')).toBe('restart');
    expect(verdict(UP + DIED, '09:00:00')).toBe('restart');
  });

  test.each<[string, string, string, Partial<Facts>?]>([
    ['it is running', UP, '09:00:00'],
    ['it failed less than 5 minutes ago', UP + DIED, '02:04:59'],
    ['the server has a child process', UP + DIED, '09:00:00', { hasChild: true }],
    ['child processes could not be read', UP + DIED, '09:00:00', { hasChild: undefined }],
    ['the server is off', UP + DIED, '09:00:00', { loaded: false }],
    ['it connected again', UP + DIED + line('02:00:03', CONNECTED), '09:00:00'],
    [
      'another session was opened since',
      UP + DIED + line('03:00:00', 'Connected · https://claude.ai/code/session_B'),
      '09:00:00',
    ],
    [
      'it ended normally',
      UP +
        line('02:00:00', 'Session disconnected · session_A') +
        line('02:00:00', 'Session completed (5m 36s) cse_A') +
        line('02:00:00', 'Ready'),
      '09:00:00',
    ],
    ['it only disconnected', UP + line('02:00:00', 'Session disconnected · session_A'), '09:00:00'],
    [
      'the server was stopped or restarted since',
      UP + DIED + line('03:00:00', 'Serving /r'),
      '09:00:00',
    ],
    [
      'the server is shutting down',
      UP + DIED + line('03:00:00', 'Shutting down 0 active sessions…'),
      '09:00:00',
    ],
    [
      'the time of the failure is unreadable',
      UP + '[soon] Session failed cse_A: Process exited with error\n',
      '09:00:00',
    ],
    ['the clock went back', UP + DIED, '01:00:00'],
    [
      'the server itself is offline',
      UP + DIED + line('08:59:00', 'Reconnecting · retrying in 15.0s · disconnected 0s'),
      '09:00:00',
    ],
  ])('left alone: %s', (_, log, now, changes) => {
    expect(['none', 'wait']).toContain(verdict(log, now, changes));
  });

  test('a server that is back online is no longer waited for', () => {
    const log =
      UP +
      DIED +
      line('08:00:00', 'Reconnecting · retrying in 15.0s') +
      line('08:10:00', 'Reconnected after 10m 0s');
    expect(verdict(log, '09:00:00')).toBe('restart');
  });

  test('a second session that still runs protects the server', () => {
    const second = line('01:00:00', 'Connected · https://claude.ai/code/session_B');
    expect(verdict(UP + second + DIED, '09:00:00')).toBe('none');
  });
});

describe('it does not try for ever', () => {
  const tries = (...times: string[]) => ({ attempts: times.map((time) => new Date(at(time))) });

  test('waits 5 minutes between two tries', () => {
    expect(verdict(UP + DIED, '02:09:00', tries('02:05:00'))).toBe('wait');
    expect(verdict(UP + DIED, '02:10:00', tries('02:05:00'))).toBe('restart');
  });

  test('gives up after 3 tries that did not last, and tries again 6 hours later', () => {
    const three = tries('01:50:00', '01:55:00', '01:59:00');
    expect(verdict(UP + DIED, '02:10:00', three)).toBe('give-up');
    expect(verdict(UP + DIED, '07:58:00', three)).toBe('give-up');
    expect(verdict(UP + DIED, '08:00:00', three)).toBe('restart');
  });

  test('a session that lasted 30 minutes after a try starts the count again', () => {
    const facts3 = facts(UP + DIED, '02:10:00', tries('01:00:00', '01:10:00', '01:30:00'));
    expect(decide(facts3)).toMatchObject({ action: 'restart', attempts: [] });
  });

  test('a person need not wait for the rest, and starts the count again', () => {
    const three = { ...tries('01:50:00', '01:55:00', '01:59:00'), byHand: true };
    expect(decide(facts(UP + DIED, '02:10:00', three))).toMatchObject({
      action: 'restart',
      attempts: [],
    });
  });

  test.each<[string, string, string, Partial<Facts>?]>([
    ['a session that may still run', UP + DIED, '02:10:00', { hasChild: true }],
    ['child processes that could not be read', UP + DIED, '02:10:00', { hasChild: undefined }],
    ['a loss of less than 5 minutes ago', UP + DIED, '02:04:00'],
    [
      'a server that was just restarted',
      UP + DIED,
      '02:10:00',
      tries('01:50:00', '01:55:00', '02:06:00'),
    ],
    [
      'an offline server',
      UP + DIED + line('02:09:00', 'Reconnecting · retrying in 15.0s'),
      '02:10:00',
    ],
  ])('but a person does not get past %s', (_, log, now, changes) => {
    const three = tries('01:50:00', '01:55:00', '01:59:00');
    expect(verdict(log, now, { ...three, ...changes, byHand: true })).toBe('wait');
  });
});
