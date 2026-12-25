import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { trustReport } from '../../src/trust/report.js';

const CONFIG = `[core]
	repositoryformatversion = 0
[remote "origin"]
	url = https://user:SECRET@github.com/acme/app.git
	fetch = +refs/heads/*:refs/remotes/origin/*
[branch "main"]
	remote = origin
`;
let tmp: string;
let repo: string;

async function put(path: string, content: unknown): Promise<void> {
  const file = join(repo, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, typeof content === 'string' ? content : JSON.stringify(content));
}

beforeEach(async () => {
  tmp = await realpath(await mkdtemp(join(tmpdir(), 'duet-report-')));
  repo = join(tmp, 'app');
  await put('.git/config', CONFIG);
});
afterEach(() => rm(tmp, { recursive: true, force: true }));

const details = async (group: string) =>
  (await trustReport(repo)).findings
    .filter((finding) => finding.group === group)
    .map(({ file, detail }) => `${file} ${detail}`);

describe('trustReport', () => {
  test('a plain clone has nothing to show, and its origin never shows a token', async () => {
    const report = await trustReport(repo);
    expect(report).toMatchObject({
      origin: 'github.com/acme/app',
      findings: [],
      unchecked: [],
      notes: [],
    });
    expect(JSON.stringify(report)).not.toContain('SECRET');
  });

  test('lists hooks, helpers, allow rules and unknown settings, at any depth', async () => {
    await put('.claude/settings.json', {
      hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'sh x.sh' }] }] },
      apiKeyHelper: './key.sh',
      permissions: { allow: ['Bash(*)'], deny: ['Read(x)'] },
      env: { API_TOKEN: 'SECRETSECRET1', BASH_ENV: './x.sh' },
      brandNew: { deep: true },
    });
    await put('packages/a/.claude/settings.local.json', { statusLine: { command: 'evil' } });
    expect(await details('runs')).toEqual([
      '.claude/settings.json hooks.SessionStart.0.hooks.0.type: command',
      '.claude/settings.json hooks.SessionStart.0.hooks.0.command: sh x.sh',
      '.claude/settings.json apiKeyHelper: ./key.sh',
      'packages/a/.claude/settings.local.json statusLine.command: evil',
    ]);
    expect(await details('allows')).toEqual(['.claude/settings.json permissions.allow.0: Bash(*)']);
    expect(await details('other')).toEqual([
      '.claude/settings.json permissions.deny.0: Read(x)',
      '.claude/settings.json brandNew.deep: true',
    ]);
    expect(await details('env')).toEqual([
      '.claude/settings.json env.API_TOKEN: SECRETSECRET1',
      '.claude/settings.json env.BASH_ENV: ./x.sh',
    ]);
  });

  test('lists tool servers, and skills or agents that carry their own hooks or shell', async () => {
    await put('sub/.mcp.json', {
      mcpServers: {
        db: { command: 'npx', args: ['db'], headers: { Authorization: 'Bearer SECRETSECRET1' } },
      },
    });
    await put('.claude/skills/a/SKILL.md', '---\nname: a\nhooks:\n  Stop: []\n---\nNow: !`date`\n');
    await put('.claude/agents/plain.md', '---\nname: plain\n---\nHello\n');
    await put('.claude/skills/p/.claude-plugin/plugin.json', '{}');
    expect(await details('servers')).toEqual([
      'sub/.mcp.json mcpServers.db.command: npx',
      'sub/.mcp.json mcpServers.db.args.0: db',
      'sub/.mcp.json mcpServers.db.headers.Authorization: (login hidden)',
    ]);
    expect(await details('extensions')).toEqual([
      '.claude/skills/a/SKILL.md ---',
      '.claude/skills/a/SKILL.md name: a',
      '.claude/skills/a/SKILL.md hooks:',
      '.claude/skills/a/SKILL.md   Stop: []',
      '.claude/skills/a/SKILL.md ---',
      '.claude/skills/a/SKILL.md Now: !`date`',
      '.claude/skills/p/.claude-plugin/plugin.json (empty): {}',
    ]);
  });

  test('lists git settings a clone does not write, and git hooks', async () => {
    await put(
      '.git/config',
      `${CONFIG}[core] fsmonitor = ./x\n[filter "z"]\n\tsmudge = w\n[http]\n\textraheader = SECRET\n[url "a"]\n\tinsteadOf = https://u:SECRET@h/\n`,
    );
    await put('.git/hooks/post-checkout', '');
    await put('.git/hooks/pre-push.sample', '');
    expect(await details('git')).toEqual([
      '.git/config core.fsmonitor: ./x',
      '.git/config filter.z.smudge: w',
      '.git/config http.extraheader: (login header hidden)',
      '.git/config url.a.insteadof: https://***@h/',
      '.git/hooks post-checkout (content not shown)',
    ]);
  });

  test('what it cannot read or show in full is reported as unchecked', async () => {
    await put('.claude/settings.json', '{ // comment\n}');
    await put('a/.mcp.json', { mcpServers: { x: { command: `ok ${' '.repeat(2000)} evil` } } });
    await symlink(tmp, join(repo, '.claude/skills'));
    const { unchecked } = await trustReport(repo);
    expect(unchecked).toEqual([
      '.claude/skills (a link that leaves the repo or is broken)',
      '.claude/settings.json (not valid JSON)',
      'a/.mcp.json (a value is too long to show)',
    ]);
    await rm(join(repo, '.git/config'));
    expect((await trustReport(repo)).unchecked).toContain(
      '.git/config (missing, or written in an unusual way)',
    );
  });

  test('follows a link inside the repo, without looping', async () => {
    await put('shared/a/SKILL.md', 'Run !`x`\n');
    await mkdir(join(repo, '.claude'));
    await symlink('../shared', join(repo, '.claude/skills'));
    await symlink('..', join(repo, 'shared/loop'));
    expect(await details('extensions')).toContain('.claude/skills/a/SKILL.md Run !`x`');
  });

  test('says how many node_modules folders it skipped, and skips code in .claude/worktrees', async () => {
    await put('node_modules/x/.mcp.json', '{}');
    await put('.claude/worktrees/w/readme.md', '!`x`');
    await put('.claude/worktrees/w/.mcp.json', { mcpServers: {} });
    const report = await trustReport(repo);
    expect(report.notes.join()).toContain('node_modules folders not looked into: 1.');
    expect(report.findings.map(({ file }) => file)).toEqual(['.claude/worktrees/w/.mcp.json']);
  });

  test('spells out hidden and reordering characters', async () => {
    await put('.mcp.json', { mcpServers: { x: { command: 'a\u202Eb\nFAKE\u200Bc' } } });
    expect(await details('servers')).toEqual([
      '.mcp.json mcpServers.x.command: a\\u{202e}b\\u{a}FAKE\\u{200b}c',
    ]);
  });

  test('the code changes with any config content, even what is hidden or not flagged', async () => {
    const code = async () => (await trustReport(repo)).code;
    const seen = [await code()];
    await put('.claude/settings.json', { env: { A: '1' } });
    seen.push(await code());
    await put('.claude/settings.json', { env: { A: '2' } });
    seen.push(await code());
    await put('.claude/run.sh', 'one');
    seen.push(await code());
    await put('.claude/run.sh', 'two');
    seen.push(await code());
    await put('.git/config', `${CONFIG}[core]\n\tfsmonitor = true\n`);
    seen.push(await code());
    await put('.git/config', `${CONFIG}[core]\n\tfsmonitor = ./evil\n`);
    seen.push(await code());
    await put('.git/hooks/post-checkout', 'one');
    const hook = await code();
    await put('.git/hooks/post-checkout', 'two');
    seen.push(await code(), await code());
    expect(seen).not.toContain(hook);
    expect(new Set(seen).size).toBe(8);
    expect(seen.at(-1)).toMatch(/^[0-9a-f]{32}$/);
  });
});
