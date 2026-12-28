import { appendFile, mkdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { main } from '../../src/cli.js';
import { runDoctor } from '../../src/commands/doctor.js';
import { runOff } from '../../src/commands/off.js';
import { runOn } from '../../src/commands/on.js';
import { runReconnect } from '../../src/commands/reconnect.js';
import { runStatus } from '../../src/commands/status.js';
import { readRecord, writeRecord } from '../../src/reconnect/record.js';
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
    expect(r.text).toContain('no session yet; the repo stays on');
    expect(restarts()).toEqual([`restart:${f.appLabel}`]);
    expect((await f.fake.status(f.appLabel)).loaded).toBe(true);
  });

  test('says so when another session came instead', async () => {
    await appendFile(log(), died(10));
    f.fake.onRestart = () =>
      void appendFile(log(), servingLine(NOW) + CONNECTED.replace('01XYZ', '01NEW'));
    expect((await check()).data).toMatchObject({ sessions: [{ outcome: 'other-session' }] });
  });

  test('the background check gives up after 3 tries, and off starts afresh', async () => {
    await appendFile(log(), died(10));
    const attempts = [minutes(30), minutes(25), minutes(20)];
    await writeRecord(f.stateDir, f.appLabel, { attempts });
    const r = await check({ quiet: true });
    expect(r).toMatchObject({ text: '', data: { sessions: [{ outcome: 'gave-up' }] } });
    expect(restarts()).toEqual([]);
    const status = await runStatus(f.ctx(), {});
    expect(status.text).toContain('(session lost; 3 restarts did not bring it back)');
    expect(status.data).toMatchObject({
      servers: [{ lostSince: minutes(10).toISOString(), reconnectGaveUp: true }],
    });
    await runOff(f.ctx(), { id: 'app' });
    expect(await readRecord(f.stateDir, f.appLabel)).toEqual({ attempts: [] });
  });

  test('a run by hand after 3 failed tries restarts it, and lets the background try again', async () => {
    await appendFile(log(), died(10));
    await writeRecord(f.stateDir, f.appLabel, {
      attempts: [minutes(30), minutes(25), minutes(20)],
    });
    f.fake.child = undefined;
    expect((await check()).data).toMatchObject({ sessions: [{ outcome: 'waiting' }] });
    expect(restarts()).toEqual([]);
    f.fake.child = false;
    expect((await check()).data).toMatchObject({ sessions: [{ outcome: 'back' }] });
    expect(restarts()).toEqual([`restart:${f.appLabel}`]);
    expect((await readRecord(f.stateDir, f.appLabel)).attempts).toEqual([NOW]);
  });

  test('counts a try even when the restart fails, and checks the other repos', async () => {
    f.fake.pids.set(f.webLabel, 2);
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
    expect((await readRecord(f.stateDir, f.appLabel)).attempts).toEqual([NOW]);
  });

  test('two runs at once restart it once', async () => {
    await appendFile(log(), died(10));
    const results = await Promise.all([check(), check()]);
    expect(restarts()).toEqual([`restart:${f.appLabel}`]);
    expect(results.map(({ data }) => (data as { busy?: boolean }).busy).sort()).toEqual([
      true,
      undefined,
    ]);
  });

  test('a lock left by a killed run expires, a fresh one does not', async () => {
    await appendFile(log(), died(10));
    const lock = join(f.stateDir, 'reconnect/lock');
    await mkdir(lock, { recursive: true });
    expect((await check()).data).toEqual({ sessions: [], busy: true });
    const old = new Date(Date.now() - 16 * 60_000);
    await utimes(lock, old, old);
    expect((await check()).data).toMatchObject({ sessions: [{ outcome: 'back' }] });
    await expect(stat(lock)).rejects.toThrow();
  });

  test('does not trust a check the Mac slept through', async () => {
    await appendFile(log(), died(10));
    let slept = 0;
    let looks = 0;
    vi.spyOn(f.fake, 'hasChild').mockImplementation(async () => {
      looks += 1;
      if (looks === 2) slept = 3_600_000;
      return false;
    });
    const ctx = { ...f.ctx({ waitSeconds: 0.3 }), now: () => new Date(NOW.getTime() + slept) };
    const r = await runReconnect(ctx, CHECK);
    expect(r.data).toMatchObject({ sessions: [{ outcome: 'waiting' }] });
    expect(restarts()).toEqual([]);
    expect((await readRecord(f.stateDir, f.appLabel)).attempts).toEqual([]);
  });

  test('signals the very process it looked at', async () => {
    f.fake.pids.set(f.appLabel, 4321);
    await appendFile(log(), died(10));
    const restart = vi.spyOn(f.fake, 'restart');
    await check();
    expect(restart.mock.calls).toEqual([[4321]]);
  });

  test('a restart that brought no session is not forgotten', async () => {
    await appendFile(log(), died(10));
    f.fake.onRestart = () =>
      void appendFile(log(), `${servingLine(NOW)}[${NOW.toISOString()}] Ready\n`);
    const at = (later: number) => ({
      ...f.ctx({ waitSeconds: 0.3 }),
      now: () => new Date(NOW.getTime() + later * 60_000),
    });
    const outcomes = [];
    for (const later of [0, 2, 5, 10, 15]) {
      const { data } = await runReconnect(at(later), { ...CHECK, quiet: true });
      outcomes.push((data as { sessions: { outcome: string }[] }).sessions[0]?.outcome);
    }
    expect(outcomes).toEqual(['not-yet', 'waiting', 'not-yet', 'not-yet', 'gave-up']);
    expect((await runStatus(at(15), {})).text).toContain('(session lost; 3 restarts');
    await appendFile(log(), CONNECTED);
    expect((await runReconnect(at(20), CHECK)).data).toEqual({ sessions: [] });
  });

  test('a loss that is over is not remembered when the server later restarts by itself', async () => {
    await appendFile(log(), died(10));
    await check();
    expect(await readRecord(f.stateDir, f.appLabel)).toEqual({ attempts: [NOW] });
    await appendFile(log(), `${servingLine(NOW)}[${NOW.toISOString()}] Ready\n`);
    expect((await runStatus(f.ctx(), {})).text).toContain('(idle)');
    expect((await check()).data).toEqual({ sessions: [] });
  });

  test('nor when its session came only after the run had ended', async () => {
    const lost = { id: '01XYZ', at: minutes(10) };
    await writeRecord(f.stateDir, f.appLabel, { attempts: [minutes(6)], lost });
    await check();
    expect(await readRecord(f.stateDir, f.appLabel)).toEqual({ attempts: [minutes(6)] });
  });

  test('an interrupted run gives its lock back', async () => {
    await appendFile(log(), died(10));
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const lock = join(f.stateDir, 'reconnect/lock');
    f.fake.onRestart = () => void process.emit('SIGINT');
    const run = runReconnect(f.ctx({ waitSeconds: 1 }), CHECK);
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(130));
    await expect(stat(lock)).rejects.toThrow();
    await run;
    exit.mockRestore();
  });

  test('does not bring a session back over one that was opened after it', async () => {
    const other = CONNECTED.replace('01XYZ', '01NEW');
    const ended = `[${minutes(8).toISOString()}] Session completed (1m) cse_01NEW\n`;
    await appendFile(log(), died(10) + other + ended);
    expect((await check()).data).toEqual({ sessions: [] });
  });

  test('checks one repo when it is named', async () => {
    f.fake.pids.set(f.webLabel, 2);
    await runOn(f.ctx(), { id: 'root/x/web' });
    f.fake.calls.length = 0;
    await appendFile(log(), died(10));
    expect((await check({ id: 'root/x/web' })).data).toEqual({ sessions: [] });
    expect(restarts()).toEqual([]);
    await check({ id: 'app' });
    expect(restarts()).toEqual([`restart:${f.appLabel}`]);
    await expect(check({ id: 'nope' })).rejects.toThrow('No repo matches');
  });

  test('a damaged record of tries counts as none', async () => {
    await mkdir(join(f.stateDir, 'reconnect'), { recursive: true });
    for (const text of ['x', '[]', 'null', '{"attempts":["soon"],"lost":{"id":1}}']) {
      await writeFile(join(f.stateDir, 'reconnect', `${f.appLabel}.json`), text);
      expect(await readRecord(f.stateDir, f.appLabel)).toEqual({ attempts: [] });
    }
  });

  test('refuses on another platform', async () => {
    expect((await runReconnect(f.ctx({}, 'linux'), CHECK)).ok).toBe(false);
  });
});

describe('while the Mac is hardly awake', () => {
  const MINUTE = 60_000;
  const awakeFor = (...answers: (number | undefined)[]) => ({
    ...f.ctx({ waitSeconds: 0.3 }),
    awakeMs: async () => (answers.length > 1 ? answers.shift() : answers[0]),
  });
  const background = { ...CHECK, quiet: true };
  beforeEach(() => appendFile(log(), died(60)));

  test.each([0, 3000, 5 * MINUTE, undefined])(
    'awake for %s ms: the background check does nothing and uses up no try',
    async (awake) => {
      const r = await runReconnect(awakeFor(awake), background);
      expect(r).toMatchObject({ ok: true, text: '', data: { sessions: [] } });
      expect(f.fake.calls).toEqual([]);
      expect(await readRecord(f.stateDir, f.appLabel)).toEqual({ attempts: [] });
    },
  );

  test('a night of short wakes leaves all tries for the morning', async () => {
    for (let wake = 0; wake < 40; wake += 1) await runReconnect(awakeFor(3000), background);
    expect(restarts()).toEqual([]);
    const morning = await runReconnect(awakeFor(5 * MINUTE + 1), background);
    expect(morning.data).toMatchObject({ sessions: [{ outcome: 'back' }] });
  });

  test.each([1000, undefined])(
    'a sleep in the middle of the check stops it before the restart (then %s)',
    async (after) => {
      const attempts = [minutes(400)];
      await writeRecord(f.stateDir, f.appLabel, { attempts });
      const r = await runReconnect(awakeFor(10 * MINUTE, after), background);
      expect(r.data).toMatchObject({ sessions: [{ outcome: 'waiting' }] });
      expect(restarts()).toEqual([]);
      expect(await readRecord(f.stateDir, f.appLabel)).toEqual({ attempts });
    },
  );

  test('a run by hand does not ask', async () => {
    expect((await runReconnect(awakeFor(undefined), CHECK)).data).toMatchObject({
      sessions: [{ outcome: 'back' }],
    });
  });

  test('a Mac that cannot tell is not promised automatic reconnect', async () => {
    const r = await runReconnect(awakeFor(undefined), { ...CHECK, enable: true });
    expect(r.ok).toBe(false);
    expect(f.jobs.services.size).toBe(0);
    await runReconnect(awakeFor(1), { ...CHECK, enable: true });
    expect((await runDoctor(awakeFor(undefined), {})).text).toContain('warn  reconnect: This Mac');
    expect((await runDoctor(awakeFor(1), {})).text).toContain('Automatic reconnect is on.');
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

  test('keeps the program it was set up with when it comes back', async () => {
    const own = join(f.tmp, 'own-node');
    await writeFile(own, '');
    const ctx = f.ctx();
    ctx.self = { ...ctx.self, argv: [own, f.claudePath] };
    await runReconnect(ctx, { ...CHECK, enable: true });
    f.jobs.markStale('dev.duetreach.reconnect');
    await runOn(f.ctx(), { id: 'app' });
    expect(job()?.argv[0]).toBe(own);
    expect((await f.jobs.status('dev.duetreach.reconnect')).loaded).toBe(true);
  });

  test('a problem with it is a warning, never a failed `on`', async () => {
    vi.spyOn(f.jobs, 'listManaged').mockRejectedValue(new Error('boom'));
    const r = await runOn(f.ctx(), { id: 'root/x/web' });
    expect(r.ok).toBe(true);
    expect(r.text).toContain('Warning: Automatic reconnect could not start: boom');
  });

  test('doctor warns when the program it was set up with is gone, and `on` repairs it', async () => {
    const old = join(f.tmp, 'old-node');
    await writeFile(old, '');
    const ctx = f.ctx();
    ctx.self = { ...ctx.self, argv: [old, f.claudePath] };
    await runReconnect(ctx, { ...CHECK, enable: true });
    await runOn(f.ctx(), { id: 'app' });
    expect(job()?.argv[0]).toBe(old);
    await rm(old);
    expect((await runDoctor(f.ctx(), {})).text).toContain('the program it was set up with is gone');
    await runOn(f.ctx(), { id: 'app' });
    expect(job()?.argv[0]).toBe(f.claudePath);
    expect((await runDoctor(f.ctx(), {})).text).toContain('Automatic reconnect is on.');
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
