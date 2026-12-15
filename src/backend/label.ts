import { createHash } from 'node:crypto';

export const LABEL_PREFIX = 'dev.duetreach.';

function slugify(id: string): string {
  return id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function labelFor(id: string, realPath: string): string {
  const hash8 = createHash('sha256').update(realPath).digest('hex').slice(0, 8);
  return `${LABEL_PREFIX}${slugify(id)}.${hash8}`;
}
