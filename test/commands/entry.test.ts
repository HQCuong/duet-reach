import { appendFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { runDoctor } from '../../src/commands/doctor.js';
import { runOff } from '../../src/commands/off.js';
import { runOn } from '../../src/commands/on.js';
import { logPath } from '../../src/state-layout.js';
import { createFixture } from './fixture.js';
import type { Fixture } from './fixture.js';

const entry = 'root/x/web';
let f: Fixture;
beforeEach(async () => {
  f = await createFixture();
  f.connectOnStart();
});
afterEach(() => f.cleanup());

describe('the entry repo', () => {
  test('takes no place under the cap, whichever starts first', async () => {
    const ctx = f.ctx({ cap: 1, entry });
    expect((await runOn(ctx, { id: entry })).ok).toBe(true);
    expect((await runOn(ctx, { id: 'app' })).ok).toBe(true);
    await runOff(ctx, { id: entry });
    expect((await runOn(ctx, { id: entry })).ok).toBe(true);
  });

  test('is never suggested nor replaced, even when idle', async () => {
    const ctx = f.ctx({ cap: 1, entry });
    await runOn(ctx, { id: entry });
    await appendFile(
      logPath(f.stateDir, f.webLabel),
      '[2026-12-15T07:10:00Z] Session disconnected · session_01XYZ\n',
    );
    const r = await runOn(ctx, { id: 'app', replace: entry });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('root/x/web is the entry-point session');
    expect(f.fake.services.has(f.webLabel)).toBe(true);
    await runOn(ctx, { id: 'app' });
    await f.trust(f.appPath, f.webPath, f.webPath.replace('/x/', '/y/'));
    expect((await runOn(ctx, { id: 'y/web' })).text).not.toContain(entry);
  });

  test('off --all keeps it and says so; off by id stops it', async () => {
    const ctx = f.ctx({ entry });
    await runOn(ctx, { id: entry });
    await runOn(ctx, { id: 'app' });
    const r = await runOff(ctx, { all: true });
    expect(r.data).toEqual({ stopped: ['root/team/app'], failed: [], kept: [entry] });
    expect(r.text).toContain('Kept the entry-point session: root/x/web.');
    expect((await runOff(ctx, { id: entry })).data).toEqual({ id: entry, wasRunning: true });
  });

  test('a shortened id protects it too', async () => {
    const ctx = f.ctx({ cap: 1, entry: 'x/web' });
    await runOn(ctx, { id: entry });
    expect((await runOn(ctx, { id: 'app', replace: entry })).ok).toBe(false);
    expect((await runOff(ctx, { all: true })).data).toMatchObject({ kept: [entry] });
  });

  test('off --all cleans it up when it is not running', async () => {
    const ctx = f.ctx({ entry });
    await runOn(ctx, { id: entry });
    f.fake.markStale(f.webLabel);
    expect((await runOff(ctx, { all: true })).data).toEqual({ stopped: [entry], failed: [] });
  });

  test('doctor never echoes a credential pasted as entry', async () => {
    const r = await runDoctor(f.ctx({ entry: 'https://u:SECRET@github.com/o/r' }), {});
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain('SECRET');
  });

  test('doctor warns when it is off and fails when no repo has that id', async () => {
    const off = await runDoctor(f.ctx({ entry }), {});
    expect(off.ok).toBe(true);
    expect(off.text).toContain('warn  entry: root/x/web is off. Run "duet-reach on root/x/web".');
    await runOn(f.ctx({ entry }), { id: entry });
    expect((await runDoctor(f.ctx({ entry }), {})).text).toContain(
      'ok    entry: root/x/web is on.',
    );
    const typo = await runDoctor(f.ctx({ entry: 'wbe' }), {});
    expect(typo.ok).toBe(false);
    expect(typo.text).toContain('entry: No repo has the id "wbe"');
    expect((await runDoctor(f.ctx({ entry: 'web' }), {})).text).toContain(
      'entry: "web" matches several repos: root/x/web, root/y/web.',
    );
  });
});
