import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

export async function isExecutableFile(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    // stat follows symlinks, so a link to a binary counts as a file.
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

// Returns the PATH entry itself, not its realpath, so symlinks survive auto-updates.
// Relative entries are skipped: the server runs inside each repo, so they would resolve there.
export async function which(
  name: string,
  pathEnv: string | undefined,
): Promise<string | undefined> {
  for (const dir of (pathEnv ?? '').split(':')) {
    if (!isAbsolute(dir)) continue;
    const candidate = join(dir, name);
    if (await isExecutableFile(candidate)) return candidate;
  }
  return undefined;
}
