/** The list of connections: how it is grouped, searched and ordered. */
import type { ItemSummary, Project } from "../api";
import { ENGINES, environmentLabel } from "./engines";

export interface Group {
  id: string;
  label: string;
  items: ItemSummary[];
}

export interface Search {
  text: string;
  environment: string;
}

const weight: Record<string, number> = { production: 0, staging: 1, development: 2, none: 3 };

/** Every word has to be somewhere: name, address, engine, project, tag. */
export function found(item: ItemSummary, project: string, { text, environment }: Search): boolean {
  if (environment && item.environment !== environment) return false;
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const where = [item.name, item.detail, item.engine ? ENGINES[item.engine].label : "", project, item.folder, environmentLabel(item.environment), ...item.tags]
    .join(" ")
    .toLowerCase();
  return words.every((w) => where.includes(w));
}

const inOrder = (a: ItemSummary, b: ItemSummary): number =>
  a.folder.localeCompare(b.folder) || (weight[a.environment] ?? 3) - (weight[b.environment] ?? 3) || a.name.localeCompare(b.name, "en", { numeric: true });

/** Favourites first, then a group for each project, then what has none. */
export function groups(items: readonly ItemSummary[], projects: readonly Project[], search: Search): Group[] {
  const names = new Map(projects.map((p) => [p.id, p.name]));
  const mine = items.filter((i) => i.kind === "database" && found(i, names.get(i.project_id ?? "") ?? "", search));
  const all: Group[] = [
    { id: "favorites", label: "Favourites", items: mine.filter((i) => i.favorite).sort(inOrder) },
    ...[...projects]
      .sort((a, b) => a.name.localeCompare(b.name, "en"))
      .map((p) => ({ id: p.id, label: p.name, items: mine.filter((i) => !i.favorite && i.project_id === p.id).sort(inOrder) })),
    { id: "none", label: "No project", items: mine.filter((i) => !i.favorite && !names.has(i.project_id ?? "")).sort(inOrder) },
  ];
  return all.filter((g) => g.items.length);
}

/** The last used ones, for a list long enough to need it. */
export function recent(items: readonly ItemSummary[], most = 4): ItemSummary[] {
  const mine = items.filter((i) => i.kind === "database");
  if (mine.length <= most + 2) return [];
  return mine
    .filter((i) => i.last_used_at !== null)
    .sort((a, b) => b.last_used_at! - a.last_used_at!)
    .slice(0, most);
}
