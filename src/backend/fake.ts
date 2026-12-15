import type { Backend, ServiceSpec, ServiceStatus } from './types.js';

export class FakeBackend implements Backend {
  readonly services = new Map<string, ServiceSpec>();
  readonly calls: string[] = [];
  onStart?: (spec: ServiceSpec) => void;

  async start(spec: ServiceSpec): Promise<void> {
    this.calls.push(`start:${spec.label}`);
    this.services.set(spec.label, spec);
    this.onStart?.(spec);
  }

  async stop(label: string): Promise<void> {
    this.calls.push(`stop:${label}`);
    this.services.delete(label);
  }

  async status(label: string): Promise<ServiceStatus> {
    this.calls.push(`status:${label}`);
    return this.services.has(label) ? { loaded: true, pid: 1, runs: 1 } : { loaded: false };
  }

  async listManaged(): Promise<string[]> {
    this.calls.push('listManaged');
    return [...this.services.keys()];
  }
}
