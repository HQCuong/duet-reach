import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { servicesDir, sidecarPath } from './state-layout.js';

export interface Sidecar {
  id: string;
  path: string;
}

function isSidecar(value: unknown): value is Sidecar {
  const candidate = value as Partial<Sidecar> | null;
  return typeof candidate?.id === 'string' && typeof candidate.path === 'string';
}

export async function writeSidecar(stateDir: string, label: string, data: Sidecar): Promise<void> {
  await mkdir(servicesDir(stateDir), { recursive: true });
  await writeFile(sidecarPath(stateDir, label), `${JSON.stringify(data)}\n`);
}

export async function readSidecar(stateDir: string, label: string): Promise<Sidecar | undefined> {
  try {
    const data: unknown = JSON.parse(await readFile(sidecarPath(stateDir, label), 'utf8'));
    return isSidecar(data) ? { id: data.id, path: data.path } : undefined;
  } catch {
    return undefined;
  }
}

export async function removeSidecar(stateDir: string, label: string): Promise<void> {
  await rm(sidecarPath(stateDir, label), { force: true });
}
