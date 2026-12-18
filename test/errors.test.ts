import { describe, expect, test } from 'vitest';
import { redactCredentials } from '../src/errors.js';

describe('redactCredentials', () => {
  test.each([
    ['https://u:SECRET@github.com/o/r', 'https://***@github.com/o/r'],
    ['git+https://me:SECRET@host/x', 'git+https://***@host/x'],
    ['git://u:pa/SECRET@host/o/r', 'git://***@host/o/r'],
    ['git://u:p@SECRET@host/o/r', 'git://***@host/o/r'],
    ['oauth2:SECRET@gitlab.com/o/r', '***@gitlab.com/o/r'],
    ['root/x/web', 'root/x/web'],
  ])('%s -> %s', (input, output) => {
    expect(redactCredentials(input)).toBe(output);
  });
});
