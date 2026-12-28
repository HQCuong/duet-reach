import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { main } from '../../src/cli.js';
import { runDoctor } from '../../src/commands/doctor.js';
import { runOn } from '../../src/commands/on.js';
import { loadConfig } from '../../src/config.js';
import { createFixture } from './fixture.js';
import type { Fixture } from './fixture.js';

vi.mock('node:fs/promises', async (orig) => {
  const actual = await orig<typeof import('node:fs/promises')>();
  return { ...actual, readFile: vi.fn(actual.readFile) };
});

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
    expect(names).toEqual([
      'config',
      'roots',
      'claude',
      'platform',
      'ask-rule',
      'reconnect',
      'trust-all',
    ]);
    expect(f.fake.calls.filter((c) => c.startsWith('start:'))).toHaveLength(0);
  });

  test('warns, without failing, when Claude Code is not set to ask before trust', async () => {
    const settings = join(f.tmp, '.claude/settings.json');
    for (const [text, message] of [
      ['{}', 'Run "duet-reach protect"'],
      ['{ // x', 'cannot be read for certain'],
    ] as const) {
      await writeFile(settings, text);
      const r = await runDoctor(f.ctx(), {});
      expect(r.ok).toBe(true);
      expect(r.text).toMatch(/warn {2}ask-rule: /);
      expect(r.text).toContain(message);
    }
  });

  test('summarises repos that still need the trust prompt as a warning', async () => {
    const r = await runDoctor(f.ctx(), {});
    expect(r.ok).toBe(true);
    const checks = (r.data as { checks: { name: string; warn?: boolean; message: string }[] })
      .checks;
    expect(checks.at(-1)).toMatchObject({
      name: 'trust-all',
      warn: true,
      message: expect.stringContaining('1 of 3 repos still need the trust prompt: root/y/web'),
    });
  });

  test('lists at most 3 ids, counts the rest and points to list --untrusted', async () => {
    await writeFile(f.claudeJsonPath, JSON.stringify({ projects: {} }));
    for (let i = 0; i < 12; i++) await mkdir(join(f.root, `z/r${i}/.git`), { recursive: true });
    const r = await runDoctor(f.ctx(), {});
    expect(r.ok).toBe(true);
    expect(r.text).toContain('15 of 15 repos');
    expect(r.text).toContain('and 12 more');
    expect(r.text).toContain('duet-reach list --untrusted');
  });

  test('reads ~/.claude.json once however many repos are loaded', async () => {
    f.connectOnStart();
    await runOn(f.ctx(), { id: 'app' });
    await runOn(f.ctx(), { id: 'root/x/web' });
    const reads = vi.mocked(readFile);
    reads.mockClear();
    await runDoctor(f.ctx(), {});
    const n = reads.mock.calls.filter(([p]) => p === f.claudeJsonPath).length;
    expect(n).toBe(1);
  });

  test('no repos found is not reported as all trusted', async () => {
    const empty = join(f.tmp, 'empty');
    await mkdir(empty);
    let r = await runDoctor(f.ctx({ roots: [empty] }), {});
    expect(r.text).toContain('No repos found to check.');
    expect(r.text).not.toContain('All 0');
    await writeFile(f.claudeJsonPath, 'garbage');
    r = await runDoctor(f.ctx({ roots: [empty] }), {});
    expect(r.text).toContain('Could not verify the trust prompt');
  });

  test('all trusted is a plain ok; unreadable file fails', async () => {
    await f.trust(f.appPath, f.webPath, join(f.root, 'y/web'));
    let r = await runDoctor(f.ctx(), {});
    expect(r.text).toContain('All 3 repos are trusted');
    await writeFile(f.claudeJsonPath, 'garbage');
    r = await runDoctor(f.ctx(), {});
    expect(r.ok).toBe(false);
    expect(r.text).toContain('Could not verify the trust prompt');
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
