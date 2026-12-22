/** The rows of the schema tree, as a flat list so that it can be windowed. */
import type { Objects, Routine, SavedQuery, TableEntry, Trigger } from "./api";

export type TreeRow =
  | { kind: "group"; id: string; label: string; count: number; folded: boolean; mono: boolean }
  | { kind: "table"; id: string; table: TableEntry }
  | { kind: "routine"; id: string; routine: Routine; label: string }
  | { kind: "trigger"; id: string; trigger: Trigger; label: string }
  | { kind: "query"; id: string; query: SavedQuery };

/** The groups that start folded: rarely what one is after. */
const QUIET = ["routines", "triggers"];

/** Whether a name has the letters of the filter: every word of it, anywhere. */
export function matches(name: string, filter: string): boolean {
  const text = name.toLowerCase();
  return filter
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

const byName = <T extends { name: string }>(a: T, b: T): number => a.name.localeCompare(b.name, "en", { numeric: true });

/**
 * One group for the tables and one for the views, or one for each schema when
 * there are several; then what else there is. `folded` holds the groups that
 * are not as they start. While filtering, everything found is shown.
 */
export function treeRows(
  objects: Objects | null,
  queries: SavedQuery[],
  filter: string,
  folded: string[],
): TreeRow[] {
  const rows: TreeRow[] = [];
  const words = filter.trim();
  const add = (id: string, label: string, mono: boolean, children: TreeRow[]): void => {
    if (!children.length) return;
    const shut = !words && folded.includes(id) !== QUIET.includes(id);
    rows.push({ kind: "group", id, label, count: children.length, folded: shut, mono });
    if (!shut) rows.push(...children);
  };
  const tableRow = (table: TableEntry): TreeRow => ({ kind: "table", id: `table:${table.schema}.${table.name}`, table });
  const several = (objects?.schemas.length ?? 0) > 1;
  const place = (schema: string, name: string): string => (several && schema ? `${schema}.${name}` : name);

  if (objects) {
    const tables = objects.tables
      .filter((t) => matches(place(t.schema, t.name), words))
      .sort(byName);
    if (several) {
      for (const schema of objects.schemas) {
        add(`schema:${schema}`, schema, true, tables.filter((t) => t.schema === schema).map(tableRow));
      }
    } else {
      add("tables", "Tables", false, tables.filter((t) => t.kind === "table" || t.kind === "foreign").map(tableRow));
      add("views", "Views", false, tables.filter((t) => t.kind !== "table" && t.kind !== "foreign").map(tableRow));
    }
    const routines = objects.routines.filter((r) => matches(place(r.schema, r.name), words)).sort(byName);
    add(
      "routines",
      "Routines",
      false,
      routines.map((r) => ({
        kind: "routine",
        id: `routine:${r.schema}.${r.name}(${r.arguments})`,
        routine: r,
        label: place(r.schema, r.name),
      })),
    );
    const triggers = objects.triggers.filter((t) => matches(place(t.schema, t.name), words)).sort(byName);
    add(
      "triggers",
      "Triggers",
      false,
      triggers.map((t) => ({
        kind: "trigger",
        id: `trigger:${t.schema}.${t.table}.${t.name}`,
        trigger: t,
        label: place(t.schema, t.name),
      })),
    );
  }
  const saved = queries.filter((q) => matches(q.name, words));
  add("queries", "Saved queries", false, saved.map((query) => ({ kind: "query", id: `query:${query.id}`, query })));
  return rows;
}

/** "1.2k", for the numbers beside the names. */
export function shortCount(n: number): string {
  if (n < 1000) return String(n);
  const units: [number, string][] = [
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "k"],
  ];
  const [size, unit] = units.find(([s]) => n >= s)!;
  const value = n / size;
  return `${value < 10 ? value.toFixed(1).replace(/\.0$/, "") : Math.floor(value)}${unit}`;
}
