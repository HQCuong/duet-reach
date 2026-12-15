import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { defaultConfig, loadConfig, saveConfig } from '../src/config.js';
import { ConfigMissingError } from '../src/errors.js';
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

  test('loadConfig on missing file throws ConfigMissingError', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'duet-')), 'none.json');
    await expect(loadConfig(path)).rejects.toBeInstanceOf(ConfigMissingError);
  });

  test('loadConfig rethrows other read errors', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'duet-'));
    await expect(loadConfig(dir)).rejects.not.toBeInstanceOf(ConfigMissingError);
  });
});
