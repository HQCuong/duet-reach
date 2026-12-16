import { readFileSync } from 'node:fs';

// Both src/ and dist/ sit one level below package.json.
export function packageVersion(): string {
  const pkg = readFileSync(new URL('../package.json', import.meta.url), 'utf8');
  return (JSON.parse(pkg) as { version: string }).version;
}
