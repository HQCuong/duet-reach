import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { runDoctor } from '../../src/commands/doctor.js';
import { runOn } from '../../src/commands/on.js';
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
});
