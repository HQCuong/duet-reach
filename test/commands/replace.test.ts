import { appendFile, writeFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { LaunchctlError } from '../../src/errors.js';
import { main } from '../../src/cli.js';
import { runOn } from '../../src/commands/on.js';
import { logPath } from '../../src/state-layout.js';
import { createFixture } from './fixture.js';
import type { Fixture } from './fixture.js';

let f: Fixture;
beforeEach(async () => {
  f = await createFixture();
  f.connectOnStart();
  await runOn(f.ctx(), { id: 'x/web' });
});
afterEach(() => f.cleanup());

const starts = () => f.fake.calls.filter((call) => call.startsWith('start:'));
const endWebSession = (at: string) =>
  appendFile(
    logPath(f.stateDir, f.webLabel),
    `[2026-12-15T07:00:00Z] Connected · https://claude.ai/code/session_01XYZ\n[${at}] Session disconnected · session_01XYZ\n`,
  );

describe('on --replace', () => {
  test('stops the idle repo, then starts the new one, at the cap', async () => {
    await endWebSession('2026-12-15T07:10:00Z');
    const r = await runOn(f.ctx({ cap: 1 }), { id: 'app', replace: 'x/web' });
    expect(r.ok).toBe(true);
    expect(r.data).toMatchObject({ id: 'root/team/app', state: 'on', replaced: 'root/x/web' });
    expect(r.text).toContain('root/x/web is off.');
    expect([...f.fake.services.keys()]).toEqual([f.appLabel]);
  });

  test('changes nothing when the other repo has an open session', async () => {
    const r = await runOn(f.ctx({ cap: 1 }), { id: 'app', replace: 'x/web' });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('root/x/web has an open session or had one in the last 5 minutes');
    expect([...f.fake.services.keys()]).toEqual([f.webLabel]);
  });

  test('changes nothing when the session ended moments ago', async () => {
    await endWebSession('2026-12-15T07:59:00Z');
    expect((await runOn(f.ctx({ cap: 1 }), { id: 'app', replace: 'x/web' })).ok).toBe(false);
    expect(f.fake.services.has(f.webLabel)).toBe(true);
  });

  test('changes nothing when the new repo cannot start', async () => {
    await endWebSession('2026-12-15T07:10:00Z');
    await f.trust(f.webPath);
    const r = await runOn(f.ctx({ cap: 1 }), { id: 'app', replace: 'x/web' });
    expect(r.ok).toBe(false);
    expect([...f.fake.services.keys()]).toEqual([f.webLabel]);
  });

  test('changes nothing when one stop would still leave it at the cap', async () => {
    await endWebSession('2026-12-15T07:10:00Z');
    await f.trust(f.appPath, f.webPath, f.webPath.replace('/x/', '/y/'));
    await runOn(f.ctx(), { id: 'y/web' });
    const r = await runOn(f.ctx({ cap: 1 }), { id: 'app', replace: 'x/web' });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('Cap of 1 servers reached');
    expect(f.fake.services.has(f.webLabel)).toBe(true);
  });

  test('a repo already on is reported and nothing is stopped', async () => {
    await runOn(f.ctx(), { id: 'app' });
    await endWebSession('2026-12-15T07:10:00Z');
    const r = await runOn(f.ctx(), { id: 'app', replace: 'x/web' });
    expect(r.data).toMatchObject({ alreadyRunning: true });
    expect(f.fake.services.has(f.webLabel)).toBe(true);
  });

  test('a repo already off leaves nothing to stop', async () => {
    const r = await runOn(f.ctx(), { id: 'app', replace: 'y/web' });
    expect(r.ok).toBe(true);
    expect(r.data).not.toHaveProperty('replaced');
  });

  test('a failed stop starts nothing', async () => {
    await endWebSession('2026-12-15T07:10:00Z');
    f.fake.onStop = () => {
      throw new LaunchctlError('bootout', 1, 'stuck');
    };
    const r = await runOn(f.ctx({ cap: 1 }), { id: 'app', replace: 'x/web' });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('Could not stop root/x/web');
    expect(starts()).toHaveLength(1);
  });

  test('a failed start still says the other repo is off', async () => {
    await endWebSession('2026-12-15T07:10:00Z');
    f.fake.onStart = () => {
      throw new LaunchctlError('bootstrap', 5, 'broken');
    };
    const r = await runOn(f.ctx({ cap: 1 }), { id: 'app', replace: 'x/web' });
    expect(r.ok).toBe(false);
    expect(r.data).toMatchObject({ replaced: 'root/x/web', error: expect.any(String) });
    expect(r.text).toContain('root/x/web is off.');
  });

  test('an unexpected error after the stop still says the other repo is off', async () => {
    await endWebSession('2026-12-15T07:10:00Z');
    f.fake.onStart = () => {
      throw new Error('EACCES');
    };
    const r = await runOn(f.ctx({ cap: 1 }), { id: 'app', replace: 'x/web' });
    expect(r.ok).toBe(false);
    expect(r.data).toMatchObject({
      replaced: 'root/x/web',
      error: expect.stringContaining('EACCES'),
    });
    expect(f.fake.services.size).toBe(0);
  });

  test('a start timeout still says the other repo is off', async () => {
    await endWebSession('2026-12-15T07:10:00Z');
    f.fake.onStart = () => undefined;
    const r = await runOn(f.ctx({ cap: 1, waitSeconds: 0.05 }), { id: 'app', replace: 'x/web' });
    expect(r.ok).toBe(false);
    expect(r.data).toMatchObject({ replaced: 'root/x/web' });
  });

  test('a repo that is still starting is refused for that reason', async () => {
    await writeFile(logPath(f.stateDir, f.webLabel), '');
    const r = await runOn(f.ctx({ cap: 1 }), { id: 'app', replace: 'x/web' });
    expect(r.text).toContain('root/x/web is starting, so nothing was changed.');
  });

  test('the CLI passes --replace to on, and only on takes it', async () => {
    await endWebSession('2026-12-15T07:10:00Z');
    const out: string[] = [];
    const run = (...argv: string[]) =>
      main(
        argv,
        async () => f.ctx({ cap: 1 }),
        (s) => out.push(s),
      );
    expect(await run('on', 'app', '--replace', 'x/web', '--json')).toBe(0);
    expect(JSON.parse(out.join(''))).toMatchObject({ replaced: 'root/x/web' });
    expect(await run('off', 'app', '--replace', 'x/web')).not.toBe(0);
  });
});
