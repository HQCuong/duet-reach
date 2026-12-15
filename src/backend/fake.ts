import type { Backend, ServiceSpec, ServiceStatus } from './types.js';

export class FakeBackend implements Backend {
  readonly services = new Map<string, ServiceSpec>();
  readonly calls: string[] = [];
  private readonly stale = new Set<string>();
  onStart?: (spec: ServiceSpec) => void;
  onStop?: (label: string) => void;

  async start(spec: ServiceSpec): Promise<void> {
    this.calls.push(`start:${spec.label}`);
    this.services.set(spec.label, spec);
    this.stale.delete(spec.label);
    this.onStart?.(spec);
  }

  async stop(label: string): Promise<void> {
    this.calls.push(`stop:${label}`);
    this.onStop?.(label);
    this.services.delete(label);
    this.stale.delete(label);
  }

  async status(label: string): Promise<ServiceStatus> {
    this.calls.push(`status:${label}`);
    const loaded = this.services.has(label) && !this.stale.has(label);
    return loaded ? { loaded: true, pid: 1, runs: 1 } : { loaded: false };
  }

  async listManaged(): Promise<string[]> {
    this.calls.push('listManaged');
    return [...this.services.keys()];
  }

  // A plist left on disk whose job is not loaded, as after a reboot.
  markStale(label: string): void {
    this.stale.add(label);
  }
}
