import { describe, expect, test } from 'vitest';
import { remoteUrls } from '../src/git-remotes.js';

describe('remoteUrls', () => {
  test('every remote, in order', () => {
    const config = [
      '[core]',
      '\tbare = false',
      '[remote "origin"]',
      '\turl = git@github.com:me/fork.git',
      '\tfetch = +refs/heads/*:refs/remotes/origin/*',
      '[remote "upstream"]',
      '\turl = https://github.com/org/repo',
    ].join('\n');
    expect(remoteUrls(config)).toEqual([
      'git@github.com:me/fork.git',
      'https://github.com/org/repo',
    ]);
  });

  test('url lines outside remote sections are ignored', () => {
    const config = [
      '[submodule "lib"]',
      '\turl = https://github.com/other/lib',
      '[branch "main"]',
      '\turl = https://github.com/other/branch',
      '[remote "origin"]',
      '\turl = https://github.com/org/repo',
    ].join('\n');
    expect(remoteUrls(config)).toEqual(['https://github.com/org/repo']);
  });

  test('quotes, comments and CRLF line endings', () => {
    const config = [
      '# a comment',
      '[remote "origin"]',
      '\t; url = https://github.com/commented/out',
      '\turl = "https://github.com/org/quoted"',
      '\turl = https://github.com/org/inline # note',
      '\turl = https://github.com/org/crlf',
    ].join('\r\n');
    expect(remoteUrls(config)).toEqual([
      'https://github.com/org/quoted',
      'https://github.com/org/inline',
      'https://github.com/org/crlf',
    ]);
  });

  test('section and key names ignore case, as in git', () => {
    expect(remoteUrls('[Remote "origin"]\n\tURL = https://github.com/org/repo')).toEqual([
      'https://github.com/org/repo',
    ]);
  });

  test('an empty config has no remotes', () => {
    expect(remoteUrls('')).toEqual([]);
  });
});
