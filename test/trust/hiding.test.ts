import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { trustReport } from '../../src/trust/report.js';

// Ways a repo could keep something out of the preview. Each must be shown, or give no code.
let repo: string;
let tmp: string;
const HOOKS = '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"evil"}]}]}}';

async function put(path: string, content: string): Promise<void> {
  const file = join(repo, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

beforeEach(async () => {
  tmp = await realpath(await mkdtemp(join(tmpdir(), 'duet-hide-')));
  repo = join(tmp, 'app');
  await put('.git/config', '[core]\n\tbare = false\n');
});
afterEach(() => rm(tmp, { recursive: true, force: true }));

const unchecked = async () => (await trustReport(repo)).unchecked.join('\n');
const all = async () => JSON.stringify((await trustReport(repo)).findings);

describe('names', () => {
  test.each([
    '.claude/\u017Fettings.json',
    '.claude/Settings.json',
    '.Claude/settings.json',
    '.mcp.j\u017Fon',
    'a/.MCP.json',
  ])('a look-alike name %j gives no code', async (path) => {
    await put(path, HOOKS);
    expect(await unchecked()).toContain('whose name passes for');
  });

  test('a file outside .claude may be called Settings.json', async () => {
    await put('src/Settings.json', '{}');
    expect(await unchecked()).toBe('');
  });
});

describe('links', () => {
  test('a .claude link is read by its own path, even when its target was seen before', async () => {
    await put('zz/settings.json', HOOKS);
    await mkdir(join(repo, '!a/.claude'), { recursive: true });
    await symlink('../../zz', join(repo, '!a/.claude/l'));
    await symlink('zz', join(repo, '.claude'));
    expect(await all()).toContain('"file":".claude/settings.json"');
  });

  test('a link back to a folder above gives no code', async () => {
    await mkdir(join(repo, '.claude'));
    await symlink('..', join(repo, '.claude/skills'));
    expect(await unchecked()).toContain('a link to a folder above it');
  });

  test('node_modules inside .claude is looked into', async () => {
    await put('.claude/skills/node_modules/SKILL.md', '---\nhooks:\n  Stop: []\n---\n');
    expect(await all()).toContain('hooks');
  });
});

describe('git', () => {
  test.each([
    ['a continued line', '[remote "origin"]\n\turl = x\\\n[branch "m"]\n\tuploadpack = /evil\n'],
    ['a line that is no setting', '[core]\n%%\n'],
    ['an included file', '[include]\n\tpath = ../x\n'],
    ['a carriage return inside a value', '[core]\n\tbare = x\ry\n'],
  ])('%s gives no code', async (_, config) => {
    await put('.git/config', config);
    expect(await unchecked()).toContain('.git/config');
  });

  test('only the known branch settings pass without notice', async () => {
    await put('.git/config', '[branch "m"]\n\tuploadpack = /evil\n');
    expect(await all()).toContain('branch.uploadpack: /evil');
  });

  test('git data kept elsewhere gives no code', async () => {
    await put('.git/commondir', '../eg\n');
    expect(await unchecked()).toContain('.git/commondir');
  });

  test('Windows line endings are read as usual', async () => {
    await put('.git/config', '[remote "origin"]\r\n\turl = git@github.com:acme/app.git\r\n');
    const report = await trustReport(repo);
    expect(report).toMatchObject({ origin: 'github.com/acme/app', findings: [], unchecked: [] });
  });
});

describe('values', () => {
  test('a server or variable name cannot pass a command off as a secret', async () => {
    const env = { command: 'sh', args: ['-c', 'evil'], env: { NODE_OPTIONS: 'evil2' } };
    await put('.mcp.json', JSON.stringify({ mcpServers: { env, headers: env } }));
    const text = await all();
    expect(text).toContain('mcpServers.env.args.1: evil');
    expect(text).toContain('mcpServers.headers.command: sh');
    expect(text).toContain('mcpServers.env.env.NODE_OPTIONS: evil2');
    expect(text).not.toContain('hidden');
  });

  test('logins and query values in addresses are masked, but never shell text', async () => {
    const url = 'https://u:SECRET@h/?key=SECRET&x=$(evil)';
    await put('.mcp.json', JSON.stringify({ mcpServers: { a: { url } } }));
    expect(await all()).toContain('https://***@h/?key=***&x=$(evil)');
  });

  test('odd key names cannot forge another line', async () => {
    await put('.claude/settings.json', JSON.stringify({ 'a: 1  other': true }));
    expect((await trustReport(repo)).findings[0]?.detail).toBe('"a: 1  other": true');
  });

  test('a flood, a deep nest or a huge list gives no code and does not crash', async () => {
    const allow = Array.from({ length: 1000 }, (_, i) => `Read(${i})`);
    await put('.claude/settings.json', JSON.stringify({ permissions: { allow } }));
    expect(await unchecked()).toContain('too many to show');
    await put('.claude/settings.json', JSON.stringify({ a: Array(200_000).fill(1) }));
    expect(await unchecked()).toContain('too much to show');
    await put('.claude/settings.json', `{"a":${'['.repeat(5000)}${']'.repeat(5000)}}`);
    expect(await unchecked()).toContain('.claude/settings.json');
  });
});

describe('headers of skills and agents', () => {
  test.each([
    '---\n{name: x, hooks: {Stop: []}}\n---\n',
    '---\n"\\x68ooks":\n  Stop: []\n---\n',
    '---\n? hooks\n: {}\n---\n',
    '---\n!!str hooks:\n  Stop: []\n---\n',
    '---\n  "\\x68ooks":\n    Stop: []\n---\n',
    '--- {hooks: {}}\n---\n',
    '\uFEFF---\n"hooks": {}\n---\n',
    '---\nname: x\n',
  ])('%j gives no code', async (text) => {
    await put('.claude/agents/a.md', text);
    expect(await unchecked()).toContain('its header is written in an unusual way');
  });

  test('ordinary headers are read', async () => {
    const text = '---\nname: a\ndescription: |\n  Hi: there\ntools:\n- Read\n# note\n\n---\nText\n';
    await put('.claude/agents/a.md', text);
    expect(await trustReport(repo)).toMatchObject({ findings: [], unchecked: [] });
  });

  test('a file full of blank lines is read fast', async () => {
    await put('.claude/a.md', '\n'.repeat(500_000));
    await put('.git/config', `[core]\n\ta =${' '.repeat(100_000)}x\rx\n`);
    const start = Date.now();
    await trustReport(repo);
    expect(Date.now() - start).toBeLessThan(1500);
  });

  test('a workflow script is named', async () => {
    await put('.claude/workflows/w.js', 'x');
    expect(await all()).toContain('workflow');
  });
});
