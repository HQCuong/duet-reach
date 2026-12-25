import { chmod, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { main } from '../../src/cli.js';
import { runInit } from '../../src/commands/init.js';
import type { InitOptions } from '../../src/commands/init.js';
import type { Config } from '../../src/config.js';
import { ClaudeNotFoundError, ConfigInvalidError, NoRootsError } from '../../src/errors.js';
import { ASK_SETTINGS, createFixture } from './fixture.js';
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
const readSavedConfig = async () => JSON.parse(await readFile(configFile, 'utf8')) as Config;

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
    expect(await readSavedConfig()).toMatchObject({
      roots: [join(homedir(), 'code'), '/r'],
      depth: 3,
      cap: 5,
      capacity: 2,
      waitSeconds: 45,
      env: { HOME: f.tmp },
    });
  });

  test('a relative root is saved as an absolute path', async () => {
    await init({ roots: ['rel/dir'] });
    expect((await readSavedConfig()).roots).toEqual([resolve('rel/dir')]);
  });

  test('roots with the same folder name are refused and nothing is written', async () => {
    const error = await init({ roots: ['/a/foo', '/b/foo'] }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConfigInvalidError);
    expect((error as Error).message).toMatch(/\/a\/foo.*\/b\/foo/);
    await expect(readFile(configFile)).rejects.toThrow();
  });

  test('--depth overrides the default', async () => {
    await init({ depth: 5 });
    expect(await readSavedConfig()).toMatchObject({ depth: 5 });
  });

  test('no roots and no TTY fails asking for --root', async () => {
    await expect(init({ roots: [] })).rejects.toThrow('--root');
  });

  test('no roots on a TTY asks, comma-separated', async () => {
    const result = await init({ roots: [], isTTY: true, ask: async () => '/a, /b ,' });
    expect(result.ok).toBe(true);
    expect((await readSavedConfig()).roots).toEqual(['/a', '/b']);
  });

  test('an empty answer on a TTY fails', async () => {
    await expect(init({ roots: [], isTTY: true, ask: async () => '  ' })).rejects.toThrow(
      NoRootsError,
    );
  });

  test('existing config without --yes fails and is kept', async () => {
    await init({ roots: ['/first'] });
    await expect(init({ roots: ['/second'] })).rejects.toThrow('--yes');
    expect((await readSavedConfig()).roots).toEqual(['/first']);
  });

  test('existing config with --yes is overwritten', async () => {
    await init({ roots: ['/first'] });
    expect((await init({ roots: ['/second'], yes: true })).ok).toBe(true);
    expect((await readSavedConfig()).roots).toEqual(['/second']);
  });

  test('PATH starts with the claude dir and has no duplicates', async () => {
    await init();
    const dirs = (await readSavedConfig()).env.PATH.split(':');
    expect(dirs).toEqual([
      join(f.tmp, 'claude-bin'),
      join(f.tmp, 'node-bin'),
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/usr/bin',
      '/bin',
      '/usr/sbin',
      '/sbin',
    ]);
  });

  test('a missing node just leaves its dir out', async () => {
    env.PATH = join(f.tmp, 'claude-bin');
    await init();
    const dirs = (await readSavedConfig()).env.PATH.split(':');
    expect(dirs).toEqual([
      join(f.tmp, 'claude-bin'),
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/usr/bin',
      '/bin',
      '/usr/sbin',
      '/sbin',
    ]);
  });

  test('claudePath keeps the symlink', async () => {
    const real = await binDir('real', 'claude-real');
    const linkDir = join(f.tmp, 'link-bin');
    await mkdir(linkDir);
    await symlink(join(real, 'claude-real'), join(linkDir, 'claude'));
    env.PATH = linkDir;
    await init();
    expect((await readSavedConfig()).claudePath).toBe(join(linkDir, 'claude'));
  });

  test('claude not found fails and writes nothing', async () => {
    env.PATH = '/nonexistent';
    await expect(init()).rejects.toThrow(ClaudeNotFoundError);
    await expect(readFile(configFile)).rejects.toThrow();
  });

  test('the one-time steps appear in text and in data', async () => {
    const result = await init();
    const steps = (result.data as { nextSteps: string[] }).nextSteps;
    expect(steps).toHaveLength(2);
    expect(result.text).toContain('claude remote-control');
    expect(result.text).toContain('each repo');
  });

  test('adds the rule that makes Claude Code ask before trust, and says so', async () => {
    const settings = join(f.tmp, '.claude/settings.json');
    await rm(settings);
    const r = await init();
    expect(r.text).toContain(`Added one "ask" rule to ${settings}`);
    expect(r.data).toMatchObject({ askRule: { askRule: 'added' } });
    expect(await readFile(settings, 'utf8')).toBe(ASK_SETTINGS);
  });

  test('still writes the config when the settings file cannot be changed', async () => {
    const settings = join(f.tmp, '.claude/settings.json');
    await writeFile(settings, 'broken');
    const r = await init();
    expect(r.ok).toBe(true);
    expect(r.text).toContain('Nothing was changed');
    expect(await readFile(settings, 'utf8')).toBe('broken');
  });

  test('HOME unset fails with a clear error', async () => {
    delete env.HOME;
    await expect(init()).rejects.toThrow('HOME');
  });

  describe('through the CLI', () => {
    const run = async (argv: string[], isTTY = false) => {
      const out: string[] = [];
      const code = await main(
        argv,
        () => Promise.reject(new Error('no ctx')),
        (s) => out.push(s),
        {
          env,
          isTTY,
        },
      );
      return { code, json: JSON.parse(out[0] ?? '') as unknown };
    };

    test('runs init without a loaded config', async () => {
      const { code, json } = await run(['init', '--root', '/r', '--json']);
      expect(code).toBe(0);
      expect(json).toMatchObject({ configPath: configFile });
    });

    test('without --root and without a TTY asks for --root', async () => {
      const { code, json } = await run(['init', '--json']);
      expect(code).toBe(1);
      expect(json).toMatchObject({ error: expect.stringContaining('--root') });
    });

    test.each(['0', 'abc', '-1'])('rejects --depth %s', async (depth) => {
      const { code, json } = await run(['init', '--root', '/r', '--depth', depth, '--json']);
      expect(code).toBe(1);
      expect(json).toMatchObject({ error: expect.stringContaining('--depth') });
    });
  });
});
