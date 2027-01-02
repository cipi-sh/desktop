/** What the vault's lists show, as pure functions of the items. */
import type { ItemKind, ItemSummary, Project } from "./api";
import { ENGINES, ENVIRONMENTS, KINDS, SECRET_KINDS } from "./kinds";

export type Section = "all" | "favourites" | "recent" | "login" | "token" | "note" | "trash";
export type Sort = "name" | "used" | "changed" | "created";

export interface ListFilters {
  text: string;
  kind: ItemKind | null;
  /** A project's id; "" for the items without one; null for all. */
  project: string | null;
  folder: string | null;
  tag: string | null;
}

export const NO_FILTERS: ListFilters = { text: "", kind: null, project: null, folder: null, tag: null };

/** How many items "Recent" remembers. */
const RECENT = 40;

/** When an item last mattered: used, or else changed. */
export function lastSeen(item: ItemSummary): number {
  return Math.max(item.last_used_at ?? 0, item.updated_at);
}

const byName = (a: ItemSummary, b: ItemSummary): number =>
  a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });

export function sectionItems(items: readonly ItemSummary[], section: Section): ItemSummary[] {
  if (section === "all" || section === "trash") return [...items];
  const secret = items.filter((i) => SECRET_KINDS.includes(i.kind));
  if (section === "favourites") return secret.filter((i) => i.favorite);
  if (section === "recent") {
    return secret
      .filter((i) => i.last_used_at !== null)
      .sort((a, b) => (b.last_used_at ?? 0) - (a.last_used_at ?? 0))
      .slice(0, RECENT);
  }
  return items.filter((i) => i.kind === section);
}

function haystack(item: ItemSummary, projects: ReadonlyMap<string, Project>): string {
  const project = item.project_id ? projects.get(item.project_id)?.name : "";
  return [
    item.name,
    item.detail,
    item.url,
    item.folder,
    project,
    KINDS[item.kind].many,
    item.engine && ENGINES[item.engine],
    ENVIRONMENTS[item.environment],
    ...item.tags,
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
}

/** Every word typed must be somewhere; items named so come first. */
export function searchItems(
  items: readonly ItemSummary[],
  text: string,
  projects: ReadonlyMap<string, Project>,
): ItemSummary[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...items];
  const found = items.filter((item) => {
    const hay = haystack(item, projects);
    return words.every((word) => hay.includes(word));
  });
  const named = (item: ItemSummary): number => {
    const name = item.name.toLowerCase();
    if (name.startsWith(words[0])) return 0;
    return words.every((word) => name.includes(word)) ? 1 : 2;
  };
  return found
    .map((item, at) => ({ item, at, rank: named(item) }))
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .map(({ item }) => item);
}

export function filterItems(items: readonly ItemSummary[], filters: ListFilters): ItemSummary[] {
  return items.filter(
    (item) =>
      (filters.kind === null || item.kind === filters.kind) &&
      (filters.project === null || (item.project_id ?? "") === filters.project) &&
      (filters.folder === null || item.folder === filters.folder || item.folder.startsWith(`${filters.folder}/`)) &&
      (filters.tag === null || item.tags.some((tag) => tag.toLowerCase() === filters.tag?.toLowerCase())),
  );
}

export function sortItems(items: readonly ItemSummary[], sort: Sort): ItemSummary[] {
  const by = {
    name: byName,
    used: (a: ItemSummary, b: ItemSummary) => (b.last_used_at ?? 0) - (a.last_used_at ?? 0) || byName(a, b),
    changed: (a: ItemSummary, b: ItemSummary) => b.updated_at - a.updated_at || byName(a, b),
    created: (a: ItemSummary, b: ItemSummary) => b.created_at - a.created_at || byName(a, b),
  }[sort];
  return [...items].sort(by);
}

export function hasFilters(filters: ListFilters): boolean {
  return filters.kind !== null || filters.project !== null || filters.folder !== null || filters.tag !== null;
}

/** The labels in use, most used first. */
export function tagsOf(items: readonly ItemSummary[]): string[] {
  const counts = new Map<string, { tag: string; n: number }>();
  for (const tag of items.flatMap((i) => i.tags)) {
    const entry = counts.get(tag.toLowerCase());
    if (entry) entry.n += 1;
    else counts.set(tag.toLowerCase(), { tag, n: 1 });
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag)).map((entry) => entry.tag);
}

/** The folders of a project, parents included: `Servers`, `Servers/EU`. */
export function foldersOf(items: readonly ItemSummary[], projectId: string | null): string[] {
  const out = new Set<string>();
  for (const item of items) {
    if (item.project_id !== projectId || !item.folder) continue;
    const parts = item.folder.split("/");
    parts.forEach((_, n) => out.add(parts.slice(0, n + 1).join("/")));
  }
  return [...out].sort((a, b) => a.localeCompare(b));
}

/** The usernames in use, most used first: a new login is likely one of them. */
export function usernamesOf(items: readonly ItemSummary[]): string[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (item.kind === "login" && item.detail) counts.set(item.detail, (counts.get(item.detail) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
}

/** The second line of a row, without what no one reads there: the path of a
 *  token's page, most of a fingerprint. */
export function shortDetail(item: Pick<ItemSummary, "kind" | "detail">): string {
  if (item.kind === "token") return item.detail.replace(/^[a-z]+:\/\//i, "").replace(/\/.*$/, "");
  if (item.kind === "ssh_key" && item.detail.length > 20) return `${item.detail.slice(0, 16)}…`;
  return item.detail;
}

/** Whole days until a `YYYY-MM-DD`, negative once it is past. */
export function daysUntil(day: string, now: Date = new Date()): number {
  const [year, month, date] = day.split("-").map(Number);
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((new Date(year, month - 1, date).getTime() - midnight) / 86_400_000);
}

/** What to say of a token's last day, and whether it is worth a warning. */
export function expiry(day: string, now: Date = new Date()): { text: string; soon: boolean; past: boolean } {
  const days = daysUntil(day, now);
  if (days < -1) return { text: `Expired ${-days} days ago`, soon: true, past: true };
  if (days === -1) return { text: "Expired yesterday", soon: true, past: true };
  if (days === 0) return { text: "Expires today", soon: true, past: false };
  if (days === 1) return { text: "Expires tomorrow", soon: true, past: false };
  return { text: `Expires in ${days} days`, soon: days <= 14, past: false };
}

/** The rows from `from` to `to`, both included, whichever comes first. */
export function range(ids: readonly string[], from: string, to: string): string[] {
  const a = ids.indexOf(from);
  const b = ids.indexOf(to);
  if (a < 0 || b < 0) return b < 0 ? [] : [to];
  return ids.slice(Math.min(a, b), Math.max(a, b) + 1);
}

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** `3 Feb 2026`. */
export function onDay(epochSeconds: number): string {
  return day.format(new Date(epochSeconds * 1000));
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
