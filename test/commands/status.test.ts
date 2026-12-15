import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { formatStatusRow } from '../../src/commands/status-row.js';
import { runStatus } from '../../src/commands/status.js';
import { writeSidecar } from '../../src/sidecar.js';
import { logPath } from '../../src/state-layout.js';
import { NOW, createFixture, servingLine } from './fixture.js';
import type { Fixture } from './fixture.js';

let f: Fixture;
beforeEach(async () => {
  f = await createFixture();
});
afterEach(() => f.cleanup());

describe('status', () => {
  test('shows crash-looping from log', async () => {
    const log = logPath(f.stateDir, f.appLabel);
    f.fake.services.set(f.appLabel, {
      label: f.appLabel,
      cwd: f.appPath,
      argv: [],
      env: {},
      logPath: log,
    });
    await writeSidecar(f.stateDir, f.appLabel, { id: 'root/team/app', path: f.appPath });
    await mkdir(join(f.stateDir, 'logs'), { recursive: true });
    const minute = 60 * 1000;
    await writeFile(
      log,
      [3, 2, 1].map((m) => servingLine(new Date(NOW.getTime() - m * minute))).join(''),
    );
    const r = await runStatus(f.ctx(), {});
    expect(r.ok).toBe(true);
    expect(r.data).toEqual({
      servers: [
        {
          id: 'root/team/app',
          state: 'crash-looping',
          pid: 1,
          since: new Date(NOW.getTime() - minute).toISOString(),
          runs: 1,
          lastExit: undefined,
          logPath: log,
          environmentId: 'env_01ABC',
          sessionUrl: undefined,
        },
      ],
    });
  });

  test('one repo by id, off when not loaded', async () => {
    const r = await runStatus(f.ctx(), { id: 'app' });
    expect(r.data).toEqual({
      servers: [expect.objectContaining({ id: 'root/team/app', state: 'off' })],
    });
  });

  test('nothing managed', async () => {
    const r = await runStatus(f.ctx(), {});
    expect(r.data).toEqual({ servers: [] });
    expect(r.text).toContain('No servers');
  });

  test('on row without a session reads idle', () => {
    const row = { id: 'a/b', state: 'on' as const, pid: 7, logPath: 'x' };
    expect(formatStatusRow(row)).toBe('a/b  on  pid 7  (idle)');
  });
});
