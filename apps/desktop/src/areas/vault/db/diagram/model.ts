/** A database as a drawing: cards, and the ties between them. */
import type { Diagram, DiagramColumn, DiagramTable, ForeignKey } from "../api";
import { guessed } from "./guess";
import type { Spot } from "./layout";

export type Detail = "all" | "keys" | "names";

export interface Options {
  /** How much of each table. */
  detail: Detail;
  views: boolean;
  /** The tables that nothing is tied to. */
  loose: boolean;
  guesses: boolean;
  /** Left out one by one. */
  hidden: string[];
  /** Only these and those tied to them, as many steps away. */
  around: string[];
  steps: number;
  /** Where the user put them, for each detail: the cards are not as tall. */
  places: Partial<Record<Detail, Record<string, Spot>>>;
}
export const usual = (): Options => ({ detail: "all", views: false, loose: true, guesses: true, hidden: [], around: [], steps: 1, places: {} });

export interface Line extends DiagramColumn {
  foreign: boolean;
  /** As it is written in the card. */
  shown: string;
  type: string;
}
export interface Card {
  id: string;
  table: DiagramTable;
  title: string;
  lines: Line[];
  /** How many columns are not there. */
  more: number;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Tie {
  id: string;
  from: string;
  to: string;
  key: ForeignKey;
  guess: boolean;
  /** At most one row points at each. */
  single: boolean;
  /** It may point at nothing. */
  empty: boolean;
}

export const HEAD = 32;
export const ROW = 21;
export const FOOT = 7;
/** A character of the typeface, over its size. */
export const LETTER = 0.6;
export const NAME_SIZE = 12;
export const TITLE_SIZE = 13;
/** Where the names of the columns begin: the marks of the keys go before. */
export const INDENT = 38;
const [LEAST, MOST_NAME, MOST_TYPE] = [170, 32, 20];

export const idOf = (schema: string, name: string): string => (schema ? `${schema}.${name}` : name);
const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text);

/** `bigint unsigned` and the values of an enum are more than a card needs. */
export function shortType(type: string): string {
  const plain = type
    .replace(/^enum\(.*\)$/is, "enum")
    .replace(/^set\(.*\)$/is, "set")
    .replace(/character varying/i, "varchar")
    .replace(/timestamp(\(\d\))? without time zone/i, "timestamp$1")
    .replace(/timestamp(\(\d\))? with time zone/i, "timestamptz$1")
    .replace(/ unsigned\b/i, "")
    .replace(/^tinyint\(1\)$/i, "boolean");
  return cut(plain, MOST_TYPE);
}

export function tiesOf(diagram: Diagram, guesses: boolean): Tie[] {
  const columns = new Map(diagram.tables.map((t) => [idOf(t.schema, t.name), new Map(t.columns.map((c) => [c.name, c]))]));
  const seen = new Map<string, number>();
  const tie = (guess: boolean) => (key: ForeignKey): Tie => {
    const from = idOf(key.schema, key.table);
    const own = key.columns.map((c) => columns.get(from)?.get(c));
    const keys = [...(columns.get(from)?.values() ?? [])].filter((c) => c.primary);
    const base = `${from}(${key.columns.join()})>${idOf(key.to_schema, key.to_table)}`;
    const again = seen.get(base) ?? 0;
    seen.set(base, again + 1);
    return {
      id: again ? `${base}#${again}` : base,
      from,
      to: idOf(key.to_schema, key.to_table),
      key,
      guess,
      single: (own.length === 1 && !!own[0]?.unique) || (keys.length > 0 && keys.length === own.length && own.every((c) => c?.primary)),
      empty: own.some((c) => c?.nullable),
    };
  };
  return [...diagram.links.map(tie(false)), ...(guesses ? guessed(diagram.tables, diagram.links).map(tie(true)) : [])];
}

/** Those within some steps of the ones in the middle. */
export function around(middle: readonly string[], ties: readonly Tie[], steps: number): Set<string> {
  const out = new Set(middle);
  for (let i = 0; i < steps; i++) {
    const now = [...ties].filter((t) => out.has(t.from) !== out.has(t.to));
    for (const t of now) out.add(t.from).add(t.to);
  }
  return out;
}

/** What is drawn, out of everything there is. */
export function chosen(diagram: Diagram, ties: readonly Tie[], o: Options): DiagramTable[] {
  const tied = new Set(ties.flatMap((t) => (t.from === t.to ? [] : [t.from, t.to])));
  const hidden = new Set(o.hidden);
  const near = o.around.length ? around(o.around, ties, o.steps) : null;
  return diagram.tables.filter((t) => {
    const id = idOf(t.schema, t.name);
    if (near) return near.has(id) && !hidden.has(id);
    if (hidden.has(id)) return false;
    if (t.kind === "view" || t.kind === "materialized_view") return o.views;
    return o.loose || tied.has(id);
  });
}

/** A card with its size, not yet in its place. */
export function cardOf(table: DiagramTable, ties: readonly Tie[], detail: Detail, schemas: boolean): Card {
  const id = idOf(table.schema, table.name);
  const foreign = new Set(ties.filter((t) => t.from === id).flatMap((t) => t.key.columns));
  const pointed = new Set(ties.filter((t) => t.to === id).flatMap((t) => t.key.to_columns));
  const all = table.columns.map((c): Line => ({ ...c, foreign: foreign.has(c.name), shown: cut(c.name, MOST_NAME), type: shortType(c.type_name) + (c.nullable ? "?" : "") }));
  const lines = detail === "all" ? all : detail === "keys" ? all.filter((l) => l.primary || l.foreign || pointed.has(l.name)) : [];
  const more = detail === "keys" ? all.length - lines.length : 0;
  const title = cut(schemas && table.schema ? id : table.name, MOST_NAME + 6);
  const letters = Math.max(0, ...lines.map((l) => l.shown.length + l.type.length + 3));
  const w = Math.max(LEAST, INDENT + 12 + letters * NAME_SIZE * LETTER, 28 + title.length * TITLE_SIZE * LETTER * 1.02);
  return { id, table, title, lines, more, x: 0, y: 0, w: Math.ceil(w), h: HEAD + (lines.length || more ? lines.length * ROW + (more ? ROW : 0) + FOOT : 0) };
}

/** Where a tie meets a card: at the line of its column, or at the title. */
export function heightOf(card: Card, columns: readonly string[]): number {
  const i = card.lines.findIndex((l) => l.name === columns[0]);
  return i < 0 ? card.y + Math.min(HEAD / 2, card.h / 2) : card.y + HEAD + (i + 0.5) * ROW + 1;
}
