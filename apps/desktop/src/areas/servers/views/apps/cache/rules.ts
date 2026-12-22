import { count } from "../../../lib/format";

export interface PageCache {
  /** False for an app with a server of its own. */
  supported?: boolean;
  enabled?: boolean;
  active?: boolean;
  ttl?: string;
  size?: string;
  storage?: "disk" | "memory";
  in_memory?: boolean;
  memory?: { tmpfs_mb?: number; ram_mb?: number; limit_mb?: number; others_mb?: number } | null;
  clear_on_deploy?: boolean;
  exclude?: string[];
  exclude_max?: number;
  cookies?: string[];
  cookies_max?: number;
  params?: string[];
  params_max?: number;
  warm?: boolean;
  warm_max?: number;
  files?: number;
  bytes?: number;
  suspended?: boolean;
  clear_command?: string;
}

export interface ObjectCache {
  supported?: boolean;
  wordpress?: boolean;
  enabled?: boolean;
  memory?: string;
  config?: { state?: string; conflict?: string | null } | null;
  dropin?: string;
  instance?: string | null;
  used_memory?: string;
  keys?: number;
  hit_ratio?: number | null;
  ram?: { limit_mb?: number; others_mb?: number } | null;
}

export const TTLS = ["1m", "5m", "10m", "30m", "1h", "6h", "1d", "7d"];
export const SIZES = ["128m", "256m", "512m", "1g", "2g", "5g"];
export const MEMORIES = ["32mb", "64mb", "128mb", "256mb", "512mb", "1gb"];

const UNITS: Record<string, string> = { s: "second", m: "minute", h: "hour", d: "day" };
export function ttlLabel(ttl: string): string {
  const hit = /^(\d+)([smhd])$/.exec(ttl);
  return hit ? count(Number(hit[1]), UNITS[hit[2] ?? ""] ?? "") : ttl;
}
export function sizeLabel(value: string): string {
  const hit = /^(\d+)(m|g)b?$/i.exec(value);
  return hit ? `${hit[1]} ${hit[2]?.toLowerCase() === "g" ? "GB" : "MB"}` : value;
}
const megabytes = (value: string): number => {
  const hit = /^(\d+)(m|g)b?$/i.exec(value);
  return hit ? Number(hit[1]) * (hit[2]?.toLowerCase() === "g" ? 1024 : 1) : 0;
};
/** The choices, with the one in use when somebody set another by hand. */
export const choices = (all: readonly string[], now: string, label: (value: string) => string): { value: string; label: string }[] =>
  [...all, ...(now && !all.includes(now) ? [now] : [])].map((value) => ({ value, label: label(value) }));

/** What a cache in memory takes: the pages, and room for those being written. */
export const memoryOf = (size: string): number => megabytes(size) + Math.max(Math.floor(megabytes(size) / 4), 32);

const unique = (list: string[]): string[] => [...new Set(list)];
const words = (text: string): string[] => text.split(/[\s,]+/).filter(Boolean);

export const parsePaths = (text: string): string[] => unique(words(text).map((path) => `/${path.replace(/^\/+/, "")}`.replace(/\*{2,}/g, "*")));
export function pathsProblem(paths: readonly string[], max = 50): string | null {
  if (paths.length > max) return `${max} paths at most. One with a * covers many, such as /shop/*.`;
  if (paths.includes("/*")) return "/* is every page. Turn the cache off instead.";
  const wrong = paths.find((path) => !/^\/[A-Za-z0-9._~%/*-]{0,127}$/.test(path));
  return wrong ? `${wrong.slice(0, 60)} is not a path. Letters, digits and . _ ~ % - / with * for anything.` : null;
}

export const parseNames = (text: string): string[] => unique(words(text));
export function cookiesProblem(names: readonly string[], max = 20): string | null {
  if (names.length > max) return `${max} cookies at most. One with a * at the end covers a family, such as pll_*.`;
  if (names.includes("*")) return "* is every cookie. Name the one that changes the page.";
  const wrong = names.find((name) => !/^[A-Za-z0-9_-]{1,64}\*?$/.test(name));
  return wrong ? `${wrong.slice(0, 60)} is not the name of a cookie. Letters, digits, _ and -, with a * at the end for a family.` : null;
}
export function paramsProblem(names: readonly string[], max = 20): string | null {
  if (names.length > max) return `${max} parameters at most.`;
  const wrong = names.find((name) => !/^[A-Za-z0-9_-]{1,64}\*?$/.test(name));
  return wrong ? `${wrong.slice(0, 60)} is not the name of a parameter.` : null;
}

export const parsePages = (text: string): string[] =>
  unique(
    words(text).map((page) => {
      const all = page.endsWith("*");
      const clean = page.replace(/\*+$/, "").replace(/[?#].*$/, "");
      return `${/^https?:\/\//i.test(clean) || clean.startsWith("/") ? clean : `/${clean}`}${all ? "*" : ""}`;
    }),
  );
export function pagesProblem(pages: readonly string[]): string | null {
  if (pages.length > 500) return "500 pages at a time. One with a * covers many, such as /blog/*.";
  const wrong = pages.find((page) => !/^(https?:\/\/[A-Za-z0-9.-]{1,253}(:[0-9]{1,5})?)?\/[A-Za-z0-9._~%:@!,;=+/-]{0,2047}\*?$/.test(page));
  return wrong ? `${wrong.slice(0, 60)} is not a page. A path such as /blog/post/, or /blog/* for all under it.` : null;
}

export type ObjectState = "unsupported" | "not-wordpress" | "off" | "disabled" | "stopped" | "config" | "ready" | "plugin" | "other-dropin";

/** Where WordPress stands with its object cache: Valkey, its lines in
 *  wp-config.php and the plugin's drop-in all have to be there. */
export function objectState(status: ObjectCache | null): ObjectState {
  if (!status?.supported) return "unsupported";
  if (!status.wordpress) return "not-wordpress";
  const config = status.config?.state || "none";
  if (!status.enabled) return config === "disabled" ? "disabled" : "off";
  if (status.instance !== "running") return "stopped";
  if (config !== "on") return "config";
  if (status.dropin === "redis-cache") return "ready";
  return !status.dropin || status.dropin === "none" ? "plugin" : "other-dropin";
}
