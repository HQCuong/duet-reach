import { readFile, writeFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { main } from '../../src/cli.js';
import { ConfigMissingError } from '../../src/errors.js';
import { createFixture } from './fixture.js';
import type { Fixture } from './fixture.js';

let f: Fixture;
let out: string[];
const print = (s: string) => out.push(s);
const run = (...argv: string[]) => main(argv, async () => f.ctx(), print);
const json = () => JSON.parse(out.join('\n')) as unknown;

beforeEach(async () => {
  f = await createFixture();
  out = [];
});
afterEach(() => f.cleanup());

describe('cli', () => {
  test('--json prints parseable JSON and exit 0 on success', async () => {
    expect(await run('list', '--json')).toBe(0);
    expect(json()).toMatchObject({ repos: expect.any(Array) });
  });

  test('status --json wraps rows in servers', async () => {
    expect(await run('status', '--json')).toBe(0);
    expect(json()).toEqual({ servers: [] });
  });

  test('--json prints parseable JSON and exit code 1 on failure', async () => {
    expect(await run('on', 'nope', '--json')).toBe(1);
    expect(json()).toEqual({ error: expect.stringContaining('nope') });
  });

  test('--json for a refused on carries error and checks', async () => {
    await writeFile(f.claudeJsonPath, JSON.stringify({ projects: {} }));
    expect(await run('on', 'app', '--json')).toBe(1);
    expect(json()).toMatchObject({
      error: expect.stringContaining('not trusted yet'),
      checks: expect.any(Array),
    });
  });

  test('an unexpected error becomes a failure result', async () => {
    const code = await main(
      ['status', '--json'],
      async () => {
        throw new Error('disk on fire');
      },
      print,
    );
    expect(code).toBe(1);
    expect(json()).toEqual({ error: expect.stringContaining('disk on fire') });
  });

  test('missing config is reported with exit 1', async () => {
    const code = await main(
      ['doctor'],
      async () => {
        throw new ConfigMissingError('/x/config.json');
      },
      print,
    );
    expect(code).toBe(1);
    expect(out.join('\n')).toContain('/x/config.json');
  });

  test.each([
    [['bogus']],
    [['on']],
    [['on', 'a', 'b']],
    [['off']],
    [['off', 'app', '--all']],
    [['list', 'a', 'b']],
    [['list', '--trusted', '--untrusted']],
    [['on', 'app', '--on']],
    [['rule', 'extra']],
    [['rule', '--entry', '']],
    [['list', '--entry', 'x']],
    [['doctor', 'extra']],
    [['status', '--all']],
    [['list', '--root', '/x']],
    [['on', 'app', '--yes']],
    [['status', '--nope']],
  ])('usage error: %j', async (argv) => {
    const buildCtx = vi.fn(async () => f.ctx());
    expect(await main(argv, buildCtx, print)).toBe(1);
    expect(buildCtx).not.toHaveBeenCalled();
  });

  test.each(['constructor', '__proto__', 'toString'])(
    'inherited name %s is an unknown command',
    async (name) => {
      const buildCtx = vi.fn(async () => f.ctx());
      expect(await main([name], buildCtx, print)).toBe(1);
      expect(out.join('\n')).toContain(`Unknown command: ${name}`);
      expect(buildCtx).not.toHaveBeenCalled();
    },
  );

  test('list passes text and filters through', async () => {
    expect(await run('list', 'web', '--untrusted', '--json')).toBe(0);
    expect(json()).toMatchObject({ repos: [{ id: 'root/y/web' }] });
  });

  test('a mistyped command suggests the closest one', async () => {
    expect(await run('lst')).toBe(1);
    expect(out.join('\n')).toContain('Unknown command: lst. Did you mean "list"?');
  });

  test('an unrelated command gets no suggestion', async () => {
    expect(await run('bogus')).toBe(1);
    expect(out.join('\n')).not.toContain('Did you mean');
  });

  test.each(['--version', '-v'])('%s prints the package version with exit 0', async (flag) => {
    const { version } = JSON.parse(
      await readFile(new URL('../../package.json', import.meta.url), 'utf8'),
    ) as { version: string };
    const buildCtx = vi.fn(async () => f.ctx());
    expect(await main([flag], buildCtx, print)).toBe(0);
    expect(out).toEqual([version]);
    out = [];
    expect(await main([flag, '--json'], buildCtx, print)).toBe(0);
    expect(json()).toEqual({ version });
    expect(buildCtx).not.toHaveBeenCalled();
  });

  test('rule prints the Duet rule for the default entry session', async () => {
    const buildCtx = vi.fn(async () => f.ctx());
    expect(await main(['rule'], buildCtx, print)).toBe(0);
    expect(out.join('\n')).toBe(
      [
        'For any task that needs code from my repos (reading or changing it), don\'t guess: ask "duet-entry" to run `duet-reach on <GitHub link or repo name> --json`, then send the task to the sessionUrl it returns.',
        'For files or tools on my Mac, ask "duet-entry" to do the job. Ask me before anything that installs, upgrades, deletes or restarts a tool.',
        'If the cap is reached, tell me which idle repo it suggests turning off (or that none is idle), and run its suggestion only after my OK.',
        'If duet-entry is not connected, its session may have dropped: a message cannot reach it. Tell me to run `duet-reach reconnect` in a terminal on my Mac, and wait for my reply. If that does not help, I say to go on without it, or the command fails otherwise, tell me why in one line and use a cloud session, but only for repo work: for files or tools, stop.',
        'When I confirm the task is done, ask duet-entry to run `duet-reach off <id>`.',
      ].join('\n'),
    );
    expect(buildCtx).not.toHaveBeenCalled();
  });

  test('rule --entry names another entry session, and --json wraps it', async () => {
    expect(await run('rule', '--entry', 'front-desk', '--json')).toBe(0);
    const { rule } = json() as { rule: string };
    expect(rule).toContain('ask "front-desk" to run `duet-reach on');
    expect(rule).not.toContain('duet-entry');
  });

  test('--help prints usage with exit 0', async () => {
    const buildCtx = vi.fn(async () => f.ctx());
    expect(await main(['--help'], buildCtx, print)).toBe(0);
    expect(out.join('\n')).toContain('Usage');
    expect(buildCtx).not.toHaveBeenCalled();
  });
});
