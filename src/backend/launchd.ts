import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { isEnoent } from '../errno.js';
import { LaunchctlError } from '../errors.js';
import { ensurePrivateDir, writePrivateFile } from '../private-fs.js';
import type { Runner } from '../runner.js';
import { LABEL_PREFIX } from './label.js';
import { parseLaunchctlPrint } from './launchctl-print.js';
import { renderPlist } from './plist.js';
import { hasChildProcess } from './processes.js';
import type { Backend, ServiceSpec, ServiceStatus } from './types.js';

// Observed on macOS: bootout of an unknown label exits 3 ("No such process");
// 113 ("Could not find service") is what print returns for the same case.
const PRINT_NOT_FOUND = 113;
const BOOTOUT_NOT_FOUND = new Set([3, PRINT_NOT_FOUND]);
const PLIST_EXT = '.plist';

export class LaunchdBackend implements Backend {
  constructor(
    private readonly runner: Runner,
    private readonly plistDir: string,
    private readonly uid: number,
  ) {}

  private plistPath(label: string): string {
    return join(this.plistDir, `${label}${PLIST_EXT}`);
  }

  private launchctl(args: string[]) {
    return this.runner.run('launchctl', args);
  }

  async start(spec: ServiceSpec): Promise<void> {
    const file = this.plistPath(spec.label);
    await ensurePrivateDir(this.plistDir);
    await writePrivateFile(file, renderPlist(spec));
    const result = await this.launchctl(['bootstrap', `gui/${this.uid}`, file]);
    if (result.code !== 0) throw new LaunchctlError('bootstrap', result.code, result.stderr);
  }

  async stop(label: string): Promise<void> {
    const result = await this.launchctl(['bootout', `gui/${this.uid}/${label}`]);
    if (result.code !== 0 && !BOOTOUT_NOT_FOUND.has(result.code)) {
      throw new LaunchctlError('bootout', result.code, result.stderr);
    }
    await rm(this.plistPath(label), { force: true });
  }

  async restart(label: string): Promise<void> {
    // SIGTERM, as `bootout` sends: the server closes in order and keeps its sessions to reconnect.
    const result = await this.launchctl(['kill', 'SIGTERM', `gui/${this.uid}/${label}`]);
    if (result.code !== 0) throw new LaunchctlError('kill', result.code, result.stderr);
  }

  hasChild(pid: number): Promise<boolean | undefined> {
    return hasChildProcess(this.runner, pid);
  }

  async status(label: string): Promise<ServiceStatus> {
    const result = await this.launchctl(['print', `gui/${this.uid}/${label}`]);
    if (result.code === 0) return parseLaunchctlPrint(result.stdout);
    // Any other failure says nothing about whether the job runs, so it must not read as "off".
    if (result.code === PRINT_NOT_FOUND) return { loaded: false };
    throw new LaunchctlError('print', result.code, result.stderr);
  }

  async listManaged(): Promise<string[]> {
    let names: string[];
    try {
      names = await readdir(this.plistDir);
    } catch (error) {
      if (isEnoent(error)) return [];
      throw error;
    }
    return names
      .filter((name) => name.startsWith(LABEL_PREFIX) && name.endsWith(PLIST_EXT))
      .map((name) => name.slice(0, -PLIST_EXT.length));
  }
}
