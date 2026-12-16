import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { runList } from '../../src/commands/list.js';
import { runOn } from '../../src/commands/on.js';
import { LaunchctlError } from '../../src/errors.js';
import { sidecarPath } from '../../src/state-layout.js';
import { createFixture } from './fixture.js';
import type { Fixture } from './fixture.js';

let f: Fixture;
beforeEach(async () => {
  f = await createFixture();
  f.connectOnStart();
});
afterEach(() => f.cleanup());

describe('list', () => {
  const ids = (r: { data: unknown }) =>
    (r.data as { repos: { id: string }[] }).repos.map((repo) => repo.id);

  test('filters by text in the id, ignoring case', async () => {
    expect(ids(await runList(f.ctx(), { query: 'WEB' }))).toEqual(['root/x/web', 'root/y/web']);
  });

  test('--on keeps only repos that are not off', async () => {
    await runOn(f.ctx(), { id: 'app' });
    expect(ids(await runList(f.ctx(), { on: true }))).toEqual(['root/team/app']);
  });

  test('--trusted and --untrusted keep repos by trust verdict', async () => {
    expect(ids(await runList(f.ctx(), { trust: 'untrusted' }))).toEqual(['root/y/web']);
    expect(ids(await runList(f.ctx(), { trust: 'trusted' }))).toEqual([
      'root/team/app',
      'root/x/web',
    ]);
  });

  test('filters combine, and an empty match says so', async () => {
    const r = await runList(f.ctx(), { query: 'web', on: true });
    expect(ids(r)).toEqual([]);
    expect(r.text).toContain('No repos match the filter.');
  });

  test('rows with state, worktree flag and path', async () => {
    await runOn(f.ctx(), { id: 'app' });
    const r = await runList(f.ctx(), {});
    expect(r.ok).toBe(true);
    expect(r.data).toEqual({
      repos: [
        { id: 'root/team/app', path: f.appPath, worktree: false, state: 'on', trusted: true },
        { id: 'root/x/web', path: f.webPath, worktree: false, state: 'off', trusted: true },
        {
          id: 'root/y/web',
          path: join(f.root, 'y/web'),
          worktree: false,
          state: 'off',
          trusted: false,
        },
      ],
      missingRoots: [],
      warnings: [],
    });
    expect(r.text).toContain('root/team/app');
  });

  test('text shows trusted, untrusted and unknown per row', async () => {
    const r = await runList(f.ctx(), {});
    const line = (id: string) => r.text.split('\n').find((l) => l.startsWith(id)) ?? '';
    expect(line('root/team/app')).toMatch(/off\s+trusted\s+/);
    expect(line('root/y/web')).toMatch(/off\s+untrusted\s+/);
    await writeFile(f.claudeJsonPath, 'garbage');
    const unknown = await runList(f.ctx(), {});
    expect(unknown.text).toMatch(/root\/team\/app\s+off\s+\?\s+/);
    expect((unknown.data as { repos: { trusted: unknown }[] }).repos[0]?.trusted).toBeNull();
  });

  test('deletes stale plist and shows off', async () => {
    await runOn(f.ctx(), { id: 'app' });
    f.fake.markStale(f.appLabel);
    const r = await runList(f.ctx(), {});
    expect(f.fake.calls).toContain(`stop:${f.appLabel}`);
    expect(existsSync(sidecarPath(f.stateDir, f.appLabel))).toBe(false);
    expect((r.data as { repos: unknown[] }).repos).toContainEqual(
      expect.objectContaining({ id: 'root/team/app', state: 'off' }),
    );
  });

  test('a failing stale cleanup is a warning, not a failure', async () => {
    await runOn(f.ctx(), { id: 'app' });
    f.fake.markStale(f.appLabel);
    f.fake.onStop = () => {
      throw new LaunchctlError('bootout', 1, 'stuck');
    };
    const r = await runList(f.ctx(), {});
    expect(r.ok).toBe(true);
    expect(r.data).toMatchObject({ warnings: [expect.stringContaining('stuck')] });
    expect(r.text).toContain('stuck');
  });

  test('an unclear status answer is a warning and stops nothing', async () => {
    await runOn(f.ctx(), { id: 'app' });
    const status = f.fake.status.bind(f.fake);
    let calls = 0;
    f.fake.status = async (label) => {
      calls += 1;
      if (calls === 1) throw new LaunchctlError('print', 5, 'odd answer');
      return status(label);
    };
    const r = await runList(f.ctx(), {});
    expect(r.ok).toBe(true);
    expect(r.data).toMatchObject({ warnings: [expect.stringContaining('odd answer')] });
    expect(f.fake.calls).not.toContain(`stop:${f.appLabel}`);
    expect(existsSync(sidecarPath(f.stateDir, f.appLabel))).toBe(true);
  });

  test('skips a missing root and mentions it', async () => {
    const gone = join(f.tmp, 'gone');
    const r = await runList(f.ctx({ roots: [f.root, gone] }), {});
    expect(r.ok).toBe(true);
    expect(r.data).toMatchObject({ missingRoots: [gone] });
    expect(r.text).toContain(gone);
  });
});
