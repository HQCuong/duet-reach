import { mkdtemp, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { defaultConfig, loadConfig, saveConfig } from '../src/config.js';
import { ConfigInvalidError, ConfigMissingError } from '../src/errors.js';
import { configPath, expandHome, stateDir } from '../src/paths.js';

describe('paths', () => {
  test('expandHome expands ~ and strips trailing slash', () => {
    expect(expandHome('~/acme/', '/Users/x')).toBe('/Users/x/acme');
  });

  test('configPath honours XDG_CONFIG_HOME', () => {
    expect(configPath({ XDG_CONFIG_HOME: '/tmp/c', HOME: '/h' })).toBe(
      '/tmp/c/duet-reach/config.json',
    );
    expect(configPath({ HOME: '/h' })).toBe('/h/.config/duet-reach/config.json');
  });

  test('stateDir honours XDG_STATE_HOME', () => {
    expect(stateDir({ HOME: '/h' })).toBe('/h/.local/state/duet-reach');
    expect(stateDir({ XDG_STATE_HOME: '/s', HOME: '/h' })).toBe('/s/duet-reach');
  });
});

describe('config', () => {
  test('defaultConfig fills spec defaults', () => {
    expect(defaultConfig({ roots: ['/r'], claudePath: '/c' })).toMatchObject({
      version: 1,
      depth: 3,
      cap: 5,
      capacity: 2,
      waitSeconds: 45,
    });
  });

  test('save then load round-trips; roots normalised via expandHome on load', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'duet-')), 'nested', 'config.json');
    const cfg = defaultConfig({ roots: ['~/a/'], claudePath: '/c' });
    await saveConfig(cfg, path);
    const loaded = await loadConfig(path);
    expect(loaded.roots).toEqual([`${process.env.HOME}/a`]);
    expect({ ...loaded, roots: cfg.roots }).toEqual(cfg);
  });

  test('saveConfig makes the file and its folder owner-only', async () => {
    const dir = join(await mkdtemp(join(tmpdir(), 'duet-')), 'nested');
    await saveConfig(defaultConfig({ roots: ['/r'], claudePath: '/c' }), join(dir, 'config.json'));
    expect((await stat(dir)).mode & 0o777).toBe(0o700);
    expect((await stat(join(dir, 'config.json'))).mode & 0o777).toBe(0o600);
  });

  test('loadConfig rejects a relative claudePath or PATH entry', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'duet-')), 'config.json');
    const env = { PATH: '/usr/bin', HOME: '/h' };
    await writeFile(path, JSON.stringify({ roots: ['/r'], claudePath: 'claude', env }));
    await expect(loadConfig(path)).rejects.toThrow('claudePath must be an absolute path');
    const relEnv = { PATH: '.:/usr/bin', HOME: '/h' };
    await writeFile(path, JSON.stringify({ roots: ['/r'], claudePath: '/c', env: relEnv }));
    await expect(loadConfig(path)).rejects.toThrow('env.PATH entry must be an absolute path');
  });

  test('loadConfig on missing file throws ConfigMissingError', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'duet-')), 'none.json');
    await expect(loadConfig(path)).rejects.toBeInstanceOf(ConfigMissingError);
  });

  test('loadConfig rethrows other read errors', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'duet-'));
    await expect(loadConfig(dir)).rejects.not.toBeInstanceOf(ConfigMissingError);
  });
});

describe('config validation', () => {
  async function load(content: string): Promise<unknown> {
    const path = join(await mkdtemp(join(tmpdir(), 'duet-')), 'config.json');
    await writeFile(path, content);
    return loadConfig(path);
  }
  const withRoots = (roots: unknown) => load(JSON.stringify({ roots, claudePath: '/c' }));

  test('rejects a relative root', async () => {
    await expect(withRoots(['rel/dir'])).rejects.toThrow(ConfigInvalidError);
    await expect(withRoots(['rel/dir'])).rejects.toThrow('rel/dir');
  });

  test.each([['/a'], [[1]], [{}], [null]])('rejects roots %j', async (roots) => {
    await expect(withRoots(roots)).rejects.toThrow(ConfigInvalidError);
  });

  test('rejects two roots with the same folder name, naming both', async () => {
    const error = await withRoots(['/a/foo', '~/b/foo/']).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConfigInvalidError);
    expect((error as Error).message).toContain('/a/foo');
    expect((error as Error).message).toContain(`${process.env.HOME}/b/foo`);
  });

  test('the same root listed twice is not a collision', async () => {
    await expect(withRoots(['/a/foo', '/a/foo/'])).resolves.toBeDefined();
  });

  test('rejects malformed JSON', async () => {
    await expect(load('{ nope')).rejects.toThrow(ConfigInvalidError);
  });
});
