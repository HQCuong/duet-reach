import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { realCtx } from '../../src/cli.js';
import { runDoctor } from '../../src/commands/doctor.js';
import { runList } from '../../src/commands/list.js';
import { scanRoots } from '../../src/discover.js';
import { ConfigInvalidError } from '../../src/errors.js';
import { validateRoots } from '../../src/roots.js';
import { createFixture } from '../commands/fixture.js';
import type { Fixture } from '../commands/fixture.js';

describe('every command tightens what older versions left open', () => {
  let tmp: string;
  const saved = { state: process.env.XDG_STATE_HOME, config: process.env.XDG_CONFIG_HOME };
  const restore = (key: string, value: string | undefined) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), 'duet-wiring-'));
    process.env.XDG_STATE_HOME = join(tmp, 'state');
    process.env.XDG_CONFIG_HOME = join(tmp, 'config');
  });
  afterEach(async () => {
    restore('XDG_STATE_HOME', saved.state);
    restore('XDG_CONFIG_HOME', saved.config);
    await rm(tmp, { recursive: true, force: true });
  });

  test('realCtx closes the state folders and the config before loading it', async () => {
    const state = join(tmp, 'state', 'duet-reach');
    const logs = join(state, 'logs');
    const confDir = join(tmp, 'config', 'duet-reach');
    await mkdir(logs, { recursive: true });
    await mkdir(confDir, { recursive: true });
    await writeFile(
      join(confDir, 'config.json'),
      JSON.stringify({ roots: [tmp], claudePath: '/c', env: { PATH: '/bin', HOME: tmp } }),
    );
    for (const dir of [state, logs, confDir]) await chmod(dir, 0o755);
    await chmod(join(confDir, 'config.json'), 0o644);
    await realCtx();
    for (const dir of [state, logs, confDir]) expect((await stat(dir)).mode & 0o777).toBe(0o700);
    expect((await stat(join(confDir, 'config.json'))).mode & 0o777).toBe(0o600);
  });
});

test.each(['café', 'cafe\u0301', 'rocket 🚀', 'zw\u200Bsp', 'nb\u00A0sp', 'family 👨\u200D👩'])(
  'a folder named %j is still scanned',
  async (name) => {
    const f = await createFixture();
    try {
      await mkdir(join(f.root, 'ok', name, '.git'), { recursive: true });
      const { repos } = await scanRoots([f.root], 3);
      expect(repos.map((repo) => repo.id)).toContain(`root/ok/${name}`);
    } finally {
      await f.cleanup();
    }
  },
);

test('a root holding a control character is refused', () => {
  expect(() => validateRoots(['/Users/x/ro\nFAKE'])).toThrow(ConfigInvalidError);
});

describe('fixture-based guards', () => {
  let f: Fixture;
  beforeEach(async () => {
    f = await createFixture();
  });
  afterEach(() => f.cleanup());

  test.each([
    ['a relative claudePath', { claudePath: 'claude' }],
    ['a relative PATH entry', { env: { PATH: '.:/bin', HOME: '/h' } }],
    ['an empty PATH entry', { env: { PATH: '/bin:', HOME: '/h' } }],
  ])('doctor fails on %s', async (_, overrides) => {
    const r = await runDoctor(f.ctx(overrides), {});
    expect(r.ok).toBe(false);
    expect(r.text).toContain('duet-reach init --yes');
  });

  test.each([
    'a\nFAKE  on  trusted',
    'tab\there',
    'bell\u0007',
    'nul-ish\u0001',
    'next-line\u0085',
    'line-sep\u2028x',
    'rtl\u202Egnp.exe',
  ])('a folder named %j is never scanned', async (name) => {
    await mkdir(join(f.root, 'odd', name, '.git'), { recursive: true });
    const { repos } = await scanRoots([f.root], 3);
    expect(repos.map((repo) => repo.id).filter((id) => id.includes('odd'))).toEqual([]);
    const r = await runList(f.ctx(), {});
    expect(r.text).not.toContain('FAKE');
  });

  test('only the first 4 KiB of a .git file is read', async () => {
    const dir = join(f.root, 'big');
    await mkdir(dir);
    const filler = 'x'.repeat(5000);
    await writeFile(join(dir, '.git'), `${filler}\ngitdir: /r/.git/worktrees/w\n`);
    const { repos } = await scanRoots([f.root], 3);
    expect(repos.find((repo) => repo.path === dir)?.worktree).toBe(false);
  });
});
