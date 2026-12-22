/** How the numbers and dates of a server are written. */
import { humaniseAgo } from "@/lib/utils";

/** `Number(value)` when it is a number, or a string holding one. */
export function num(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** A server says yes in several ways: `true`, `"true"`, `1`, `"1"`, `"on"`. */
export function flag(value: unknown): boolean {
  return value === true || value === 1 || ["true", "1", "on", "yes"].includes(String(value).toLowerCase());
}

export function str(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

/** 1536 → `1.5 KB`. Base 1024, as `df -h` and `free -h`. */
export function size(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return "-";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let value = Math.abs(bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${bytes < 0 ? "-" : ""}${value.toFixed(digits).replace(/\.0$/, "")} ${units[unit]}`;
}

export const sizeKb = (kb: number | null | undefined): string => size(kb == null ? null : kb * 1024);
export const sizeMb = (mb: number | null | undefined): string => size(mb == null ? null : mb * 1024 * 1024);

/** `5.1 / 7.8 GB`: a part of a whole, short enough for a narrow column. */
export function sizeOf(usedMb: number | null, totalMb: number | null): string {
  if (usedMb === null || totalMb === null) return "";
  const [used, total] = [sizeMb(usedMb), sizeMb(totalMb)];
  const unit = total.slice(total.indexOf(" "));
  return used.endsWith(unit) ? `${used.slice(0, -unit.length)} / ${total}` : `${used} / ${total}`;
}

export function count(n: number, word: string, plural = `${word}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? word : plural}`;
}

/** Reads any date a server writes: ISO, `2026-11-27 10:05:00`, unix seconds. */
export function date(value: unknown): Date | null {
  const n = num(value);
  if (n !== null) return n > 0 ? new Date(n > 1e12 ? n : n * 1000) : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = new Date(value.trim().replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d)/, "$1T$2"));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const MOMENT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const FULL = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "medium" });

export const day = (value: unknown): string => (date(value) ? DAY.format(date(value) as Date) : "-");
export const moment = (value: unknown): string => (date(value) ? MOMENT.format(date(value) as Date) : "-");
export const fullDate = (value: unknown): string => (date(value) ? FULL.format(date(value) as Date) : "");
export const ago = (value: unknown): string => (date(value) ? humaniseAgo((date(value) as Date).getTime() / 1000) : "never");

/** Days from now, negative when it is past. */
export function daysUntil(value: unknown, now = Date.now()): number | null {
  const at = date(value);
  return at ? Math.floor((at.getTime() - now) / 86_400_000) : null;
}

/** 54s, 1m 2s, 1h 5m: what Cipi writes. */
export function duration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "-";
  const s = Math.max(0, Math.floor(seconds));
  const two = (a: string, b: number, unit: string): string => (b > 0 ? `${a} ${b}${unit}` : a);
  if (s < 60) return `${s}s`;
  if (s < 3600) return two(`${Math.floor(s / 60)}m`, s % 60, "s");
  if (s < 86_400) return two(`${Math.floor(s / 3600)}h`, Math.floor((s % 3600) / 60), "m");
  return two(`${Math.floor(s / 86_400)}d`, Math.floor((s % 86_400) / 3600), "h");
}

/** Splits what someone typed or pasted into its items: lines, commas, spaces. */
export function items(value: string): string[] {
  return [...new Set(value.split(/[\s,;]+/).filter(Boolean))];
}
