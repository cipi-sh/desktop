/** What the page of a project gathers. */
import { ref } from "vue";

import type { Environment, ItemKind, ItemSummary } from "./api";

/** Set by the page of a project to have the sidebar rename it in place. */
export const projectToRename = ref<string | null>(null);

export interface ProjectPart {
  kind: ItemKind;
  title: string;
  items: ItemSummary[];
}

const TITLES: [ItemKind, string][] = [
  ["ssh", "Servers"],
  ["database", "Databases"],
  ["login", "Passwords"],
  ["token", "Tokens"],
  ["note", "Notes"],
  ["ssh_key", "SSH keys"],
];

const NEAREST: Record<Environment, number> = { production: 0, staging: 1, development: 2, none: 3 };

/** The items by kind, production first; tokens by how soon they expire. */
export function projectParts(items: readonly ItemSummary[]): ProjectPart[] {
  const by = (a: ItemSummary, b: ItemSummary): number =>
    NEAREST[a.environment] - NEAREST[b.environment] ||
    (a.expires_on ?? "9999").localeCompare(b.expires_on ?? "9999") ||
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  return TITLES.map(([kind, title]) => ({ kind, title, items: items.filter((i) => i.kind === kind).sort(by) })).filter(
    (part) => part.items.length > 0,
  );
}
