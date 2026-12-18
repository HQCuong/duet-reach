import { describe, expect, test } from 'vitest';
import { redactCredentials } from '../src/errors.js';

describe('redactCredentials', () => {
  test.each([
    ['https://u:SECRET@github.com/o/r', '***@github.com/o/r'],
    ['git+https://me:SECRET@host/x', '***@host/x'],
    ['git://u:pa/SECRET@host/o/r', '***@host/o/r'],
    ['git://u:p@SECRET@host/o/r', '***@host/o/r'],
    ['oauth2:SECRET@gitlab.com/o/r', '***@gitlab.com/o/r'],
    ['foo u:tok@h/o/r', '***@h/o/r'],
    [' https://u:SECRET@github.com/o/r', '***@github.com/o/r'],
    ['https://u:SEC RET@github.com/o/r', '***@github.com/o/r'],
    ['root/x/web', 'root/x/web'],
  ])('%s -> %s', (input, output) => {
    expect(redactCredentials(input)).toBe(output);
  });
});
