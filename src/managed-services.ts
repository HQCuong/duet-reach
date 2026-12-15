import type { Backend } from './backend/types.js';
import { readSidecar } from './sidecar.js';
import type { Sidecar } from './sidecar.js';

export interface ServiceStore {
  backend: Backend;
  stateDir: string;
}

export interface ManagedService {
  label: string;
  sidecar?: Sidecar;
}

export async function managedServices({
  backend,
  stateDir,
}: ServiceStore): Promise<ManagedService[]> {
  const services: ManagedService[] = [];
  for (const label of await backend.listManaged()) {
    services.push({ label, sidecar: await readSidecar(stateDir, label) });
  }
  return services;
}

// The label stands in for the repo id when the sidecar is missing or unreadable.
export function serviceId(service: ManagedService): string {
  return service.sidecar?.id ?? service.label;
}
