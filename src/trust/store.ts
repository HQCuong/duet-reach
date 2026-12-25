import { lstat, open, readFile, rename, rm } from 'node:fs/promises';
import { TrustNotSavedError } from '../errors.js';
import { withLock } from './lock.js';

const LOCK_WAIT_MS = 10_000;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Refuses broken text instead of replacing it, so nothing is lost when it is written back.
async function readText(file: string): Promise<string> {
  const bytes = await readFile(file);
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new TrustNotSavedError('the file is not valid text');
  }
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

async function writeSynced(path: string, text: string, mode: number): Promise<void> {
  const handle = await open(path, 'wx', 0o600);
  try {
    await handle.writeFile(text);
    await handle.chmod(mode);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function replace(file: string, before: string, after: string): Promise<void> {
  const temp = `${file}.duet-reach.${process.pid}.tmp`;
  const { mode } = await lstat(file);
  try {
    await writeSynced(temp, after, mode & 0o777);
    if ((await readText(file)) !== before) {
      throw new TrustNotSavedError('it changed at the same moment');
    }
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
  if ((await readText(file)) !== after) {
    throw new TrustNotSavedError('it changed again right after saving');
  }
}

// Sets one key for one folder in ~/.claude.json and leaves everything else as it was.
export async function saveTrust(file: string, root: string, waitMs = LOCK_WAIT_MS): Promise<void> {
  const info = await lstat(file).catch(() => undefined);
  if (!info?.isFile()) throw new TrustNotSavedError('the file is missing or is a link');
  await withLock(file, waitMs, async () => {
    const before = await readText(file);
    await replace(file, before, withTrust(before, root));
  });
}
