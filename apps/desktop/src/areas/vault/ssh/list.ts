import { address, type PastedAddress } from "./lib";
import type { Connection } from "./useSsh";

export type ListFilter = "all" | "favourites" | "recent" | "production";

/** Whether a connection is under a filter and has all the words typed. */
export function matchesConnection(c: Connection, filter: ListFilter, query: string, project = ""): boolean {
  if (filter === "favourites" && !c.favorite) return false;
  if (filter === "recent" && c.last_used_at === null) return false;
  if (filter === "production" && c.environment !== "production") return false;
  const text = [c.name, address(c), project, c.folder, ...c.tags].join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** The saved connection a typed address stands for, if there is one. */
export function savedAs(list: readonly Connection[], typed: PastedAddress | null): Connection | undefined {
  if (!typed) return undefined;
  const wanted = address({ host: typed.host, port: typed.port ?? 22, username: typed.username ?? "" }).toLowerCase();
  return list.find((c) => address(c).toLowerCase() === wanted);
}

export interface ConnectionGroup {
  key: string;
  /** Empty for a list without headings. */
  label: string;
  items: Connection[];
}

/** Connections by project, those without one last; recent ones by when. */
export function groupConnections(
  found: readonly Connection[],
  filter: ListFilter,
  projectName: (id: string | null) => string | undefined,
): ConnectionGroup[] {
  if (filter === "recent") {
    const items = [...found].sort((a, b) => (b.last_used_at ?? 0) - (a.last_used_at ?? 0));
    return items.length ? [{ key: "recent", label: "", items }] : [];
  }
  const groups = new Map<string, ConnectionGroup>();
  for (const c of [...found].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))) {
    const label = projectName(c.project_id) ?? "";
    const key = label ? (c.project_id ?? "") : "";
    const group = groups.get(key) ?? { key, label, items: [] };
    group.items.push(c);
    groups.set(key, group);
  }
  const sorted = [...groups.values()].sort(
    (a, b) => Number(a.label === "") - Number(b.label === "") || a.label.localeCompare(b.label, "en"),
  );
  return sorted.map((g) => ({ ...g, label: g.label || (sorted.length > 1 ? "No project" : "") }));
}
