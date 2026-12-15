import { chmod, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { main } from '../../src/cli.js';
import { runInit } from '../../src/commands/init.js';
import type { InitOptions } from '../../src/commands/init.js';
import { createFixture } from './fixture.js';
import type { Fixture } from './fixture.js';

let f: Fixture;
let env: NodeJS.ProcessEnv;
let configFile: string;

async function binDir(name: string, ...binaries: string[]): Promise<string> {
  const dir = join(f.tmp, name);
  await mkdir(dir, { recursive: true });
  for (const bin of binaries) {
    await writeFile(join(dir, bin), '#!/bin/sh\n');
    await chmod(join(dir, bin), 0o755);
  }
  return dir;
}

const init = (opts: Partial<InitOptions> = {}) =>
  runInit({ roots: ['/r'], env, isTTY: false, ...opts });
const savedPath = async () => JSON.parse(await readFile(configFile, 'utf8')) as Record<string, any>;

beforeEach(async () => {
  f = await createFixture();
  const claudeDir = await binDir('claude-bin', 'claude');
  const nodeDir = await binDir('node-bin', 'node');
  env = {
    HOME: f.tmp,
    XDG_CONFIG_HOME: join(f.tmp, 'cfg'),
    PATH: `${claudeDir}:${nodeDir}:/usr/bin:${claudeDir}`,
  };
  configFile = join(f.tmp, 'cfg', 'duet-reach', 'config.json');
});
afterEach(() => f.cleanup());

describe('init', () => {
  test('flags-only init writes config with defaults', async () => {
    const result = await init({ roots: ['~/code', '/r/'] });
    expect(result.ok).toBe(true);
    expect(await savedPath()).toMatchObject({
      roots: [join(homedir(), 'code'), '/r'],
      depth: 3,
      cap: 5,
      capacity: 2,
      waitSeconds: 45,
      env: { HOME: f.tmp },
    });
  });

  test('--depth overrides the default', async () => {
    await init({ depth: 5 });
    expect(await savedPath()).toMatchObject({ depth: 5 });
  });

  test('no roots and no TTY fails asking for --root', async () => {
    const result = await init({ roots: [] });
    expect(result).toMatchObject({ ok: false, data: { error: expect.stringContaining('--root') } });
  });

  test('no roots on a TTY asks, comma-separated', async () => {
    const result = await init({ roots: [], isTTY: true, ask: async () => '/a, /b ,' });
    expect(result.ok).toBe(true);
    expect((await savedPath()).roots).toEqual(['/a', '/b']);
  });

  test('an empty answer on a TTY fails', async () => {
    const result = await init({ roots: [], isTTY: true, ask: async () => '  ' });
    expect(result.ok).toBe(false);
  });

  test('existing config without --yes fails and is kept', async () => {
    await init({ roots: ['/first'] });
    const result = await init({ roots: ['/second'] });
    expect(result).toMatchObject({ ok: false, data: { error: expect.stringContaining('--yes') } });
    expect((await savedPath()).roots).toEqual(['/first']);
  });

  test('existing config with --yes is overwritten', async () => {
    await init({ roots: ['/first'] });
    expect((await init({ roots: ['/second'], yes: true })).ok).toBe(true);
    expect((await savedPath()).roots).toEqual(['/second']);
  });

  test('PATH starts with the claude dir and has no duplicates', async () => {
    await init();
    const dirs = (await savedPath()).env.PATH.split(':') as string[];
    expect(dirs[0]).toBe(join(f.tmp, 'claude-bin'));
    expect(dirs[1]).toBe(join(f.tmp, 'node-bin'));
    expect(new Set(dirs).size).toBe(dirs.length);
    expect(dirs).toContain('/opt/homebrew/bin');
    expect(dirs.at(-1)).toBe('/sbin');
  });

  test('a missing node just leaves its dir out', async () => {
    env.PATH = join(f.tmp, 'claude-bin');
    await init();
    const dirs = (await savedPath()).env.PATH.split(':') as string[];
    expect(dirs).toEqual([join(f.tmp, 'claude-bin'), ...dirs.slice(1)]);
    expect(dirs).not.toContain(join(f.tmp, 'node-bin'));
  });

  test('claudePath keeps the symlink', async () => {
    const real = await binDir('real', 'claude-real');
    const linkDir = join(f.tmp, 'link-bin');
    await mkdir(linkDir);
    await symlink(join(real, 'claude-real'), join(linkDir, 'claude'));
    env.PATH = linkDir;
    await init();
    expect((await savedPath()).claudePath).toBe(join(linkDir, 'claude'));
  });

  test('claude not found fails and writes nothing', async () => {
    env.PATH = '/nonexistent';
    const result = await init();
    expect(result).toMatchObject({ ok: false, data: { error: expect.stringContaining('claude') } });
    await expect(readFile(configFile)).rejects.toThrow();
  });

  test('the one-time steps appear in text and in data', async () => {
    const result = await init();
    const steps = (result.data as { nextSteps: string[] }).nextSteps;
    expect(steps).toHaveLength(2);
    expect(result.text).toContain('claude remote-control');
    expect(result.text).toContain('each repo');
  });

  test('the CLI runs init without a loaded config', async () => {
    const out: string[] = [];
    const code = await main(
      ['init', '--json'],
      async () => Promise.reject(new Error('no ctx')),
      (s) => out.push(s),
    );
    // No --root and stdin is not a TTY under vitest.
    expect(code).toBe(1);
    expect(JSON.parse(out[0] ?? '')).toMatchObject({ error: expect.stringContaining('--root') });
  });
});
