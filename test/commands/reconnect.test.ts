import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { main } from '../../src/cli.js';
import { runDoctor } from '../../src/commands/doctor.js';
import { runOff } from '../../src/commands/off.js';
import { runOn } from '../../src/commands/on.js';
import { runReconnect } from '../../src/commands/reconnect.js';
import { runStatus } from '../../src/commands/status.js';
import { readAttempts, writeAttempts } from '../../src/reconnect/attempts.js';
import { logPath } from '../../src/state-layout.js';
import { CONNECTED, NOW, createFixture, servingLine } from './fixture.js';
import type { Fixture } from './fixture.js';

let f: Fixture;
const CHECK = { enable: false, disable: false, quiet: false };
const minutes = (n: number) => new Date(NOW.getTime() - n * 60_000);
const log = () => logPath(f.stateDir, f.appLabel);
const restarts = () => f.fake.calls.filter((call) => /^(restart|stop|start):/.test(call));
const died = (ago: number) =>
  `[${minutes(ago).toISOString()}] Session disconnected · session_01XYZ\n` +
  `[${minutes(ago).toISOString()}] Session failed cse_01XYZ: Process exited with error\n` +
  `[${minutes(ago).toISOString()}] Ready\n`;

beforeEach(async () => {
  f = await createFixture();
  f.connectOnStart();
  await runOn(f.ctx(), { id: 'app' });
  f.fake.calls.length = 0;
  f.fake.child = false;
  f.fake.onRestart = () => void appendFile(log(), servingLine(NOW) + CONNECTED);
});
afterEach(() => f.cleanup());

const check = (changes = {}) => runReconnect(f.ctx({ waitSeconds: 0.3 }), { ...CHECK, ...changes });

describe('reconnect', () => {
  test('restarts a repo whose session is gone, in place, and names the session', async () => {
    await appendFile(log(), died(10));
    const r = await check();
    expect(r).toMatchObject({
      ok: true,
      data: {
        sessions: [
          {
            id: 'root/team/app',
            outcome: 'back',
            sessionUrl: 'https://claude.ai/code/session_01XYZ',
          },
        ],
      },
    });
    expect(restarts()).toEqual([`restart:${f.appLabel}`]);
    expect((await check()).data).toEqual({ sessions: [] });
  });

  test('never touches a running session', async () => {
    expect((await check()).text).toBe('No session is lost.');
    expect(restarts()).toEqual([]);
  });

  test.each([true, undefined])('leaves it alone when the child check says %s', async (child) => {
    f.fake.child = child;
    await appendFile(log(), died(10));
    expect((await check()).text).toContain('a session process may still be running');
    expect(restarts()).toEqual([]);
  });

  test('looks again right before the restart', async () => {
    await appendFile(log(), died(10));
    const answers = [false, true];
    vi.spyOn(f.fake, 'hasChild').mockImplementation(async () => answers.shift());
    expect((await check()).data).toMatchObject({ sessions: [{ outcome: 'waiting' }] });
    expect(restarts()).toEqual([]);
  });

  test('a session that comes back while the processes are read is left alone', async () => {
    await appendFile(log(), died(10));
    vi.spyOn(f.fake, 'hasChild').mockImplementation(async () => {
      await appendFile(log(), CONNECTED);
      return false;
    });
    expect((await check()).data).toEqual({ sessions: [] });
    expect(restarts()).toEqual([]);
  });

  test('without a network the repo stays on, and nothing is stopped or removed', async () => {
    await appendFile(log(), died(10));
    f.fake.onRestart = () => void appendFile(log(), `[${NOW.toISOString()}] Ready\n`);
    const r = await check();
    expect(r.ok).toBe(true);
    expect(r.text).toContain('it is still on and keeps trying');
    expect(restarts()).toEqual([`restart:${f.appLabel}`]);
    expect((await f.fake.status(f.appLabel)).loaded).toBe(true);
  });

  test('says so when another session came instead', async () => {
    await appendFile(log(), died(10));
    f.fake.onRestart = () =>
      void appendFile(log(), servingLine(NOW) + CONNECTED.replace('01XYZ', '01NEW'));
    expect((await check()).data).toMatchObject({ sessions: [{ outcome: 'other-session' }] });
  });

  test('gives up after 3 tries, says so in status, and off starts afresh', async () => {
    await appendFile(log(), died(10));
    await writeAttempts(f.stateDir, f.appLabel, [minutes(30), minutes(25), minutes(20)]);
    expect((await check()).text).toContain('3 restarts did not help');
    expect(restarts()).toEqual([]);
    const status = await runStatus(f.ctx(), {});
    expect(status.text).toContain('(session lost; 3 restarts did not bring it back)');
    expect(status.data).toMatchObject({
      servers: [{ lostSince: minutes(10).toISOString(), reconnectGaveUp: true }],
    });
    await runOff(f.ctx(), { id: 'app' });
    expect(await readAttempts(f.stateDir, f.appLabel)).toEqual([]);
  });

  test('counts a try even when the restart fails, and checks the other repos', async () => {
    await runOn(f.ctx(), { id: 'root/x/web' });
    f.fake.calls.length = 0;
    await appendFile(log(), died(10));
    await appendFile(logPath(f.stateDir, f.webLabel), died(10));
    f.fake.onRestart = (label) => {
      if (label === f.appLabel) throw new Error('boom');
      void appendFile(logPath(f.stateDir, label), servingLine(NOW) + CONNECTED);
    };
    const r = await check();
    expect(r.ok).toBe(false);
    expect(r.data).toMatchObject({
      error: 'root/team/app: boom',
      sessions: [{ outcome: 'failed' }, { outcome: 'back' }],
    });
    expect(await readAttempts(f.stateDir, f.appLabel)).toEqual([NOW]);
  });

  test('a damaged record of tries counts as none', async () => {
    await mkdir(join(f.stateDir, 'reconnect'), { recursive: true });
    for (const text of ['x', '{}', '["soon"]']) {
      await writeFile(join(f.stateDir, 'reconnect', `${f.appLabel}.json`), text);
      expect(await readAttempts(f.stateDir, f.appLabel)).toEqual([]);
    }
  });

  test('refuses on another platform', async () => {
    expect((await runReconnect(f.ctx({}, 'linux'), CHECK)).ok).toBe(false);
  });
});

describe('the background check', () => {
  const job = () => [...f.jobs.services.values()][0];

  test('is off until turned on, runs every 5 minutes and can be turned off', async () => {
    expect(f.jobs.services.size).toBe(0);
    expect((await runDoctor(f.ctx(), {})).text).toContain(
      'ok    reconnect: Automatic reconnect is off',
    );
    expect((await check({ enable: true })).data).toEqual({ automatic: true });
    expect(job()).toMatchObject({
      label: 'dev.duetreach.reconnect',
      argv: [f.claudePath, f.claudePath, 'reconnect', '--quiet'],
      everySeconds: 300,
    });
    expect((await runDoctor(f.ctx(), {})).text).toContain(
      'ok    reconnect: Automatic reconnect is on.',
    );
    await check({ enable: true });
    expect(f.jobs.services.size).toBe(1);
    await check({ disable: true });
    expect(f.jobs.services.size).toBe(0);
    expect(restarts()).toEqual([]);
  });

  test('is not taken for a repo', async () => {
    await check({ enable: true });
    const { servers } = (await runStatus(f.ctx(), {})).data as { servers: { id: string }[] };
    expect(servers.map(({ id }) => id)).toEqual(['root/team/app']);
    await runOff(f.ctx(), { all: true });
    expect(f.jobs.services.size).toBe(1);
  });

  test('comes back with the first `on` after a reboot, only if it was turned on', async () => {
    await runOn(f.ctx(), { id: 'root/x/web' });
    expect(f.jobs.calls.filter((call) => call.startsWith('start:'))).toEqual([]);
    await check({ enable: true });
    f.jobs.markStale('dev.duetreach.reconnect');
    expect((await runDoctor(f.ctx(), {})).text).toContain('warn  reconnect: ');
    await runOn(f.ctx(), { id: 'app' });
    expect((await f.jobs.status('dev.duetreach.reconnect')).loaded).toBe(true);
  });

  test('a problem with it is a warning, never a failed `on`', async () => {
    vi.spyOn(f.jobs, 'listManaged').mockRejectedValue(new Error('boom'));
    const r = await runOn(f.ctx(), { id: 'root/x/web' });
    expect(r.ok).toBe(true);
    expect(r.text).toContain('Warning: Automatic reconnect could not start: boom');
  });

  test('doctor warns when the program it runs is gone', async () => {
    await check({ enable: true });
    await rm(f.claudePath);
    expect((await runDoctor(f.ctx(), {})).text).toContain(
      'is gone. Run "duet-reach reconnect --enable"',
    );
  });

  test('quiet prints nothing unless it did something', async () => {
    const out: string[] = [];
    const run = () =>
      main(
        ['reconnect', '--quiet'],
        async () => f.ctx(),
        (line) => out.push(line),
      );
    expect(await run()).toBe(0);
    await appendFile(log(), died(2));
    expect(await run()).toBe(0);
    expect(out).toEqual([]);
    await appendFile(log(), died(10));
    await run();
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(
      /^\[2026-12-15T08:00:00\.000Z\] root\/team\/app: the same session is back/,
    );
  });

  test('--enable and --disable together are refused', async () => {
    const out: string[] = [];
    const argv = ['reconnect', '--enable', '--disable'];
    f.jobs.calls.length = 0;
    expect(
      await main(
        argv,
        async () => f.ctx(),
        (line) => out.push(line),
      ),
    ).toBe(1);
    expect(f.jobs.calls).toEqual([]);
  });
});

test('a log line from the old server after the restart is not taken for the new one', async () => {
  await appendFile(log(), died(10));
  f.fake.onRestart = () => {
    void appendFile(log(), `[${NOW.toISOString()}] Ready\n`);
    setTimeout(() => void appendFile(log(), servingLine(NOW) + CONNECTED), 50);
  };
  const r = await runReconnect(f.ctx({ waitSeconds: 2 }), CHECK);
  expect(r.data).toMatchObject({ sessions: [{ outcome: 'back' }] });
  expect(await readFile(log(), 'utf8')).toContain('Ready');
});
