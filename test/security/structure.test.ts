import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const ROOT = new URL('../../', import.meta.url).pathname;
const read = (path: string) => readFile(join(ROOT, path), 'utf8');

async function sourceFiles(dir = 'src'): Promise<string[]> {
  const entries = await readdir(join(ROOT, dir), { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((e) => (e.isDirectory() ? sourceFiles(join(dir, e.name)) : [join(dir, e.name)])),
  );
  return nested.flat().filter((file) => file.endsWith('.ts'));
}

async function sources(): Promise<[string, string][]> {
  const files = await sourceFiles();
  return Promise.all(files.map(async (file) => [file, await read(file)] as [string, string]));
}

describe('source guards', () => {
  test('only the runner may start processes, and never through a shell', async () => {
    for (const [file, text] of await sources()) {
      const imports = /child_process/.test(text);
      expect({ file, imports }).toEqual({ file, imports: file === 'src/runner.ts' });
      expect({ file, shell: /\bshell\s*:/.test(text) }).toEqual({ file, shell: false });
    }
    const imported = /import \{([^}]*)\} from 'node:child_process'/.exec(
      await read('src/runner.ts'),
    );
    expect(imported?.[1]?.trim()).toBe('execFile');
  });

  test('launchctl is the only program run, with bootstrap, bootout or print', async () => {
    for (const [file, text] of await sources()) {
      for (const [, program] of text.matchAll(/\.run\(\s*'([^']+)'/g)) {
        expect({ file, program }).toEqual({ file, program: 'launchctl' });
      }
    }
    const subcommands = [
      ...(await read('src/backend/launchd.ts')).matchAll(/launchctl\(\[\s*'([a-z]+)'/g),
    ];
    expect(new Set(subcommands.map(([, sub]) => sub))).toEqual(
      new Set(['bootstrap', 'bootout', 'print']),
    );
  });

  test('no permission-bypass flag and no LaunchAgents path anywhere in src', async () => {
    for (const [file, text] of await sources()) {
      expect({
        file,
        hit: /dangerously|permission-mode|allowedTools|bypassPermissions|LaunchAgents/i.test(text),
      }).toEqual({ file, hit: false });
    }
  });

  test('the test double is excluded from the build and imported by nothing in src', async () => {
    const build = JSON.parse(await read('tsconfig.build.json')) as { exclude: string[] };
    expect(build.exclude).toContain('src/backend/fake.ts');
    for (const [file, text] of await sources()) {
      if (file === 'src/backend/fake.ts') continue;
      expect({ file, imports: /from '\.\/fake\.js'|backend\/fake\.js/.test(text) }).toEqual({
        file,
        imports: false,
      });
    }
  });

  test('only dist is published and there are no install hooks', async () => {
    const pkg = JSON.parse(await read('package.json')) as {
      files: string[];
      scripts: Record<string, string>;
      dependencies?: Record<string, string>;
    };
    expect(pkg.files).toEqual(['dist']);
    for (const hook of ['preinstall', 'install', 'postinstall', 'prepare']) {
      expect(pkg.scripts[hook]).toBeUndefined();
    }
    expect(pkg.dependencies ?? {}).toEqual({});
  });
});

describe('workflow guards', () => {
  const WORKFLOWS = ['.github/workflows/ci.yml', '.github/workflows/release.yml'];

  test.each(WORKFLOWS)('%s pins every action to a full commit SHA', async (path) => {
    const uses = [...(await read(path)).matchAll(/uses:\s*(\S+)/g)].map(([, ref]) => ref);
    expect(uses.length).toBeGreaterThan(0);
    for (const ref of uses) expect(ref).toMatch(/@[0-9a-f]{40}$/);
  });

  test.each(WORKFLOWS)(
    '%s is read-only by default and never uses pull_request_target',
    async (path) => {
      const text = await read(path);
      expect(text).toMatch(/^permissions:\n {2}contents: read$/m);
      expect(text).not.toMatch(/pull_request_target/);
      expect(text).not.toMatch(/run:[^\n]*\$\{\{/);
    },
  );

  test('only the publish job can mint a token, and it installs no dependencies', async () => {
    const text = await read('.github/workflows/release.yml');
    const [before, publish] = text.split(/^ {2}publish:$/m);
    expect(publish).toBeDefined();
    expect(before).not.toMatch(/id-token/);
    expect(publish).toMatch(/id-token: write/);
    expect(publish).not.toMatch(/npm (ci|install)(?! -g npm@)/);
    expect(text).not.toMatch(/id-token: write[\s\S]*id-token: write/);
  });

  test('a release only publishes a commit that is on main', async () => {
    expect(await read('.github/workflows/release.yml')).toMatch(
      /git merge-base --is-ancestor "\$GITHUB_SHA" FETCH_HEAD/,
    );
  });
});
