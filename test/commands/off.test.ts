import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { runOff } from '../../src/commands/off.js';
import { runOn } from '../../src/commands/on.js';
import { labelFor } from '../../src/backend/label.js';
import { AmbiguousRepoError, LaunchctlError } from '../../src/errors.js';
import { sidecarPath } from '../../src/state-layout.js';
import { createFixture } from './fixture.js';
import type { Fixture } from './fixture.js';

let f: Fixture;
beforeEach(async () => {
  f = await createFixture();
  f.connectOnStart();
});
afterEach(() => f.cleanup());

describe('off <id>', () => {
  test('stops one repo and removes its sidecar', async () => {
    await runOn(f.ctx(), { id: 'app' });
    const r = await runOff(f.ctx(), { id: 'app' });
    expect(r).toMatchObject({ ok: true, data: { id: 'root/team/app', wasRunning: true } });
    expect(r.text).toBe('Off: root/team/app.');
    expect(f.fake.services.size).toBe(0);
    expect(existsSync(sidecarPath(f.stateDir, f.appLabel))).toBe(false);
  });

  test('is ok when nothing was running', async () => {
    const r = await runOff(f.ctx(), { id: 'app' });
    expect(r).toMatchObject({ ok: true, data: { id: 'root/team/app', wasRunning: false } });
    expect(r.text).toBe('root/team/app was not running.');
  });

  test('stops a running repo whose folder was deleted', async () => {
    await runOn(f.ctx(), { id: 'app' });
    await rm(f.appPath, { recursive: true });
    const r = await runOff(f.ctx(), { id: 'app' });
    expect(r).toMatchObject({ ok: true, data: { wasRunning: true } });
    expect(f.fake.services.size).toBe(0);
  });

  test('an exact scanned id wins over a suffix of a running id', async () => {
    const runningPath = join(f.root, 'x', 'foo');
    await mkdir(join(runningPath, '.git'), { recursive: true });
    await f.trust(runningPath);
    expect((await runOn(f.ctx(), { id: 'x/foo' })).ok).toBe(true);
    const fooRoot = join(f.tmp, 'foo');
    await mkdir(join(fooRoot, '.git'), { recursive: true });
    const r = await runOff(f.ctx({ roots: [f.root, fooRoot] }), { id: 'foo' });
    expect(r).toMatchObject({ ok: true, data: { id: 'foo', wasRunning: false } });
    expect(f.fake.services.has(labelFor('root/x/foo', runningPath))).toBe(true);
  });

  test('a suffix matching a running and a scanned repo is ambiguous', async () => {
    await runOn(f.ctx(), { id: 'x/web' });
    await expect(runOff(f.ctx(), { id: 'web' })).rejects.toThrow(AmbiguousRepoError);
    expect(f.fake.services.has(f.webLabel)).toBe(true);
  });

  test('refused on a non-macOS platform', async () => {
    const r = await runOff(f.ctx({}, 'linux'), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(r.data).toMatchObject({ error: expect.stringContaining('macOS only') });
  });
});

describe('off --all', () => {
  test('stops every managed job, stale included, and removes files', async () => {
    await runOn(f.ctx(), { id: 'app' });
    await runOn(f.ctx(), { id: 'x/web' });
    f.fake.markStale(f.appLabel);
    const r = await runOff(f.ctx(), { all: true });
    expect(r.ok).toBe(true);
    expect(f.fake.services.size).toBe(0);
    expect(r.data).toEqual({ stopped: ['root/team/app', 'root/x/web'], failed: [] });
    expect(existsSync(sidecarPath(f.stateDir, f.appLabel))).toBe(false);
  });

  test('keeps going past a failing stop and reports it', async () => {
    await runOn(f.ctx(), { id: 'app' });
    await runOn(f.ctx(), { id: 'x/web' });
    f.fake.onStop = (label) => {
      if (label === f.appLabel) throw new LaunchctlError('bootout', 1, 'stuck');
    };
    const r = await runOff(f.ctx(), { all: true });
    expect(r.ok).toBe(false);
    expect(r.data).toMatchObject({
      error: expect.stringContaining('root/team/app'),
      stopped: ['root/x/web'],
      failed: [{ id: 'root/team/app', error: expect.stringContaining('stuck') }],
    });
    expect(f.fake.services.has(f.webLabel)).toBe(false);
  });
});

describe('off waits until the server is gone', () => {
  test('waits through a few status calls while launchd still reports it loaded', async () => {
    await runOn(f.ctx(), { id: 'app' });
    f.fake.lingerAfterStop(3);
    const r = await runOff(f.ctx(), { id: 'app' });
    expect(r.ok).toBe(true);
    expect(f.fake.calls.filter((c) => c === `status:${f.appLabel}`).length).toBeGreaterThan(3);
    expect(existsSync(sidecarPath(f.stateDir, f.appLabel))).toBe(false);
  });

  test('fails for that id when it is still loaded after the timeout', async () => {
    await runOn(f.ctx(), { id: 'app' });
    f.fake.lingerAfterStop(Infinity);
    const r = await runOff(f.ctx(), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('still stopping');
  });

  test('--all reports the id that is still stopping', async () => {
    await runOn(f.ctx(), { id: 'app' });
    f.fake.lingerAfterStop(Infinity);
    const r = await runOff(f.ctx(), { all: true });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('root/team/app');
    expect(r.text).toContain('still stopping');
  });
});
