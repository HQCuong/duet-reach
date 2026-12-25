import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { checkClaude, checkPlatform, checkTrust, readTrust } from '../src/preflight.js';

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'duet-pre-'));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe('checkClaude', () => {
  test('ok for an executable file', async () => {
    const bin = join(tmp, 'claude');
    await writeFile(bin, '#!/bin/sh\n');
    await chmod(bin, 0o755);
    expect(await checkClaude(bin, '/usr/bin')).toMatchObject({ name: 'claude', ok: true });
  });

  test('ok for a symlink to an executable', async () => {
    const bin = join(tmp, 'claude-real');
    await writeFile(bin, '#!/bin/sh\n');
    await chmod(bin, 0o755);
    const link = join(tmp, 'claude');
    await symlink(bin, link);
    expect((await checkClaude(link, '/usr/bin')).ok).toBe(true);
  });

  test('fails for a non-executable file', async () => {
    const bin = join(tmp, 'claude');
    await writeFile(bin, 'x');
    await chmod(bin, 0o644);
    expect(await checkClaude(bin, '/usr/bin')).toMatchObject({ name: 'claude', ok: false });
  });

  test('fails for a directory', async () => {
    const dir = join(tmp, 'claude');
    await mkdir(dir);
    expect(await checkClaude(dir, '/usr/bin')).toMatchObject({ name: 'claude', ok: false });
  });

  test('fails for a missing file', async () => {
    expect((await checkClaude(join(tmp, 'nope'), '/usr/bin')).ok).toBe(false);
  });
});

describe('checkTrust', () => {
  const repo = '/work/repo';
  const subject = { id: 'work/repo', path: repo };

  async function claudeJson(content: string): Promise<string> {
    const path = join(tmp, 'claude.json');
    await writeFile(path, content);
    return path;
  }

  test('ok when the trust dialog was accepted', async () => {
    const path = await claudeJson(
      JSON.stringify({ projects: { [repo]: { hasTrustDialogAccepted: true } } }),
    );
    expect(await checkTrust(subject, path)).toMatchObject({ name: 'trust', ok: true });
  });

  test('fails when the trust dialog was not accepted', async () => {
    const path = await claudeJson(
      JSON.stringify({ projects: { [repo]: { hasTrustDialogAccepted: false } } }),
    );
    const check = await checkTrust(subject, path);
    expect(check.ok).toBe(false);
    expect(check.message).toContain('Run "duet-reach trust work/repo"');
  });

  test('fails when the repo has no entry', async () => {
    const path = await claudeJson(JSON.stringify({ projects: { '/other': {} } }));
    expect((await checkTrust(subject, path)).ok).toBe(false);
  });

  test('fails on malformed JSON without leaking content', async () => {
    const path = await claudeJson('{ secret-token');
    const check = await checkTrust(subject, path);
    expect(check).toMatchObject({ ok: false });
    expect(check.message).not.toContain('secret-token');
  });

  test('fails when the file is unreadable', async () => {
    expect(await checkTrust(subject, join(tmp, 'missing.json'))).toMatchObject({ ok: false });
  });

  test('fails when projects is not an object', async () => {
    const path = await claudeJson(JSON.stringify({ projects: 'x' }));
    expect(await checkTrust(subject, path)).toMatchObject({ ok: false });
  });
});

describe('checkClaude paths', () => {
  test('refuses a relative claudePath or PATH entry and points to init', async () => {
    expect(await checkClaude('claude', '/usr/bin')).toMatchObject({
      ok: false,
      message: expect.stringContaining(
        'claudePath must be an absolute path. Run "duet-reach init --yes"',
      ),
    });
    for (const pathEnv of ['.:/usr/bin', '/usr/bin:', '', undefined]) {
      expect((await checkClaude('/usr/bin/true', pathEnv)).message).toContain(
        'every env.PATH entry must be an absolute path',
      );
    }
  });
});

describe('checkPlatform', () => {
  test('ok on darwin', () => {
    expect(checkPlatform('darwin')).toMatchObject({ name: 'platform', ok: true });
  });

  test('fails on linux', () => {
    expect(checkPlatform('linux').ok).toBe(false);
  });
});

describe('readTrust', () => {
  const file = () => join(tmp, 'claude.json');

  test('looks up many repos from one read', async () => {
    await writeFile(
      file(),
      JSON.stringify({ projects: { '/a': { hasTrustDialogAccepted: true }, '/b': {} } }),
    );
    const lookup = await readTrust(file());
    expect(lookup('/a')).toBe('trusted');
    expect(lookup('/b')).toBe('untrusted');
    expect(lookup('/c')).toBe('untrusted');
  });

  test('unknown for a missing file, bad JSON or unexpected shape', async () => {
    expect((await readTrust(file()))('/a')).toBe('unknown');
    await writeFile(file(), 'nope');
    expect((await readTrust(file()))('/a')).toBe('unknown');
    await writeFile(file(), JSON.stringify({ projects: 3 }));
    expect((await readTrust(file()))('/a')).toBe('unknown');
  });
});
