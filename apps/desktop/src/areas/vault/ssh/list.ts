import { address, type PastedAddress } from "./lib";
import type { Connection } from "./useSsh";

/** Whether a connection has all the words typed: in its name, its address, its
 *  project, its environment or its tags. */
export function matchesConnection(c: Connection, query: string, project = ""): boolean {
  const environment = c.environment === "none" ? "" : c.environment;
  const text = [c.name, address(c), project, c.folder, environment, ...c.tags].join(" ").toLowerCase();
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
  label: string;
  items: Connection[];
}

const byName = (a: Connection, b: Connection): number => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" });

/** The favourites, then each project, then those without one. Every connection
 *  is in exactly one group, so none is missed and none is counted twice. */
export function groupConnections(
  found: readonly Connection[],
  projectName: (id: string | null) => string | undefined,
): ConnectionGroup[] {
  const favourites: ConnectionGroup = { key: "favourites", label: "Favourites", items: [] };
  const loose: ConnectionGroup = { key: "", label: "", items: [] };
  const projects = new Map<string, ConnectionGroup>();
  for (const c of [...found].sort(byName)) {
    const label = projectName(c.project_id);
    if (c.favorite) favourites.items.push(c);
    else if (!label || !c.project_id) loose.items.push(c);
    else {
      const group = projects.get(c.project_id) ?? { key: c.project_id, label, items: [] };
      group.items.push(c);
      projects.set(c.project_id, group);
    }
  }
  const named = [...projects.values()].sort((a, b) => a.label.localeCompare(b.label, "en", { sensitivity: "base" }));
  const groups = [favourites, ...named, loose].filter((g) => g.items.length);
  if (loose.items.length) loose.label = groups.length > 1 ? "No project" : "Connections";
  return groups;
}

/** The servers connected to last, the latest first. */
export function recentConnections(list: readonly Connection[], most = 6): Connection[] {
  return list
    .filter((c) => c.last_used_at !== null)
    .sort((a, b) => (b.last_used_at ?? 0) - (a.last_used_at ?? 0))
    .slice(0, most);
}
