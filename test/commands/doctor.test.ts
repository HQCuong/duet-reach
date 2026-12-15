import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { main } from '../../src/cli.js';
import { runDoctor } from '../../src/commands/doctor.js';
import { runOn } from '../../src/commands/on.js';
import { loadConfig } from '../../src/config.js';
import { createFixture } from './fixture.js';
import type { Fixture } from './fixture.js';

let f: Fixture;
beforeEach(async () => {
  f = await createFixture();
});
afterEach(() => f.cleanup());

describe('doctor', () => {
  test('all checks pass and nothing is started', async () => {
    const r = await runDoctor(f.ctx(), {});
    expect(r.ok).toBe(true);
    const names = (r.data as { checks: { name: string }[] }).checks.map((c) => c.name);
    expect(names).toEqual(['config', 'roots', 'claude', 'platform']);
    expect(f.fake.calls.filter((c) => c.startsWith('start:'))).toHaveLength(0);
  });

  test('reports missing roots, missing claude and untrusted loaded repos', async () => {
    f.connectOnStart();
    await runOn(f.ctx(), { id: 'app' });
    await writeFile(f.claudeJsonPath, JSON.stringify({ projects: {} }));
    const gone = join(f.tmp, 'gone');
    const r = await runDoctor(
      f.ctx({ roots: [f.root, gone], claudePath: join(f.tmp, 'nope') }),
      {},
    );
    expect(r.ok).toBe(false);
    expect(r.data).toMatchObject({ error: expect.stringContaining('claude is not executable') });
    expect(r.text).toContain(gone);
    expect(r.text).toContain('root/team/app');
  });

  test('reports a non-macOS platform', async () => {
    const r = await runDoctor(f.ctx({}, 'linux'), {});
    expect(r.ok).toBe(false);
    expect(r.text).toContain('macOS only');
  });

  test('reports an invalid config as a failed config check', async () => {
    const path = join(f.tmp, 'config.json');
    await writeFile(path, JSON.stringify({ roots: ['/a/foo', '/b/foo'] }));
    const out: string[] = [];
    const buildCtx = async () => ({ ...f.ctx(), cfg: await loadConfig(path) });
    expect(await main(['doctor', '--json'], buildCtx, (s) => out.push(s))).toBe(1);
    expect(JSON.parse(out.join(''))).toMatchObject({
      error: expect.stringContaining('/b/foo'),
      checks: [{ name: 'config', ok: false, message: expect.stringContaining('/a/foo') }],
    });
  });
});
