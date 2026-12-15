import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { servicesDir, sidecarPath } from './state-layout.js';

export interface Sidecar {
  id: string;
  path: string;
}

export async function writeSidecar(stateDir: string, label: string, data: Sidecar): Promise<void> {
  await mkdir(servicesDir(stateDir), { recursive: true });
  await writeFile(sidecarPath(stateDir, label), `${JSON.stringify(data)}\n`);
}

export async function readSidecar(stateDir: string, label: string): Promise<Sidecar | undefined> {
  try {
    return JSON.parse(await readFile(sidecarPath(stateDir, label), 'utf8')) as Sidecar;
  } catch {
    return undefined;
  }
}

export async function removeSidecar(stateDir: string, label: string): Promise<void> {
  await rm(sidecarPath(stateDir, label), { force: true });
}
