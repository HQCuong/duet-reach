import { appendFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { runOn } from '../../src/commands/on.js';
import { LaunchctlError } from '../../src/errors.js';
import { readSidecar } from '../../src/sidecar.js';
import { logPath, sidecarPath } from '../../src/state-layout.js';
import { CONNECTED, NOW, SESSION_URL, createFixture, servingLine } from './fixture.js';
import type { Fixture } from './fixture.js';

let f: Fixture;
beforeEach(async () => {
  f = await createFixture();
});
afterEach(() => f.cleanup());

const starts = () => f.fake.calls.filter((c) => c.startsWith('start:'));

describe('on', () => {
  test('success path returns session url and writes sidecar', async () => {
    f.connectOnStart();
    const r = await runOn(f.ctx(), { id: 'app' });
    expect(r.ok).toBe(true);
    expect(r.data).toEqual({
      id: 'root/team/app',
      label: f.appLabel,
      state: 'on',
      pid: 1,
      environmentId: 'env_01ABC',
      sessionUrl: SESSION_URL,
      logPath: logPath(f.stateDir, f.appLabel),
      warnings: [],
      alreadyRunning: false,
    });
    expect(r.text).toContain(SESSION_URL);
    expect(await readSidecar(f.stateDir, f.appLabel)).toEqual({
      id: 'root/team/app',
      path: f.appPath,
    });
  });

  test('spawns the server with the exact argv, cwd and env', async () => {
    f.connectOnStart();
    await runOn(f.ctx({ capacity: 3 }), { id: 'app' });
    const spec = f.fake.services.get(f.appLabel);
    expect(spec?.argv).toEqual([
      f.claudePath,
      'remote-control',
      '--name',
      'root/team/app',
      '--spawn',
      'same-dir',
      '--capacity',
      '3',
    ]);
    expect(spec?.cwd).toBe(f.appPath);
    expect(spec?.env).toEqual(f.ctx().cfg.env);
    expect(spec?.logPath).toBe(join(f.stateDir, 'logs', `${f.appLabel}.log`));
  });

  test('refuses when trust cannot be verified', async () => {
    f.connectOnStart();
    await writeFile(f.claudeJsonPath, 'not json');
    const r = await runOn(f.ctx(), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('Could not verify');
    expect(f.fake.calls.filter((c) => c.startsWith('start:'))).toHaveLength(0);
  });

  test('keeps state files private to the owner', async () => {
    f.connectOnStart();
    await f.trust(f.appPath);
    expect((await runOn(f.ctx(), { id: 'app' })).ok).toBe(true);
    expect((await stat(join(f.stateDir, 'logs'))).mode & 0o777).toBe(0o700);
    expect((await stat(join(f.stateDir, 'services'))).mode & 0o777).toBe(0o700);
  });

  test('an unknown query never echoes credentials', async () => {
    await expect(runOn(f.ctx(), { id: 'git+https://me:SECRET@host/x' })).rejects.toThrow(
      'No repo matches "git+https://***@host/x"',
    );
  });

  test('rotates the previous log so old Connected lines do not count', async () => {
    const log = logPath(f.stateDir, f.appLabel);
    await mkdir(join(f.stateDir, 'logs'), { recursive: true });
    await writeFile(log, servingLine(NOW) + CONNECTED);
    const r = await runOn(f.ctx({ waitSeconds: 0.3 }), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(await readFile(`${log}.1`, 'utf8')).toContain('Connected');
  });

  test('timeout stops job, removes sidecar and returns tail', async () => {
    f.fake.onStart = (spec) => {
      void appendFile(spec.logPath, 'boom: something failed\n');
    };
    const r = await runOn(f.ctx({ waitSeconds: 0.3 }), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(f.fake.calls).toContain(`stop:${f.appLabel}`);
    expect(r.text).toContain('boom: something failed');
    expect(r.data).toMatchObject({
      error: expect.stringContaining('did not connect within 0.3 s; stopped it.'),
      tail: ['boom: something failed'],
    });
    expect(existsSync(sidecarPath(f.stateDir, f.appLabel))).toBe(false);
  });

  test('a failing cleanup stop does not mask the timeout', async () => {
    f.fake.onStop = () => {
      throw new LaunchctlError('bootout', 1, 'bootout broke');
    };
    const r = await runOn(f.ctx({ waitSeconds: 0.3 }), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(r.data).toMatchObject({
      error: expect.stringContaining('did not connect within 0.3 s; could not stop it.'),
      cleanupError: expect.stringContaining('bootout broke'),
    });
    expect(r.text).not.toContain('stopped it');
    expect(r.text).toContain('bootout broke');
  });

  test('an unexpected error after start stops the job and is rethrown', async () => {
    f.fake.onStart = (spec) => {
      void appendFile(spec.logPath, servingLine(NOW) + CONNECTED);
      const original = f.fake.status.bind(f.fake);
      f.fake.status = async (label) => {
        f.fake.status = original; // only the first read fails, so the cleanup can confirm the stop
        throw new Error('status exploded');
      };
    };
    await expect(runOn(f.ctx({ waitSeconds: 0.3 }), { id: 'app' })).rejects.toThrow(
      'status exploded',
    );
    expect(f.fake.calls).toContain(`stop:${f.appLabel}`);
    expect(existsSync(sidecarPath(f.stateDir, f.appLabel))).toBe(false);
  });

  test('already loaded → ok, no second start, even at the cap', async () => {
    f.connectOnStart();
    await runOn(f.ctx(), { id: 'app' });
    const r = await runOn(f.ctx({ cap: 1 }), { id: 'root/team/app' });
    expect(r.ok).toBe(true);
    expect(r.data).toMatchObject({
      id: 'root/team/app',
      label: f.appLabel,
      state: 'on',
      pid: 1,
      environmentId: 'env_01ABC',
      sessionUrl: SESSION_URL,
      logPath: logPath(f.stateDir, f.appLabel),
      warnings: [],
      alreadyRunning: true,
    });
    expect(starts()).toHaveLength(1);
  });

  test('loaded without a sidecar (being torn down) waits, then starts normally', async () => {
    f.fake.tearDown(f.appLabel, 3);
    f.connectOnStart();
    const r = await runOn(f.ctx(), { id: 'app' });
    expect(r.ok).toBe(true);
    expect(r.data).toMatchObject({ alreadyRunning: false });
    expect(starts()).toHaveLength(1);
  });

  test('loaded without a sidecar that never unloads → clear failure, nothing started', async () => {
    f.fake.tearDown(f.appLabel, Infinity);
    await expect(runOn(f.ctx(), { id: 'app' })).rejects.toThrow('still stopping');
    expect(starts()).toHaveLength(0);
  });

  test('untrusted repo refused with error and checks, nothing started', async () => {
    await writeFile(
      f.claudeJsonPath,
      JSON.stringify({ projects: { [f.appPath]: { hasTrustDialogAccepted: false } } }),
    );
    const r = await runOn(f.ctx(), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(r.text).toContain(`Run \`claude\` once in ${f.appPath}`);
    expect(r.data).toMatchObject({
      error: expect.stringContaining('trust prompt'),
      checks: [expect.objectContaining({ name: 'trust', ok: false })],
    });
    expect(starts()).toHaveLength(0);
  });

  test('reports every failed check at once', async () => {
    await writeFile(f.claudeJsonPath, JSON.stringify({ projects: {} }));
    const r = await runOn(f.ctx({ claudePath: join(f.tmp, 'missing') }), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('claude is not executable');
    expect(r.text).toContain('trust prompt');
  });

  test('refused on a non-macOS platform', async () => {
    const r = await runOn(f.ctx({}, 'linux'), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(r.data).toMatchObject({ error: expect.stringContaining('macOS only') });
    expect(starts()).toHaveLength(0);
  });

  test('cap reached refused', async () => {
    f.connectOnStart();
    await runOn(f.ctx(), { id: 'x/web' });
    const r = await runOn(f.ctx({ cap: 1 }), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('Cap of 1 servers reached: root/x/web.');
    expect(f.fake.services.has(f.appLabel)).toBe(false);
  });

  test('unknown and ambiguous ids refused', async () => {
    await expect(runOn(f.ctx(), { id: 'nope' })).rejects.toThrow('No repo matches "nope"');
    await expect(runOn(f.ctx(), { id: 'web' })).rejects.toThrow('matches several repos');
    expect(f.fake.calls).toEqual([]);
  });

  test('launchctl failure is reported and cleaned up', async () => {
    f.fake.onStart = () => {
      throw new LaunchctlError('bootstrap', 5, 'Input/output error');
    };
    const r = await runOn(f.ctx(), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('Input/output error');
    expect(r.data).toMatchObject({ error: expect.stringContaining('Input/output error') });
    expect(f.fake.calls).toContain(`stop:${f.appLabel}`);
    expect(existsSync(sidecarPath(f.stateDir, f.appLabel))).toBe(false);
  });
});
