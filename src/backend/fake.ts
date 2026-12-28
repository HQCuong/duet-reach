import type { Backend, ServiceSpec, ServiceStatus } from './types.js';

export class FakeBackend implements Backend {
  readonly services = new Map<string, ServiceSpec>();
  readonly calls: string[] = [];
  private readonly stale = new Set<string>();
  private readonly lingering = new Map<string, number>();
  private lingerCalls = 0;
  onStart?: (spec: ServiceSpec) => void;
  onStop?: (label: string) => void;
  onRestart?: (label: string) => void;
  readonly pids = new Map<string, number>();
  // A running session, unless a test says otherwise.
  child: boolean | undefined = true;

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
    if (this.lingerCalls > 0) this.lingering.set(label, this.lingerCalls);
  }

  private pidOf(label: string): number {
    const pid = this.pids.get(label) ?? 1;
    this.pids.set(label, pid);
    return pid;
  }

  async restart(pid: number): Promise<void> {
    const label = [...this.services.keys()].find((name) => this.pidOf(name) === pid) ?? '?';
    this.calls.push(`restart:${label}`);
    this.onRestart?.(label);
  }

  async hasChild(pid: number): Promise<boolean | undefined> {
    this.calls.push(`hasChild:${pid}`);
    return this.child;
  }

  async status(label: string): Promise<ServiceStatus> {
    this.calls.push(`status:${label}`);
    const remaining = this.lingering.get(label) ?? 0;
    if (remaining > 0) {
      this.lingering.set(label, remaining - 1);
      return { loaded: true, pid: 1, runs: 1 };
    }
    const loaded = this.services.has(label) && !this.stale.has(label);
    return loaded ? { loaded: true, pid: this.pidOf(label), runs: 1 } : { loaded: false };
  }

  async listManaged(): Promise<string[]> {
    this.calls.push('listManaged');
    return [...this.services.keys()];
  }

  // A plist left on disk whose job is not loaded, as after a reboot.
  markStale(label: string): void {
    this.stale.add(label);
  }

  // launchd can still report a job as loaded for a few seconds after bootout returns.
  lingerAfterStop(statusCalls: number): void {
    this.lingerCalls = statusCalls;
  }

  // A job being torn down: loaded for the next calls, with no stop issued by us.
  tearDown(label: string, statusCalls: number): void {
    this.lingering.set(label, statusCalls);
  }
}
