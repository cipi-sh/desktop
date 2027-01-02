/** The typed client of the watch over the sites (`src-tauri/src/areas/security.rs`). */
import { call } from "@/ipc/client";

export const STAGES = ["dependencies", "secrets", "settings", "code", "exposure"] as const;
export type Stage = (typeof STAGES)[number];
export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface Finding {
  id: string;
  /** What `lib/advice.ts` explains it by. */
  rule: string;
  source: "checkpoint" | "osv" | "wordpress" | "cipi";
  stage: Stage;
  severity: Severity;
  /** As it should be on this computer, and a problem once it is online. */
  online: boolean;
  title: string;
  detail: string | null;
  place: { path: string; line: number | null } | null;
  package: { ecosystem: string; name: string; version: string; fixed: string | null; dev: boolean } | null;
  more: string[];
  link: string | null;
  /** When it was first found, in seconds. */
  since: number;
  seen: boolean;
  ignored: { at: number; why: string } | null;
}
export interface StageReport {
  stage: Stage;
  state: "done" | "partial";
  took: number;
  looked: string | null;
  problem: string | null;
}
export interface Solved {
  title: string;
  about: string | null;
  severity: Severity;
  at: number;
}
export type Cause = "asked" | "time" | "change";
export interface Report {
  site: string;
  started: number;
  ended: number;
  cause: Cause;
  checkpoint: string | null;
  stages: StageReport[];
  findings: Finding[];
  solved: Solved[];
}
export interface Running {
  site: string;
  cause: Cause;
  started: number;
  stage: Stage;
  note: string | null;
  done: StageReport[];
}
export interface Watch {
  on: boolean;
  /** Hours. */
  every: number;
  changes: boolean;
  tell: boolean;
  skip: string[];
  addresses: Record<string, string>;
}
export interface State {
  watch: Watch;
  reports: Report[];
  running: Running | null;
  queue: string[];
}

export const readState = (): Promise<State> => call("security_state");
export const scan = (sites: string[]): Promise<void> => call("security_scan", { sites });
export const stop = (): Promise<void> => call("security_stop");
export const keepWatch = (watch: Watch): Promise<void> => call("security_watch", { watch });
/** Leaves findings alone. With no reason, looks at them again. */
export const ignore = (site: string, ids: string[], why: string | null): Promise<void> => call("security_ignore", { site, ids, why });
export const seen = (site: string): Promise<void> => call("security_seen", { site });
