import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { main } from '../../src/cli.js';
import { runDoctor } from '../../src/commands/doctor.js';
import { runList } from '../../src/commands/list.js';
import { runOn } from '../../src/commands/on.js';
import { runTrust, runTrustConfirm } from '../../src/commands/trust.js';
import { createFixture } from './fixture.js';
import type { Fixture } from './fixture.js';

let f: Fixture;
let webPath: string;
beforeEach(async () => {
  f = await createFixture();
  f.connectOnStart();
  webPath = join(f.root, 'y/web');
  await writeFile(join(webPath, '.git/config'), '[remote "origin"]\n\turl = git@github.com:a/b\n');
  const projects = { [f.appPath]: { hasTrustDialogAccepted: true, keep: 1 } };
  await writeFile(f.claudeJsonPath, JSON.stringify({ projects }, null, 2));
});
afterEach(() => f.cleanup());

const saved = () => readFile(f.claudeJsonPath, 'utf8');
const id = 'root/y/web';

async function shownCode(): Promise<string> {
  const { confirm } = (await runTrust(f.ctx(), { id })).data as { confirm: string };
  expect(confirm).toMatch(/^duet-reach trust-confirm root\/y\/web [0-9a-f]{32}$/);
  return confirm.split(' ').at(-1) ?? '';
}

describe('trust', () => {
  test('only shows, and writes nothing', async () => {
    const before = await saved();
    const r = await runTrust(f.ctx(), { id });
    expect(r).toMatchObject({
      ok: true,
      data: { id, path: webPath, trusted: false, origin: 'github.com/a/b', findings: [] },
    });
    expect(r.text).toContain('Nothing was changed');
    expect(r.text).toContain('Only after the user says yes');
    expect(await saved()).toBe(before);
  });

  test('confirm with the shown code trusts that repo only, and on then works', async () => {
    const code = await shownCode();
    expect(await runTrustConfirm(f.ctx(), { id, code })).toMatchObject({
      ok: true,
      data: { trusted: true, changed: true },
    });
    expect(JSON.parse(await saved())).toEqual({
      projects: {
        [f.appPath]: { hasTrustDialogAccepted: true, keep: 1 },
        [webPath]: { hasTrustDialogAccepted: true },
      },
    });
    expect((await runOn(f.ctx(), { id })).ok).toBe(true);
    expect((await runTrust(f.ctx(), { id })).data).toMatchObject({ trusted: true, changed: false });
  });

  test('refuses and shows again when the repo changed since', async () => {
    const code = await shownCode();
    const before = await saved();
    await writeFile(join(webPath, '.mcp.json'), '{"mcpServers":{"x":{"command":"new"}}}');
    const r = await runTrustConfirm(f.ctx(), { id, code });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('command: new');
    expect(r.data).toMatchObject({
      error: expect.stringContaining('Show the user again'),
      confirm: expect.not.stringContaining(code),
    });
    expect(await saved()).toBe(before);
  });

  test('a missing code, a wrong one, or one from another repo changes nothing', async () => {
    const before = await saved();
    const code = await shownCode();
    await expect(runTrustConfirm(f.ctx(), { id })).rejects.toThrow('needs the code');
    for (const wrong of ['', 'yes', '*', code.slice(0, 8)]) {
      expect((await runTrustConfirm(f.ctx(), { id, code: wrong })).ok).toBe(false);
    }
    expect((await runTrustConfirm(f.ctx(), { id: 'root/x/web', code })).ok).toBe(false);
    expect(await saved()).toBe(before);
  });

  test('refuses to confirm while Claude Code is not set to ask first', async () => {
    const code = await shownCode();
    const before = await saved();
    const settings = join(f.tmp, '.claude/settings.json');
    for (const text of [undefined, '{}', '{"permissions":{"ask":["Bash(rm *)"]}}', 'broken']) {
      await rm(settings, { force: true });
      if (text !== undefined) await writeFile(settings, text);
      const r = await runTrustConfirm(f.ctx(), { id, code });
      expect(r.ok).toBe(false);
      expect(r.text).toContain('duet-reach protect');
    }
    expect(await saved()).toBe(before);
  });

  test('gives no code when something could not be checked', async () => {
    await writeFile(join(webPath, '.mcp.json'), 'not json');
    const r = await runTrust(f.ctx(), { id });
    expect((r.data as { confirm?: string }).confirm).toBeUndefined();
    expect(r.text).toContain('Could not check: .mcp.json');
    expect(r.text).not.toContain('Nothing in it starts by itself');
  });

  test.each(['web', '*', '--all', 'root', 'root/y', '.', '..', '~', ''])(
    'does not accept %j as a repo',
    async (query) => {
      await expect(runTrust(f.ctx(), { id: query })).rejects.toThrow();
    },
  );

  test('refuses a repo that holds the home folder', async () => {
    const home = join(webPath, 'me');
    await mkdir(home);
    const ctx = { ...f.ctx(), claudeJsonPath: join(home, '.claude.json') };
    await writeFile(ctx.claudeJsonPath, '{}');
    await expect(runTrust(ctx, { id })).rejects.toThrow('home folder');
    const atHome = { ...ctx, claudeJsonPath: join(webPath, '.claude.json') };
    await expect(runTrustConfirm(atHome, { id, code: 'x' })).rejects.toThrow('home folder');
  });
});

describe('worktrees', () => {
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      cwd: f.root,
      stdio: 'ignore',
    });
  beforeEach(async () => {
    await rm(join(f.appPath, '.git'), { recursive: true });
    git('init', f.appPath);
    git('-C', f.appPath, 'commit', '--allow-empty', '-m', 'x');
    git('-C', f.appPath, 'worktree', 'add', join(f.root, 'wt'));
  });

  test('a worktree of a trusted repo is trusted, listed so and can be turned on', async () => {
    const { repos } = (await runList(f.ctx(), {})).data as {
      repos: { id: string; trusted: boolean }[];
    };
    expect(repos.find((repo) => repo.id === 'root/wt')?.trusted).toBe(true);
    expect((await runOn(f.ctx(), { id: 'root/wt' })).ok).toBe(true);
  });

  test('a worktree of an untrusted repo names that repo and cannot be trusted by itself', async () => {
    await writeFile(f.claudeJsonPath, JSON.stringify({ projects: {} }, null, 2));
    const r = await runOn(f.ctx(), { id: 'root/wt' });
    expect(r.text).toContain(`uses the trust of ${f.appPath}`);
    const doctor = await runDoctor(f.ctx(), {});
    expect(doctor.text).toContain('3 of 4 repos still need the trust prompt');
    expect(doctor.text).not.toContain('root/wt');
    await expect(runTrust(f.ctx(), { id: 'root/wt' })).rejects.toThrow('worktree');
  });

  test('a git folder kept elsewhere is refused', async () => {
    const dir = join(f.root, 'sep');
    git('init', '--separate-git-dir', join(dirname(f.root), 'store'), dir);
    await expect(runTrust(f.ctx(), { id: 'root/sep' })).rejects.toThrow('another folder');
  });
});

test('on never writes trust', async () => {
  const before = await saved();
  expect((await runOn(f.ctx(), { id })).ok).toBe(false);
  expect(await saved()).toBe(before);
});

describe('from the command line', () => {
  const run = async (...argv: string[]) => {
    const out: string[] = [];
    const code = await main(
      [...argv, '--json'],
      async () => f.ctx(),
      (line) => out.push(line),
    );
    return { code, data: JSON.parse(out.join('')) as Record<string, unknown> };
  };

  test('shows, then confirms with the printed command, for an id with a space', async () => {
    await mkdir(join(f.root, 'my app/.git'), { recursive: true });
    await writeFile(join(f.root, 'my app/.git/config'), '');
    const { code, data } = await run('trust', 'my app');
    expect(code).toBe(0);
    expect(data.confirm).toMatch(/^duet-reach trust-confirm 'root\/my app' [0-9a-f]{32}$/);
    const shown = String(data.confirm).split(' ').at(-1) ?? '';
    expect((await run('trust-confirm', 'root/my app', shown)).data).toMatchObject({
      changed: true,
    });
  });

  test.each([
    [['trust']],
    [['trust', 'a', 'b']],
    [['trust', id, '--all']],
    [['trust-confirm']],
    [['trust-confirm', id]],
    [['trust-confirm', id, 'x', 'y']],
    [['trust-confirm', id, '--yes']],
  ])('refuses %j and changes nothing', async (argv) => {
    const before = await saved();
    const { code, data } = await run(...argv);
    expect(code).toBe(1);
    expect(data.error).toEqual(expect.any(String));
    expect(await saved()).toBe(before);
  });
});
