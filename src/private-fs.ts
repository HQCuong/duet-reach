import { chmod, mkdir, writeFile } from 'node:fs/promises';

// Owner-only: these files hold repo paths, session URLs and environment ids.
// chmod after create, because mode only applies to paths that did not exist yet.
export async function ensurePrivateDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true, mode: 0o700 });
  await chmod(path, 0o700);
}

export async function writePrivateFile(path: string, content: string): Promise<void> {
  await writeFile(path, content, { mode: 0o600 });
  await chmod(path, 0o600);
}
