import { open, readFile, rename, rm, stat } from 'node:fs/promises';
import { strictText } from './small-file.js';

// Broken text is refused instead of replaced, so nothing is lost when it is written back.
export async function readExact(file: string): Promise<string | undefined> {
  return strictText(await readFile(file));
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

// Swaps the whole file at once and keeps its permissions. Returns why it could not, if so.
export async function replaceFile(
  file: string,
  before: string,
  after: string,
): Promise<string | undefined> {
  const temp = `${file}.duet-reach.${process.pid}.tmp`;
  const { mode } = await stat(file);
  try {
    await writeSynced(temp, after, mode & 0o777);
    if ((await readExact(file)) !== before) return 'it changed at the same moment';
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
  return (await readExact(file)) === after ? undefined : 'it changed again right after saving';
}
