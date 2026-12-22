import { ago } from "./format";
import type { Tone } from "../ui/Status.vue";

/** One server behind a balancer. Without an `id` it is not applied yet. */
export interface Backend {
  id?: number;
  address: string;
  port: number;
  label: string;
  weight: number;
  backup: boolean;
  drain: boolean;
  max_conns: number;
}
export interface LiveBackend extends Backend {
  state?: "up" | "down" | "drained" | "unchecked" | string;
  code?: number | null;
  ms?: number | null;
  checked_at?: string | null;
}
export interface Health {
  path: string;
  expect: string;
  interval: number;
  rise: number;
  fall: number;
  timeout: number;
}
export interface Balancer {
  name: string;
  mode: "http" | "tcp";
  domain?: string | null;
  port?: number | null;
  url?: string | null;
  aliases?: string[];
  scheme?: string;
  method: string;
  backends: LiveBackend[];
  health: Health | null;
  canary: { backend: number; percent: number } | null;
  routes: { path: string; backends: number[] }[];
  options: Record<string, string | number>;
  allow?: string[];
  proxy_protocol?: boolean;
  force_https?: boolean;
  tls?: boolean;
  maintenance?: boolean;
  failsafe?: boolean;
  created_at?: string;
  trust_command?: string | null;
}

/** The part that can be changed; it is sent back whole or in the parts that changed. */
export interface Config {
  aliases?: string[];
  scheme?: string;
  force_https?: boolean;
  allow?: string[];
  proxy_protocol?: boolean;
  method: string;
  backends: Backend[];
  health: Health | null;
  canary: { backend: number; percent: number } | null;
  routes: { path: string; backends: number[] }[];
  options: Record<string, string | number>;
}

export const METHODS: Record<Balancer["mode"], { value: string; label: string }[]> = {
  http: [
    { value: "round-robin", label: "In turn, by weight" },
    { value: "least-conn", label: "To the one with the fewest open requests" },
    { value: "sticky", label: "A visitor always to the same one, by a cookie" },
    { value: "ip-hash", label: "A visitor always to the same one, by address" },
    { value: "uri-hash", label: "A page always to the same one, for caches" },
    { value: "random", label: "The less busy of two at random" },
  ],
  tcp: [
    { value: "round-robin", label: "In turn, by weight" },
    { value: "least-conn", label: "To the one with the fewest open connections" },
    { value: "ip-hash", label: "A client always to the same one, by address" },
    { value: "random", label: "The less busy of two at random" },
  ],
};
export const methodLabel = (mode: Balancer["mode"], method: string): string => METHODS[mode].find((m) => m.value === method)?.label ?? method;
/** nginx has no spare server with these. */
export const NO_SPARE = ["ip-hash", "uri-hash", "random"];

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function configOf(b: Balancer): Config {
  return copy({
    ...(b.mode === "http" ? { aliases: b.aliases ?? [], scheme: b.scheme ?? "http", force_https: b.force_https === true } : { allow: b.allow ?? [], proxy_protocol: b.proxy_protocol === true }),
    method: b.method,
    backends: b.backends.map((x) => ({
      ...(x.id === undefined ? {} : { id: x.id }),
      address: x.address,
      port: x.port,
      label: x.label ?? "",
      weight: x.weight ?? 1,
      backup: x.backup === true,
      drain: x.drain === true,
      max_conns: x.max_conns ?? 0,
    })),
    health: b.health ?? null,
    canary: b.canary ?? null,
    routes: b.routes ?? [],
    options: b.options ?? {},
  });
}

export function changedParts(now: Config, before: Config): (keyof Config)[] {
  return (Object.keys(now) as (keyof Config)[]).filter((k) => JSON.stringify(now[k]) !== JSON.stringify(before[k]));
}

/** Takes a server out of the draft, and out of everything that names it. */
export function without(config: Config, index: number): Config {
  const gone = config.backends[index];
  if (!gone) return config;
  return {
    ...config,
    backends: config.backends.filter((_, i) => i !== index),
    canary: gone.id !== undefined && config.canary?.backend === gone.id ? null : config.canary,
    routes: config.routes.map((r) => ({ ...r, backends: r.backends.filter((id) => id !== gone.id) })).filter((r) => r.backends.length),
  };
}

export function parseBackends(typed: readonly string[], fallbackPort: number): Backend[] {
  return typed.map((v) => {
    const [address = "", port] = v.split(":");
    return { address, port: Number(port) || fallbackPort, label: "", weight: 1, backup: false, drain: false, max_conns: 0 };
  });
}

export function backendState(live: LiveBackend | undefined): { tone: Tone; word: string } {
  if (!live) return { tone: "idle", word: "Not applied yet" };
  switch (live.state) {
    case "up":
      return { tone: "ok", word: live.backup ? "Ready, as a spare" : "Serving" };
    case "down":
      return { tone: "bad", word: "Out, its check fails" };
    case "drained":
      return { tone: "warn", word: "Drained" };
    default:
      return { tone: "idle", word: "Not checked" };
  }
}
export const lastCheck = (live: LiveBackend | undefined): string =>
  live?.checked_at ? [live.code ? `HTTP ${live.code}` : null, live.ms == null ? null : `${live.ms} ms`, ago(live.checked_at)].filter(Boolean).join(", ") : "-";
