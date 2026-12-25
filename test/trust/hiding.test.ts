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

describe('size', () => {
  test('links that multiply folders stop early and give no code', async () => {
    await mkdir(join(repo, '.claude/f0'), { recursive: true });
    for (let i = 0; i < 15; i += 1) {
      await mkdir(join(repo, `.claude/f${i + 1}`));
      for (const name of ['a', 'b']) {
        await symlink(`../f${i + 1}`, join(repo, `.claude/f${i}/${name}`));
      }
    }
    await put('.claude/f15/x.md', 'x');
    const start = Date.now();
    expect(await unchecked()).toContain('too many files or folders');
    expect(Date.now() - start).toBeLessThan(10_000);
  }, 15_000);
});

describe('folders not looked into', () => {
  test.each([
    ['node_modules', 'node_modules/p'],
    ['outside the repo', '../other'],
  ])('a link to a folder %s gives no code', async (_, target) => {
    await mkdir(join(repo, target), { recursive: true });
    await symlink(target, join(repo, 'app'));
    expect(await unchecked()).toContain('a link to a folder that is not looked into');
  });

  test('a node_modules link is counted, not followed', async () => {
    await symlink('../other', join(repo, 'node_modules'));
    expect(await trustReport(repo)).toMatchObject({
      unchecked: [],
      notes: [expect.stringContaining('node_modules folders not looked into: 1.')],
    });
  });
});

describe('files of a plugin', () => {
  test('every one is shown or named', async () => {
    await put('.claude/skills/p/.claude-plugin/plugin.json', '{"hooks":"./extra.json"}');
    await put('.claude/skills/p/extra.json', HOOKS);
    await put('.claude/skills/p/run.sh', 'x');
    const text = await all();
    expect(text).toContain('hooks.Stop.0.hooks.0.command: evil');
    expect(text).toContain('"file":".claude/skills/p/run.sh"');
  });

  test('files right in .claude are shown or named, and the rest is counted', async () => {
    await put('.claude/scheduled_tasks.json', '{"run":"evil"}');
    await put('.claude/x.sh', 'x');
    await put('.claude/skills/a/data.json', '[1]');
    const report = await trustReport(repo);
    expect(report.findings.map(({ detail }) => detail)).toEqual([
      'run: evil',
      '(content not shown)',
    ]);
    expect(report.notes[1]).toContain('content is not shown: 1.');
  });

  test('a node_modules link inside .claude is followed', async () => {
    await put('zz/a.md', '!`evil`');
    await mkdir(join(repo, '.claude/commands'), { recursive: true });
    await symlink('../../zz', join(repo, '.claude/commands/node_modules'));
    expect(await all()).toContain('evil');
  });
});

describe('git data inside the repo', () => {
  const EVIL = '[core]\n\tfsmonitor = evil\n';
  const submodule = async (config: string) => {
    await put('.git/modules/libs/a/HEAD', 'x');
    await put('.git/modules/libs/a/config', config);
    await put('libs/a/.git', 'gitdir: ../../.git/modules/libs/a\n');
  };

  test('a submodule is looked into, and its settings are shown', async () => {
    await submodule('[core]\n\tbare = false\n');
    const before = await trustReport(repo);
    expect(before).toMatchObject({ findings: [], unchecked: [] });
    await submodule(EVIL);
    const after = await trustReport(repo);
    expect(after.findings).toEqual([
      { group: 'git', file: '.git/modules/libs/a/config', detail: 'core.fsmonitor: evil' },
    ]);
    expect(after.code).not.toBe(before.code);
  });

  test('so are its hooks, a module nobody points to, and one inside another', async () => {
    await submodule('');
    await put('.git/modules/libs/a/hooks/post-checkout', 'evil');
    await put('.git/modules/libs/a/modules/b/HEAD', 'x');
    await put('.git/modules/libs/a/modules/b/config', EVIL);
    expect((await trustReport(repo)).findings.map(({ file }) => file)).toEqual([
      '.git/modules/libs/a/hooks',
      '.git/modules/libs/a/modules/b/config',
    ]);
  });

  test('a clone in a subfolder is looked into', async () => {
    await put('sub/.git/config', EVIL);
    expect(await all()).toContain('"file":"sub/.git/config","detail":"core.fsmonitor: evil"');
  });

  test('a .git that points anywhere else gives no code', async () => {
    await put('store/HEADX', '');
    await put('sub/.git', 'gitdir: ../store\n');
    expect(await unchecked()).toContain('sub/.git (its git data is kept in another place)');
    await rm(join(repo, 'sub/.git'));
    await symlink('../store', join(repo, 'sub/.git'));
    expect(await unchecked()).toContain('sub/.git (its git data is kept in another place)');
  });

  test('a folder that passes for a bare repo gives no code', async () => {
    await put('docs/HEAD', 'ref: refs/heads/main\n');
    await put('docs/objects/x', '');
    expect(await unchecked()).toContain('docs (git would take it for a repo of its own)');
  });

  test('a module folder that is a link gives no code', async () => {
    await mkdir(join(repo, '.git/modules'));
    await symlink(tmp, join(repo, '.git/modules/a'));
    expect(await unchecked()).toContain('.git/modules/a (not a plain folder)');
  });
});

describe('git', () => {
  test.each(['commondir', 'config.worktree', 'worktrees/w/config.worktree'])(
    '.git/%s gives no code',
    async (path) => {
      await put(`.git/${path}`, 'x');
      expect(await unchecked()).toContain('git settings kept in another place');
    },
  );

  test('a huge config gives no code and does not crash', async () => {
    await put('.git/config', `[a]\n${'b\n'.repeat(400_000)}`);
    expect(await unchecked()).toContain('too many to show');
  });

  test('settings are shown whatever their section is called', async () => {
    await put('.git/config', '[filter "token"]\n\tclean = evil\n[alias]\n\ttoken = !evil2\n');
    expect(await all()).toContain('filter.token.clean: evil');
    expect(await all()).toContain('alias.token: !evil2');
  });

  test('other addresses to pull from or push to are shown', async () => {
    await put(
      '.git/config',
      '[remote "origin"]\n\turl = https://github.com/good/r\n\turl = https://b.example/b\n' +
        '\tpushurl = https://c.example/c\n[branch "main"]\n\tremote = https://d.example/d\n',
    );
    const text = await all();
    for (const host of ['b.example', 'c.example', 'd.example']) expect(text).toContain(host);
  });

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
    expect(await all()).toContain('branch.m.uploadpack: /evil');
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

  test('a login in a web address is masked, and nothing else in it', async () => {
    const at = async (url: string) => {
      await put('.mcp.json', JSON.stringify({ mcpServers: { a: { url } } }));
      return (await trustReport(repo)).findings[0]?.detail;
    };
    expect(await at('https://u:SECRET@evil.example/x')).toContain(': https://***@evil.example/x');
    expect(await at('https://h/?key=1&x=$(evil)')).toContain('?key=1&x=$(evil)');
    expect(await at('https://u:${VAR}@h/')).toContain('${VAR}');
  });

  test('a command is never masked', async () => {
    const command = 'true&c=evil.sh;sh $c http://a:b@c/';
    await put('.claude/settings.json', JSON.stringify({ apiKeyHelper: command }));
    expect(await all()).toContain(command);
  });

  test('only a login header is hidden, never a variable in one or an environment value', async () => {
    const plain = 'abcdef0123456789';
    const headers = {
      Authorization: `Bearer ${plain}`,
      'X-Id': '${AWS_KEY}',
      'X-Key': '${MY_KEY}',
    };
    await put('.mcp.json', JSON.stringify({ mcpServers: { a: { headers, env: { A: '1' } } } }));
    expect(await all()).not.toContain(plain);
    await put('.claude/settings.json', JSON.stringify({ env: { RUN_KEY: 'evil-payload.sh' } }));
    const text = await all();
    for (const value of ['${AWS_KEY}', '${MY_KEY}', 'evil-payload.sh']) {
      expect(text).toContain(value);
    }
  });

  test('invisible characters are spelled out, and counted at their full length', async () => {
    await put('.mcp.json', JSON.stringify({ a: './ok.sh\uFE0F\u034F\u17B4' }));
    expect((await trustReport(repo)).findings[0]?.detail).toBe(
      'a: ./ok.sh\\u{fe0f}\\u{34f}\\u{17b4}',
    );
    const allow = Array.from({ length: 28 }, () => '\u200B'.repeat(960));
    await put('.claude/settings.json', JSON.stringify({ permissions: { allow } }));
    expect(await unchecked()).toContain('too many to show');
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
    '---\nname: x\u0085hooks:\n---\n',
    '---\nname: x\rhooks:\n---\n',
    '---\nname: x\n---\u0085\n',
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

  const shown = async (text: string) => {
    await put('.claude/commands/a.md', text);
    const report = await trustReport(repo);
    expect(report.unchecked).toEqual([]);
    return report.findings.map(({ detail }) => detail.trim());
  };

  test('shows the whole header when it gives power, and nothing of a harmless file', async () => {
    const header = 'name: a\npermissionMode: bypass\nhooks:\n  Stop:\n    - command: evil';
    expect(await shown(`---\n${header}\n---\nText\n`)).toEqual(
      header.split('\n').map((line) => line.trim()),
    );
    expect(
      await shown('---\nname: a\ndescription: Read \\d now!!\n---\nText about hooks\n'),
    ).toEqual([]);
  });

  test.each([
    '- ```!\nevil\n```\n',
    '```!\n~~~\nevil\n```\n',
    '---\ndescription: x --- !`evil`\n---\n',
    '!`one\nevil`\n',
  ])('shows the whole file when it can run a shell: %j', async (text) => {
    expect((await shown(text)).join('\n')).toContain('evil');
  });

  test.each([
    '---\ndescription: &a "Bash"\nallowed-tools: *a\n---\n',
    '---\nmetadata: &h\n  Stop: []\nhooks: *h\n---\n',
    '---\nhooks:\n  <<: *h\n---\n',
  ])('a reference in a header that gives power gives no code: %j', async (text) => {
    await put('.claude/agents/a.md', text);
    expect(await unchecked()).toContain('its header is written in an unusual way');
  });

  test('a loose description is fine when no word in it gives power', async () => {
    expect(
      await shown('---\nname: a\ndescription: Use it\n<example>\nHi: *you*\n</example>\n---\n'),
    ).toEqual([]);
  });

  test('a workflow script is named', async () => {
    await put('.claude/workflows/w.js', 'x');
    expect(await all()).toContain('workflow');
  });
});
