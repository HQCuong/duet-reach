import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { main } from '../../src/cli.js';
import { runOn } from '../../src/commands/on.js';
import { createFixture } from '../commands/fixture.js';
import type { Fixture } from '../commands/fixture.js';

let f: Fixture;
beforeEach(async () => {
  f = await createFixture();
  f.connectOnStart();
});
afterEach(() => f.cleanup());

const changes = () => f.fake.calls.filter((call) => /^(start|stop):/.test(call));

async function exitOf(...argv: string[]): Promise<number> {
  return main(
    argv,
    async () => f.ctx(),
    () => undefined,
  );
}

describe('only ids and links are accepted, never paths or flags', () => {
  const hostile = (fx: Fixture) => [
    fx.appPath,
    'root/team/app/../app',
    '../app',
    './app',
    '~/app',
    '.',
    '/',
    'app --dangerously-skip-permissions',
    'root/team/app\n--dangerously-skip-permissions',
  ];

  test.each(['on', 'off', 'status'])('%s refuses every path-like query', async (command) => {
    for (const query of hostile(f)) {
      expect(await exitOf(command, query)).toBe(1);
    }
    expect(changes()).toEqual([]);
  });

  test.each([
    ['on', '--', '--dangerously-skip-permissions'],
    ['on', 'app', '--dangerously-skip-permissions'],
    ['on', 'app', '--permission-mode', 'bypassPermissions'],
    ['on', '--root', '/', 'app'],
    ['off', '--all', 'app'],
  ])('rejects stray flags: %s %s %s', async (...argv) => {
    expect(await exitOf(...argv)).toBe(1);
    expect(changes()).toEqual([]);
  });
});

describe('the server argv is fixed whatever the folder is called', () => {
  test.each(['--dangerously-skip-permissions', 'a b', '$(id)', ';touch x', '`id`', "it's"])(
    'folder %j',
    async (name) => {
      await mkdir(join(f.root, 'odd', name, '.git'), { recursive: true });
      const id = `root/odd/${name}`;
      await f.trust(join(f.root, 'odd', name));
      const r = await runOn(f.ctx(), { id });
      expect(r.ok).toBe(true);
      const [spec] = [...f.fake.services.values()];
      expect(spec?.argv).toEqual([
        f.claudePath,
        'remote-control',
        '--name',
        id,
        '--spawn',
        'same-dir',
        '--capacity',
        '2',
      ]);
      expect(spec?.cwd).toBe(join(f.root, 'odd', name));
    },
  );
});

describe('only labels this tool manages are ever stopped', () => {
  test.each(['com.apple.Finder', 'dev.duetreach.x.12345678', 'gui/501/com.apple.Finder'])(
    'off %j touches nothing',
    async (query) => {
      expect(await exitOf('off', query)).toBe(1);
      expect(changes()).toEqual([]);
    },
  );

  test('every label started or stopped has the tool prefix', async () => {
    await exitOf('on', 'app');
    await exitOf('off', 'app');
    await exitOf('on', 'root/x/web');
    await exitOf('off', '--all');
    expect(changes().length).toBeGreaterThan(0);
    for (const call of changes()) {
      expect(call).toMatch(/^(start|stop):dev\.duetreach\.[a-z0-9-]*\.[0-9a-f]{8}$/);
    }
  });
});
