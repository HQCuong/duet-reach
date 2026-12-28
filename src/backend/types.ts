export interface ServiceSpec {
  label: string;
  cwd: string;
  argv: string[];
  env: Record<string, string>;
  logPath: string;
  // Runs and exits every so often, instead of being kept running.
  everySeconds?: number;
}

export interface ServiceStatus {
  loaded: boolean;
  pid?: number;
  runs?: number;
  lastExit?: number | string;
}

export interface Backend {
  start(spec: ServiceSpec): Promise<void>;
  stop(label: string): Promise<void>;
  // Ends the process and lets launchd start it again. The job stays loaded throughout, so a start
  // that fails, for want of a network say, is tried again by launchd.
  restart(label: string): Promise<void>;
  status(label: string): Promise<ServiceStatus>;
  // undefined when it cannot be told.
  hasChild(pid: number): Promise<boolean | undefined>;
  listManaged(): Promise<string[]>;
}
