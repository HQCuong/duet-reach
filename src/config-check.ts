import { ConfigInvalidError } from './errors.js';

const POSITIVE_INTEGERS = ['depth', 'cap', 'capacity'] as const;

function isStringRecord(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => typeof item === 'string')
  );
}

// A wrong type must fail loudly: a NaN cap or wait would silently turn a limit off.
export function checkFieldTypes(data: Record<string, unknown>): void {
  for (const name of POSITIVE_INTEGERS) {
    const value = data[name];
    if (value !== undefined && !(Number.isInteger(value) && (value as number) > 0)) {
      throw new ConfigInvalidError(`${name} must be a positive whole number.`);
    }
  }
  const wait = data.waitSeconds;
  if (wait !== undefined && !(typeof wait === 'number' && Number.isFinite(wait) && wait > 0)) {
    throw new ConfigInvalidError('waitSeconds must be a positive number.');
  }
  if (data.claudePath !== undefined && typeof data.claudePath !== 'string') {
    throw new ConfigInvalidError('claudePath must be a path.');
  }
  if (data.entry !== undefined && typeof data.entry !== 'string') {
    throw new ConfigInvalidError('entry must be a repo id.');
  }
  if (data.env !== undefined && !isStringRecord(data.env)) {
    throw new ConfigInvalidError('env must map names to text values.');
  }
}
