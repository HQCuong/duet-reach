import { lstat } from 'node:fs/promises';
import { TrustNotSavedError } from '../errors.js';
import { readExact, replaceFile } from '../replace-file.js';
import { withLock } from './lock.js';

const LOCK_WAIT_MS = 10_000;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

async function readText(file: string): Promise<string> {
  const text = await readExact(file);
  if (text === undefined) throw new TrustNotSavedError('the file is not valid text');
  return text;
}

function parse(text: string): Json {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new TrustNotSavedError('the file is not valid JSON');
  }
  // Claude Code's own format. Anything else could lose something when written back.
  if (!isObject(data) || JSON.stringify(data, null, 2) !== text.trimEnd()) {
    throw new TrustNotSavedError('the file is not in the format Claude Code writes');
  }
  return data;
}

export function withTrust(text: string, root: string): string {
  const data = parse(text);
  const projects = Object.hasOwn(data, 'projects') ? data.projects : {};
  if (!isObject(projects)) throw new TrustNotSavedError('its list of projects is not readable');
  const entry = Object.hasOwn(projects, root) ? projects[root] : {};
  if (!isObject(entry)) throw new TrustNotSavedError('its entry for this repo is not readable');
  projects[root] = { ...entry, hasTrustDialogAccepted: true };
  data.projects = projects;
  return JSON.stringify(data, null, 2) + text.slice(text.trimEnd().length);
}

// Sets one key for one folder in ~/.claude.json and leaves everything else as it was.
export async function saveTrust(file: string, root: string, waitMs = LOCK_WAIT_MS): Promise<void> {
  const info = await lstat(file).catch(() => undefined);
  if (!info?.isFile()) throw new TrustNotSavedError('the file is missing or is a link');
  await withLock(file, waitMs, async () => {
    const before = await readText(file);
    const problem = await replaceFile(file, before, withTrust(before, root));
    if (problem !== undefined) throw new TrustNotSavedError(problem);
  });
}
