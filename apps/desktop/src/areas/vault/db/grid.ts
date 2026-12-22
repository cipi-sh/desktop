/** The grid's logic without its looks: pending changes, and copying. */
import type { Engine } from "../api";
import type { Cell, Change, Column, Input, Key } from "./api";

/** A row that is not in the table yet. */
export interface NewRow {
  id: string;
  values: Record<string, Input>;
}

/** What was changed in a grid and not saved. Kept by row key, so it survives
 *  another page, another sort and a refresh. */
export interface Pending {
  /** By row, then by column. */
  edits: Record<string, Record<string, Input>>;
  /** The rows to delete. */
  deleted: Record<string, true>;
  added: NewRow[];
}

export const nothingPending = (): Pending => ({ edits: {}, deleted: {}, added: [] });

/** What names a row in [`Pending`]. */
export const rowId = (key: Input[]): string => JSON.stringify(key);

/** Whether rows of this table can be changed one by one. */
export const isEditable = (key: Key | undefined): boolean => !!key && key.kind !== "none";

/** The value a cell holds, when the page has all of it. */
export function inputOf(cell: Cell): Input | undefined {
  if (cell === null || typeof cell === "string") return cell;
  if ("hex" in cell) return cell.hex.length === cell.size * 2 ? { hex: cell.hex } : undefined;
  return undefined;
}

export function sameInput(a: Input | undefined, b: Input | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

export const isCut = (cell: Cell): boolean => cell !== null && typeof cell !== "string" && inputOf(cell) === undefined;

/** Puts a value in a cell. The value it had before takes the change back. */
export function edit(pending: Pending, row: string, column: string, original: Cell, value: Input): void {
  const edits = { ...pending.edits[row] };
  if (sameInput(inputOf(original), value)) delete edits[column];
  else edits[column] = value;
  if (Object.keys(edits).length) pending.edits[row] = edits;
  else delete pending.edits[row];
}

export function addRow(pending: Pending, values: Record<string, Input> = {}): NewRow {
  const last = pending.added[pending.added.length - 1];
  const row = { id: `new-${last ? Number(last.id.slice(4)) + 1 : 1}`, values: { ...values } };
  pending.added.push(row);
  // The stored one, so that a reactive caller changes what is shown.
  return pending.added[pending.added.length - 1]!;
}

/** Marks rows for deletion, or takes the marks away when all have one. A new
 *  row simply goes. */
export function toggleDeleted(pending: Pending, rows: string[]): void {
  const added = new Set(pending.added.map((r) => r.id));
  const saved = rows.filter((r) => !added.has(r));
  pending.added = pending.added.filter((r) => !rows.includes(r.id));
  const undo = saved.length > 0 && saved.every((r) => pending.deleted[r]);
  for (const row of saved) {
    if (undo) delete pending.deleted[row];
    else pending.deleted[row] = true;
  }
}

export interface Summary {
  added: number;
  edited: number;
  deleted: number;
  total: number;
}

export function summary(pending: Pending): Summary {
  const deleted = Object.keys(pending.deleted).length;
  const edited = Object.keys(pending.edits).filter((r) => !pending.deleted[r]).length;
  const added = pending.added.length;
  return { added, edited, deleted, total: added + edited + deleted };
}

/** "2 rows added, 1 changed". */
export function describe(s: Summary): string {
  const parts = [
    [s.added, "added"],
    [s.edited, "changed"],
    [s.deleted, "deleted"],
  ].filter(([n]) => n) as [number, string][];
  return parts.map(([n, what], i) => (i === 0 ? `${n} ${n === 1 ? "row" : "rows"} ${what}` : `${n} ${what}`)).join(", ");
}

/** The changes in the order that works most often: deleted rows make room for
 *  the others. `rows` says which row each is about. */
export function toChanges(pending: Pending): { changes: Change[]; rows: string[] } {
  const changes: Change[] = [];
  const rows: string[] = [];
  const add = (row: string, change: Change): void => {
    rows.push(row);
    changes.push(change);
  };
  for (const row of Object.keys(pending.deleted)) add(row, { type: "delete", key: JSON.parse(row) });
  for (const [row, values] of Object.entries(pending.edits)) {
    if (!pending.deleted[row]) add(row, { type: "update", key: JSON.parse(row), values: Object.entries(values) });
  }
  for (const row of pending.added) add(row.id, { type: "insert", values: Object.entries(row.values) });
  return { changes, rows };
}

/** The values for a copy of a row: without its key, when the server gives a
 *  new one, and without what it computes. */
export function duplicateValues(
  columns: readonly { name: string; auto: boolean; generated: string | null }[],
  row: readonly Cell[],
): Record<string, Input> {
  const values: Record<string, Input> = {};
  columns.forEach((column, i) => {
    const value = inputOf(row[i] ?? null);
    if (!column.auto && column.generated === null && value !== undefined) values[column.name] = value;
  });
  return values;
}

// ── showing ─────────────────────────────────────────────────────────────────

/** A cell as one line of text, for the grid. */
export function shown(cell: Cell | Input): string {
  if (cell === null) return "NULL";
  if (typeof cell === "string") return cell;
  if ("default" in cell) return "default";
  if ("hex" in cell) return cell.hex === "" ? "" : `0x${cell.hex.toUpperCase()}${"size" in cell && isCut(cell) ? "…" : ""}`;
  return `${cell.text}…`;
}

/** Whether a value can be edited in one line. */
export const isLong = (value: Input | Cell): boolean => {
  const text = shown(value);
  return text.length > 200 || text.includes("\n");
};

// ── copying ─────────────────────────────────────────────────────────────────

export type CopyFormat = "tsv" | "csv" | "json" | "insert" | "markdown";

const raw = (cell: Cell): string => (cell === null ? "" : typeof cell === "string" ? cell : shown(cell));

function csvCell(cell: Cell, by: string): string {
  if (cell === null) return "";
  const text = raw(cell);
  return text === "" || text.includes(by) || /["\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A number that JavaScript, and so JSON, can hold without changing it. */
function plainNumber(text: string): boolean {
  return /^-?(0|[1-9]\d*)(\.\d+)?$/.test(text) && text.replace(/\D/g, "").length <= 15;
}

function jsonValue(cell: Cell, column: Column): string {
  if (cell === null) return "null";
  const text = raw(cell);
  if ((column.kind === "integer" || column.kind === "number") && plainNumber(text)) return text;
  if (column.kind === "bool" && /^(true|false)$/.test(text)) return text;
  if (column.kind === "json") {
    try {
      JSON.parse(text);
      return text;
    } catch {
      return JSON.stringify(text);
    }
  }
  return JSON.stringify(text);
}

export function quoteName(engine: Engine, name: string): string {
  return engine === "mysql" || engine === "mariadb" ? `\`${name.replace(/`/g, "``")}\`` : `"${name.replace(/"/g, '""')}"`;
}

/** A name as one would type it: quoted only when it has to be. */
export function easyName(engine: Engine, name: string): string {
  const plain = engine === "postgres" ? /^[a-z_][a-z0-9_]*$/ : /^[A-Za-z_][A-Za-z0-9_]*$/;
  return plain.test(name) && !RESERVED.has(name.toUpperCase()) ? name : quoteName(engine, name);
}

const RESERVED = new Set(
  "ALL AND ANY AS ASC BETWEEN BY CASE CHECK COLUMN CREATE CROSS CURRENT_DATE CURRENT_USER DEFAULT DELETE DESC DISTINCT DROP ELSE END EXISTS FALSE FOR FOREIGN FROM GRANT GROUP HAVING IN INDEX INNER INSERT INTO IS JOIN KEY KEYS LEFT LIKE LIMIT NOT NULL OFFSET ON OR ORDER PRIMARY RANK REFERENCES RIGHT SELECT SET TABLE THEN TO TRUE UNION UNIQUE UPDATE USER USING VALUES WHEN WHERE WITH".split(" "),
);

export function tableName(engine: Engine, schema: string, name: string, quote = quoteName): string {
  return schema && !(engine === "postgres" && schema === "public" && quote === easyName)
    ? `${quote(engine, schema)}.${quote(engine, name)}`
    : quote(engine, name);
}

function literal(engine: Engine, cell: Cell, column: Column): string {
  if (cell === null) return "NULL";
  if (typeof cell !== "string" && "hex" in cell) {
    if (engine === "postgres") return `'\\x${cell.hex}'`;
    return engine === "sqlite" ? `X'${cell.hex}'` : cell.hex ? `0x${cell.hex}` : "''";
  }
  const text = raw(cell);
  if ((column.kind === "integer" || column.kind === "number") && /^-?\d+(\.\d+)?$/.test(text)) return text;
  const slashes = engine === "mysql" || engine === "mariadb";
  return `'${(slashes ? text.replace(/\\/g, "\\\\") : text).replace(/'/g, "''")}'`;
}

export interface CopyTarget {
  engine: Engine;
  /** The table an `INSERT` is for, quoted. */
  table: string;
}

export function copyAs(format: CopyFormat, columns: Column[], rows: Cell[][], target: CopyTarget): string {
  switch (format) {
    case "tsv":
      return rows.map((r) => r.map((c) => csvCell(c, "\t")).join("\t")).join("\n");
    case "csv":
      return [columns.map((c) => csvCell(c.name, ",")), ...rows.map((r) => r.map((c) => csvCell(c, ",")))]
        .map((r) => r.join(","))
        .join("\n");
    case "json": {
      const objects = rows.map(
        (r) => `  {\n${columns.map((c, i) => `    ${JSON.stringify(c.name)}: ${jsonValue(r[i] ?? null, c)}`).join(",\n")}\n  }`,
      );
      return `[\n${objects.join(",\n")}\n]`;
    }
    case "insert": {
      const names = columns.map((c) => quoteName(target.engine, c.name)).join(", ");
      const values = rows.map((r) => `(${columns.map((c, i) => literal(target.engine, r[i] ?? null, c)).join(", ")})`);
      return `INSERT INTO ${target.table} (${names}) VALUES\n${values.join(",\n")};`;
    }
    case "markdown": {
      const cell = (c: Cell): string => raw(c).replace(/\|/g, "\\|").replace(/\n/g, " ");
      const line = (cells: string[]): string => `| ${cells.join(" | ")} |`;
      return [line(columns.map((c) => c.name)), line(columns.map(() => "---")), ...rows.map((r) => line(r.map(cell)))].join("\n");
    }
  }
}

/** Cells from the clipboard, as spreadsheets and this grid put them there. */
export function parsePasted(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  const body = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (body[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === "\t" || c === "\n") {
      rows[rows.length - 1]!.push(cell);
      cell = "";
      if (c === "\n") rows.push([]);
    } else cell += c;
  }
  rows[rows.length - 1]!.push(cell);
  return rows;
}

// ── layout ──────────────────────────────────────────────────────────────────

export const ROW_HEIGHT = 28;
const CHARACTER = 7.25;
export const MIN_WIDTH = 56;

/** A first width for each column, from its name and what it holds. */
export function guessWidths(columns: Column[], rows: Cell[][]): number[] {
  return columns.map((column, i) => {
    let longest = Math.max(column.name.length + 4, Math.min(column.type_name.length, 16));
    for (const row of rows.slice(0, 60)) longest = Math.max(longest, Math.min(shown(row[i] ?? null).length, 42));
    return Math.round(Math.min(Math.max(longest * CHARACTER + 22, 72), 330));
  });
}

/** The rows, or columns, between two scroll positions, with some to spare. */
export function visibleRange(offsets: number[], from: number, size: number, spare: number): { first: number; last: number } {
  let low = 0;
  let high = offsets.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (offsets[middle + 1]! <= from) low = middle + 1;
    else high = middle;
  }
  let last = low;
  while (last < offsets.length - 1 && offsets[last]! < from + size) last += 1;
  return { first: Math.max(0, low - spare), last: Math.min(offsets.length - 1, last + spare) };
}
