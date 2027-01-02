/** The typed client of what the sites say about themselves
 *  (`src-tauri/src/areas/observe.rs`). */
import { call } from "@/ipc/client";

export type App = "laravel" | "symfony" | "wordpress" | "codeigniter" | "cakephp" | "drupal" | "php" | "node" | "go" | "rust" | "python" | "ruby" | "other";

export const LEVELS = ["debug", "info", "notice", "warning", "error", "critical"] as const;
export type Level = (typeof LEVELS)[number];

export interface Frame {
  file: string;
  line: number;
  call: string;
  /** Of the site, and not of a package. */
  ours: boolean;
}
export interface Thrown {
  /** Empty for an error that has no class. */
  class: string;
  message: string;
  file: string;
  line: number;
}
export interface Entry {
  offset: number;
  site: string | null;
  at: number | null;
  level: Level;
  channel: string;
  message: string;
  context: string;
  thrown: Thrown | null;
  stack: Frame[];
}
export interface Log {
  /** The last first. */
  entries: Entry[];
  from: number;
  to: number;
}
export interface Source {
  /** Null for what PHP writes for every site. */
  site: string | null;
  name: string;
  path: string;
  bytes: number;
  at: number;
}
export interface Fault {
  key: string;
  site: string;
  thrown: Thrown;
  level: Level;
  count: number;
  first: number | null;
  last: number | null;
  /** The last first, at most fifty. */
  times: number[];
  source: string;
  source_name: string;
  shared: boolean;
  offset: number;
}
export interface Taken {
  name: string;
  site: string | null;
  kind: "php" | "service" | "site" | "cipi";
  processes: number;
  /** Two processors that are full are 200. */
  cpu: number;
  memory: number;
  since: number;
}
export interface Machine {
  cores: number;
  memory: number;
  /** Its size, and what is free. */
  disk: [number, number] | null;
  samples: { at: number; cpu: number; memory: number }[];
  taken: Taken[];
}

export const appsOf = (): Promise<{ site: string; app: App }[]> => call("observe_apps");
export const faultsOf = (site: string | null, since: number): Promise<Fault[]> => call("observe_faults", { site, since });
export const logsOf = (site: string | null): Promise<Source[]> => call("observe_logs", { site });
export const readLog = (log: Pick<Source, "site" | "path">, before: number | null): Promise<Log> => call("observe_log", { site: log.site, path: log.path, before });
export const entryOf = (fault: Fault): Promise<Entry | null> => call("observe_entry", { site: fault.shared ? null : fault.site, path: fault.source, offset: fault.offset });
export const emptyLog = (log: Pick<Source, "site" | "path">): Promise<void> => call("observe_empty_log", { site: log.site, path: log.path });
export const machine = (): Promise<Machine> => call("observe_machine");
