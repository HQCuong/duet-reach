import { createHash } from 'node:crypto';

export const LABEL_PREFIX = 'dev.duetreach.';
// Keeps "<label>.plist" and "<label>.log.1" well under the 255-byte file name limit; the hash
// still tells long ids apart.
const MAX_SLUG = 100;

function slugify(id: string): string {
  return id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, MAX_SLUG)
    .replace(/^-+|-+$/g, '');
}

export function labelFor(id: string, realPath: string): string {
  const hash8 = createHash('sha256').update(realPath).digest('hex').slice(0, 8);
  return `${LABEL_PREFIX}${slugify(id)}.${hash8}`;
}
