/** Ties that a database does not declare. Most of WordPress has no foreign key,
 *  and many Laravel projects leave them out: the names say what points where. */
import type { DiagramTable, ForeignKey } from "../api";

/** What WordPress never says, and its documentation does. */
const WORDPRESS: [table: string, column: string, to: string][] = [
  ["posts", "post_author", "users"],
  ["posts", "post_parent", "posts"],
  ["postmeta", "post_id", "posts"],
  ["usermeta", "user_id", "users"],
  ["comments", "comment_post_ID", "posts"],
  ["comments", "user_id", "users"],
  ["comments", "comment_parent", "comments"],
  ["commentmeta", "comment_id", "comments"],
  ["termmeta", "term_id", "terms"],
  ["term_taxonomy", "term_id", "terms"],
  ["term_relationships", "term_taxonomy_id", "term_taxonomy"],
  ["term_relationships", "object_id", "posts"],
  ["links", "link_owner", "users"],
];
const PEOPLE = /^(created|updated|deleted|edited|approved|assigned|invited|closed|sent|uploaded)_by$/i;

/** `int`, `text` or `uuid`: a number does not point at a text. */
function family(type: string): string {
  if (/int|serial|numeric|decimal/i.test(type)) return "number";
  return /uuid|char\((26|36)\)|ulid/i.test(type) ? "uuid" : "text";
}
function plurals(word: string): string[] {
  return [`${word}s`, `${word}es`, word.replace(/y$/i, "ies"), word, word === "person" ? "people" : "", word === "child" ? "children" : ""].filter(Boolean);
}

/** What the names of most tables begin with, as `wp_` does. */
export function prefixOf(names: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const name of names) {
    const start = /^[a-z0-9]+_/i.exec(name)?.[0];
    if (start) counts.set(start, (counts.get(start) ?? 0) + 1);
  }
  const [best] = [...counts].sort((a, b) => b[1] - a[1]);
  return best && names.length > 3 && best[1] >= names.length * 0.6 ? best[0] : "";
}

/** The ties the names tell, without those the database has already. */
export function guessed(tables: readonly DiagramTable[], links: readonly ForeignKey[]): ForeignKey[] {
  const real = tables.filter((t) => t.kind === "table");
  const out: ForeignKey[] = [];
  const told = new Set(links.flatMap((l) => l.columns.map((c) => `${l.schema}.${l.table}.${c}`)));
  for (const schema of new Set(real.map((t) => t.schema))) {
    const mine = real.filter((t) => t.schema === schema);
    const prefix = prefixOf(mine.map((t) => t.name));
    const byName = new Map(mine.map((t) => [(t.name.startsWith(prefix) ? t.name.slice(prefix.length) : t.name).toLowerCase(), t]));
    const wordpress = ["posts", "postmeta", "users", "usermeta", "terms"].every((n) => byName.has(n));

    const tie = (from: DiagramTable, column: string, to: DiagramTable | undefined): boolean => {
      const keys = to?.columns.filter((c) => c.primary) ?? [];
      const [key] = keys;
      const own = from.columns.find((c) => c.name === column);
      if (!to || !own || !key || keys.length > 1 || (from === to && own.primary) || family(own.type_name) !== family(key.type_name)) return false;
      out.push({ name: "", schema, table: from.name, columns: [column], to_schema: schema, to_table: to.name, to_columns: [key.name], on_update: "", on_delete: "" });
      told.add(`${schema}.${from.name}.${column}`);
      return true;
    };
    if (wordpress) {
      for (const [table, column, to] of WORDPRESS) {
        const from = byName.get(table);
        if (from && !told.has(`${schema}.${from.name}.${column}`)) tie(from, column, byName.get(to));
      }
    }
    for (const table of mine) {
      const has = new Set(table.columns.map((c) => c.name.toLowerCase()));
      const alone = table.columns.filter((c) => c.primary).length === 1;
      for (const { name, primary } of table.columns) {
        if (told.has(`${schema}.${table.name}.${name}`) || (primary && alone)) continue;
        if (PEOPLE.test(name)) {
          tie(table, name, byName.get("users"));
          continue;
        }
        const word = /^(.+?)_?id$/i.exec(name)?.[1]?.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();
        // `commentable_type` beside it: it points at more than one table.
        if (!word || has.has(`${word}_type`)) continue;
        if (word === "parent") {
          tie(table, name, table);
          continue;
        }
        // `billing_address_id` is an address when there is no billing_address.
        const parts = word.split("_");
        for (let i = 0; i < parts.length; i++) {
          const to = plurals(parts.slice(i).join("_")).map((n) => byName.get(n)).find(Boolean);
          if (to && tie(table, name, to)) break;
        }
      }
    }
  }
  return out;
}
