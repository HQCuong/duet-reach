import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { findRepo } from '../../src/commands/find-repo.js';
import { runOff } from '../../src/commands/off.js';
import { runOn } from '../../src/commands/on.js';
import { runStatus } from '../../src/commands/status.js';
import type { Repo } from '../../src/discover.js';
import { findByLink } from '../../src/repo-link.js';
import { createFixture } from './fixture.js';
import type { Fixture } from './fixture.js';

let f: Fixture;

function gitConfig(remotes: Record<string, string>): string {
  return Object.entries(remotes)
    .map(
      ([name, url]) =>
        `[remote "${name}"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/${name}/*\n`,
    )
    .join('');
}

async function setRemotes(repoPath: string, remotes: Record<string, string>): Promise<void> {
  await writeFile(join(repoPath, '.git/config'), `[core]\n\tbare = false\n${gitConfig(remotes)}`);
}

async function addWorktree(rel: string): Promise<string> {
  const dir = join(f.root, rel);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, '.git'), `gitdir: ${f.appPath}/.git/worktrees/${rel}\n`);
  return dir;
}

beforeEach(async () => {
  f = await createFixture();
  f.connectOnStart();
  await setRemotes(f.appPath, { origin: 'git@github.com:Team/App.git' });
  await setRemotes(f.webPath, {
    origin: 'https://github.com/me/web-fork.git',
    upstream: 'https://github.com/org/web',
  });
});
afterEach(() => f.cleanup());

describe('repo links', () => {
  test('a PR link finds the repo whose remote matches, ignoring case', async () => {
    const repo = await findRepo(f.ctx(), 'https://github.com/team/app/pull/7');
    expect(repo.id).toBe('root/team/app');
  });

  test('any remote matches, so a fork is found by its upstream', async () => {
    expect((await findRepo(f.ctx(), 'https://github.com/org/web/issues/3')).id).toBe('root/x/web');
    expect((await findRepo(f.ctx(), 'git@github.com:me/web-fork.git')).id).toBe('root/x/web');
  });

  test('worktrees never match a link, even with a readable remote', async () => {
    const worktree = join(f.tmp, 'wt');
    await mkdir(join(worktree, '.git'), { recursive: true });
    await setRemotes(worktree, { origin: 'https://github.com/team/app' });
    const repos: Repo[] = [{ id: 'root/wt', path: worktree, root: f.root, worktree: true }];
    await expect(findByLink('https://github.com/team/app', repos)).rejects.toThrow(
      'No repo under your roots has github.com/team/app as a remote.',
    );
  });

  test('no match names the repo and points to list', async () => {
    await expect(findRepo(f.ctx(), 'https://github.com/nobody/nothing')).rejects.toThrow(
      'No repo under your roots has github.com/nobody/nothing as a remote. Run "duet-reach list" to see available ids.',
    );
  });

  test('two clones of the same repo are ambiguous', async () => {
    await setRemotes(join(f.root, 'y/web'), { origin: 'https://github.com/org/web' });
    await expect(findRepo(f.ctx(), 'https://github.com/org/web')).rejects.toThrow(
      'matches several repos: root/x/web, root/y/web',
    );
  });

  test('an ambiguous link never echoes credentials', async () => {
    await setRemotes(join(f.root, 'y/web'), { origin: 'https://github.com/org/web' });
    const link = 'https://x-access-token:SECRET@github.com/org/web/pull/1';
    const error = await findRepo(f.ctx(), link).catch((e: Error) => e);
    expect(String(error)).toContain('"github.com/org/web" matches several repos');
    expect(String(error)).not.toMatch(/secret/i);
  });

  test('an unmatched malformed link never echoes part of its password', async () => {
    const error = await findRepo(f.ctx(), 'https://u:to/SECRET@github.com/x/y').catch(
      (e: Error) => e,
    );
    expect(String(error)).toContain('a remote matching that link');
    expect(String(error)).not.toMatch(/secret/i);
  });

  test('a repo without a readable config is skipped', async () => {
    const config = join(f.root, 'y/web/.git/config');
    await rm(config, { force: true });
    execFileSync('mkfifo', [config]);
    expect((await findRepo(f.ctx(), 'https://github.com/org/web')).id).toBe('root/x/web');
  });

  test('an unparseable link never echoes what it was given', async () => {
    await expect(findRepo(f.ctx(), 'https://user:secret@github.com/only')).rejects.toThrow(
      'No repo under your roots has a remote matching that link.',
    );
    await expect(findRepo(f.ctx(), 'https://user:secret@github.com/only')).rejects.not.toThrow(
      'secret',
    );
  });

  test('an exact id that looks like a link is still an id', async () => {
    const ghq = join(f.tmp, 'github.com');
    await mkdir(join(ghq, 'o/r/.git'), { recursive: true });
    const repo = await findRepo(f.ctx({ roots: [f.root, ghq] }), 'github.com/o/r');
    expect(repo).toEqual({
      id: 'github.com/o/r',
      path: join(ghq, 'o/r'),
      root: ghq,
      worktree: false,
    });
    const off = await runOff(f.ctx({ roots: [f.root, ghq] }), { id: 'github.com/o/r' });
    expect(off.data).toEqual({ id: 'github.com/o/r', wasRunning: false });
  });

  test('on, status and off accept a link', async () => {
    await f.trust(f.appPath);
    const link = 'https://github.com/team/app/pull/7';
    const on = await runOn(f.ctx(), { id: link });
    expect(on.data).toMatchObject({ id: 'root/team/app', state: 'on' });
    const status = await runStatus(f.ctx(), { id: link });
    expect(status.data).toMatchObject({ servers: [{ id: 'root/team/app', state: 'on' }] });
    const off = await runOff(f.ctx(), { id: link });
    expect(off.data).toEqual({ id: 'root/team/app', wasRunning: true });
    const again = await runOff(f.ctx(), { id: link });
    expect(again.data).toEqual({ id: 'root/team/app', wasRunning: false });
  });

  test('owner/name finds the repo by its GitHub remote, ignoring case', async () => {
    expect((await findRepo(f.ctx(), 'Me/Web-Fork')).id).toBe('root/x/web');
    expect((await findRepo(f.ctx(), 'org/web')).id).toBe('root/x/web');
  });

  test('an id wins over the same owner/name on GitHub', async () => {
    await setRemotes(f.webPath, { origin: 'https://github.com/team/app' });
    await setRemotes(f.appPath, { origin: 'https://github.com/other/thing' });
    expect((await findRepo(f.ctx(), 'team/app')).id).toBe('root/team/app');
  });

  test('owner/name matches GitHub remotes only', async () => {
    await setRemotes(f.webPath, { origin: 'https://gitlab.com/org/web' });
    await expect(findRepo(f.ctx(), 'org/web')).rejects.toThrow('No repo matches "org/web"');
  });

  test('owner/name with two clones is ambiguous', async () => {
    await setRemotes(join(f.root, 'y/web'), { origin: 'https://github.com/org/web' });
    await expect(findRepo(f.ctx(), 'org/web')).rejects.toThrow(
      'matches several repos: root/x/web, root/y/web',
    );
  });

  test('a relative path is never read as owner/name', async () => {
    await setRemotes(f.webPath, { origin: 'git@github.com:../web2.git' });
    await expect(findRepo(f.ctx(), '../web2')).rejects.toThrow('No repo matches "../web2"');
  });

  test('off accepts owner/name', async () => {
    await runOn(f.ctx(), { id: 'org/web' });
    const off = await runOff(f.ctx(), { id: 'org/web' });
    expect(off.data).toEqual({ id: 'root/x/web', wasRunning: true });
    await expect(runOff(f.ctx(), { id: 'org/nope' })).rejects.toThrow('No repo matches');
  });

  test('status with an unmatched link fails with the error', async () => {
    await expect(runStatus(f.ctx(), { id: 'https://github.com/nobody/x' })).rejects.toThrow(
      'No repo under your roots has github.com/nobody/x as a remote.',
    );
  });
});
