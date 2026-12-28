/**
 * The typed client of the Toolbox: `src-tauri/src/areas/toolbox.rs`, and the
 * wire types of `crates/cipi-checks`. Only what needs the network, the files or
 * the ports of this computer goes there; every other tool works in the window.
 */
import { call } from "@/ipc/client";

export interface Ask {
  url: string;
  method?: string;
  headers?: [string, string][];
  body?: string | null;
  follow?: boolean;
}

export interface Hop {
  url: string;
  status: number;
  to: string;
}

export interface Certificate {
  subject: string | null;
  issuer: string;
  names: string[];
  /** Unix seconds. */
  from: number;
  until: number;
  key: string;
  sha256: string;
  trusted: boolean;
  problem: string | null;
}

export interface Exchange {
  url: string;
  hops: Hop[];
  status: number;
  reason: string;
  version: string;
  headers: [string, string][];
  body: string;
  text: boolean;
  transferred: number;
  size: number;
  cut: boolean;
  /** Milliseconds. */
  timing: { first_byte: number; total: number };
  certificate: Certificate | null;
}

export interface DnsRecord {
  name: string;
  kind: string;
  ttl: number;
  value: string;
}

export interface DnsAnswer {
  kind: string;
  records: DnsRecord[];
  problem: string | null;
}

export type Resolver = "cloudflare" | "google";

export type Knock = { state: "open"; millis: number } | { state: "closed" } | { state: "silent" };

export interface Holder {
  port: number;
  pid: number | null;
  program: string | null;
  addresses: string[];
}

export interface EnvComparison {
  absent: boolean;
  missing: string[];
  unlisted: string[];
  empty: string[];
  repeated: string[];
  exposed: string[];
}

export interface ProjectVersion {
  /** As endoflife.date names it. */
  product: string;
  name: string;
  version: string;
  from: string;
}

export interface Project {
  env: EnvComparison | null;
  versions: ProjectVersion[];
  composer: boolean;
  lockfiles: string[];
}

export type Severity = "critical" | "high" | "moderate" | "low" | "unknown";

export interface Advisory {
  id: string;
  cve: string | null;
  package: { ecosystem: string; name: string; version: string; dev: boolean };
  summary: string;
  severity: Severity;
  fixed: string | null;
}

export interface Audit {
  advisories: Advisory[];
  asked: number;
  private: number;
}

/** A release of a product, as endoflife.date describes it. */
export interface Release {
  cycle: string;
  eol: string | boolean;
  support?: string | boolean;
  latest?: string;
  releaseDate?: string;
}

export type Algorithm = "bcrypt" | "argon2id";

export const request = (ask: Ask): Promise<Exchange> => call("toolbox_request", { ask });
export const certificateAt = (host: string, port: number): Promise<Certificate> => call("toolbox_certificate", { host, port });
export const dns = (name: string, kinds: readonly string[], resolver: Resolver): Promise<DnsAnswer[]> => call("toolbox_dns", { name, kinds, resolver });
export const registration = (domain: string): Promise<unknown> => call("toolbox_registration", { domain });
export const lifecycle = (product: string): Promise<Release[] | null> => call("toolbox_lifecycle", { product });
export const knock = (host: string, port: number): Promise<Knock> => call("toolbox_knock", { host, port });
export const listening = (): Promise<Holder[]> => call("toolbox_listening");
export const hashPassword = (password: string, algorithm: Algorithm, rounds: number): Promise<string> =>
  call("toolbox_password_hash", { password, algorithm, rounds });
export const verifyPassword = (password: string, hash: string): Promise<boolean> => call("toolbox_password_verify", { password, hash });
export const project = (path: string): Promise<Project> => call("toolbox_project", { path });
export const audit = (path: string): Promise<Audit> => call("toolbox_audit", { path });
