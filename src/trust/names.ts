import { lstat } from 'node:fs/promises';
import { join } from 'node:path';

// Case folding close to the Mac file system's, which also reads "ſ" as "s".
export const fold = (name: string) => name.normalize('NFKC').toUpperCase().toLowerCase();

// The file system decides: a name that opens although no entry is spelled that way is a look-alike.
export async function lookAlikes(
  folder: string,
  entries: Set<string>,
  names: string[],
): Promise<string[]> {
  const opens = (name: string) =>
    lstat(join(folder, name)).then(
      () => true,
      () => false,
    );
  const missing = names.filter((name) => !entries.has(name));
  const found = await Promise.all(missing.map(opens));
  return missing.filter((_, i) => found[i]);
}
