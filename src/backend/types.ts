export interface ServiceSpec {
  label: string;
  cwd: string;
  argv: string[];
  env: Record<string, string>;
  logPath: string;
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
  status(label: string): Promise<ServiceStatus>;
  listManaged(): Promise<string[]>;
}
