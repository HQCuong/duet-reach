import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { findRepo } from '../../src/commands/find-repo.js';
import { runOff } from '../../src/commands/off.js';
import { runOn } from '../../src/commands/on.js';
import { runStatus } from '../../src/commands/status.js';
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

  test('worktrees never match a link; the main checkout does', async () => {
    await addWorktree('team/app-wt');
    expect((await findRepo(f.ctx(), 'https://github.com/team/app')).id).toBe('root/team/app');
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

  test('a repo without a readable config is skipped', async () => {
    const config = join(f.root, 'y/web/.git/config');
    await rm(config, { force: true });
    execFileSync('mkfifo', [config]);
    expect((await findRepo(f.ctx(), 'https://github.com/team/app')).id).toBe('root/team/app');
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
  });
});
