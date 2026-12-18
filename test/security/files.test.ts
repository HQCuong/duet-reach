import { chmod, mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { LaunchdBackend } from '../../src/backend/launchd.js';
import { saveConfig, defaultConfig } from '../../src/config.js';
import { ensurePrivateDir, tightenExisting, writePrivateFile } from '../../src/private-fs.js';
import type { Runner } from '../../src/runner.js';
import { writeSidecar } from '../../src/sidecar.js';
import { plistDir, servicesDir } from '../../src/state-layout.js';

const OK_RUNNER: Runner = { run: async () => ({ code: 0, stdout: '', stderr: '' }) };
const SPEC = {
  label: 'dev.duetreach.a.12345678',
  cwd: '/r',
  argv: ['/c'],
  env: { PATH: '/bin', HOME: '/h' },
  logPath: '/l.log',
};

let tmp: string;
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'duet-files-'));
});
afterEach(() => rm(tmp, { recursive: true, force: true }));

const modeOf = async (path: string) => (await stat(path)).mode & 0o777;

// Every writer, run once on fresh paths and once over paths an older version left open.
const WRITERS: [string, (state: string) => Promise<string[]>][] = [
  [
    'plist',
    async (state) => {
      await new LaunchdBackend(OK_RUNNER, plistDir(state), 501).start(SPEC);
      return [plistDir(state), join(plistDir(state), `${SPEC.label}.plist`)];
    },
  ],
  [
    'sidecar',
    async (state) => {
      await writeSidecar(state, SPEC.label, { id: 'a', path: '/r' });
      return [servicesDir(state), join(servicesDir(state), `${SPEC.label}.json`)];
    },
  ],
  [
    'config',
    async (state) => {
      const file = join(state, 'conf', 'config.json');
      await saveConfig(defaultConfig({ roots: ['/r'], claudePath: '/c' }), file);
      return [join(state, 'conf'), file];
    },
  ],
];

describe('state files are owner-only', () => {
  test.each(WRITERS)('%s on fresh paths', async (_, write) => {
    const [dir, file] = await write(join(tmp, 'state'));
    expect(await modeOf(dir!)).toBe(0o700);
    expect(await modeOf(file!)).toBe(0o600);
  });

  test.each(WRITERS)('%s over paths an older version left open', async (_, write) => {
    const [dir, file] = await write(join(tmp, 'state'));
    await chmod(dir!, 0o755);
    await chmod(file!, 0o644);
    await write(join(tmp, 'state'));
    expect(await modeOf(dir!)).toBe(0o700);
    expect(await modeOf(file!)).toBe(0o600);
  });

  test('a permissive umask does not loosen anything', async () => {
    const previous = process.umask(0);
    try {
      await ensurePrivateDir(join(tmp, 'd'));
      await writePrivateFile(join(tmp, 'd', 'f'), 'x');
    } finally {
      process.umask(previous);
    }
    expect(await modeOf(join(tmp, 'd'))).toBe(0o700);
    expect(await modeOf(join(tmp, 'd', 'f'))).toBe(0o600);
  });
});

describe('tightenExisting', () => {
  test('closes every state folder and the config older versions created', async () => {
    const state = join(tmp, 'state');
    const dirs = ['', 'plists', 'logs', 'services'].map((d) => join(state, d));
    for (const dir of dirs) await mkdir(dir, { recursive: true, mode: 0o755 });
    await mkdir(join(tmp, 'conf'), { mode: 0o755 });
    await writeFile(join(tmp, 'conf', 'config.json'), '{}', { mode: 0o644 });
    await tightenExisting(state, join(tmp, 'conf', 'config.json'));
    for (const dir of [...dirs, join(tmp, 'conf')]) expect(await modeOf(dir)).toBe(0o700);
    expect(await modeOf(join(tmp, 'conf', 'config.json'))).toBe(0o600);
  });

  test('leaves the parent folders alone', async () => {
    await mkdir(join(tmp, 'xdg', 'duet-reach'), { recursive: true });
    await chmod(join(tmp, 'xdg'), 0o755);
    await tightenExisting(join(tmp, 'xdg', 'duet-reach'), join(tmp, 'xdg', 'c', 'config.json'));
    expect(await modeOf(join(tmp, 'xdg'))).toBe(0o755);
  });

  test('never throws', async () => {
    await expect(
      tightenExisting('/nonexistent/x', '/nonexistent/c/config.json'),
    ).resolves.toBeUndefined();
    if (process.getuid?.() === 0) return;
    await expect(tightenExisting('/var/root', '/System/Library/x.json')).resolves.toBeUndefined();
  });
});

test('nothing under the state folder is readable by others after writes', async () => {
  const state = join(tmp, 'state');
  for (const [, write] of WRITERS) await write(state);
  const walk = async (dir: string): Promise<string[]> => {
    const entries = await readdir(dir, { withFileTypes: true });
    const nested = await Promise.all(
      entries.map((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])),
    );
    return [dir, ...nested.flat()];
  };
  for (const path of await walk(state)) {
    if (path === state) continue;
    expect({ path, other: (await modeOf(path)) & 0o077 }).toEqual({ path, other: 0 });
  }
});
