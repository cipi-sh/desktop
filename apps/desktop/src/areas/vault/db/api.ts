/**
 * The typed client of the databases: `src-tauri/src/areas/db/`, and the wire
 * types of `crates/cipi-dbclient`. A connection is the id of a vault item, or
 * `local:<engine>:<port>` for a service of this computer (`:<site>` after it when
 * it is one site's), `local:sqlite:<path>` for a file.
 */
import { call } from "@/ipc/client";

import type { DatabaseData, Engine, Environment } from "../api";

/** NULL, text, the start of a long text, or binary data in hexadecimal. */
export type Cell = null | string | { text: string; size: number } | { hex: string; size: number };
/** A value as typed: NULL, text, binary data, or the column's default. */
export type Input = null | string | { hex: string } | { default: true };
export type Kind = "integer" | "number" | "bool" | "time" | "json" | "binary" | "text" | "other";

export interface Column {
  name: string;
  type_name: string;
  kind: Kind;
}

export interface Server {
  engine: Engine;
  version: string;
  user: string;
  database: string;
  encrypted: boolean;
}

export type Stage = "find" | "reach" | "encrypt" | "sign_in" | "database";
export interface Report {
  steps: { stage: Stage; ok: boolean; detail: string }[];
  server: Server | null;
  advice: string | null;
  /** The code of an SSH host key to look at, when that is what failed. */
  ssh_code: string | null;
  took_ms: number;
}

export interface Opened {
  id: string;
  name: string;
  engine: Engine;
  environment: Environment;
  read_only: boolean;
  through_ssh: boolean;
  /** `host:port`, or the file. */
  address: string;
  database: string;
  server: Server;
}

export interface DatabaseEntry {
  name: string;
  size: number | null;
  system: boolean;
  encoding: string;
}

export type TableKind = "table" | "view" | "materialized_view" | "foreign";
export interface TableEntry {
  schema: string;
  name: string;
  kind: TableKind;
  rows: number | null;
  size: number | null;
  comment: string;
}
export interface Routine {
  schema: string;
  name: string;
  kind: string;
  arguments: string;
}
export interface Trigger {
  schema: string;
  table: string;
  name: string;
  timing: string;
}
export interface Objects {
  schemas: string[];
  tables: TableEntry[];
  routines: Routine[];
  triggers: Trigger[];
}

export interface TableColumn extends Column {
  nullable: boolean;
  default: string | null;
  auto: boolean;
  generated: string | null;
  /** The values of an enum. */
  options: string[];
  collation: string;
  comment: string;
}
export type Key = { kind: "columns" | "place"; columns: string[] } | { kind: "none" };
export interface Index {
  name: string;
  columns: string[];
  unique: boolean;
  primary: boolean;
  method: string;
  condition: string | null;
}
export interface ForeignKey {
  name: string;
  schema: string;
  table: string;
  columns: string[];
  to_schema: string;
  to_table: string;
  to_columns: string[];
  on_update: string;
  on_delete: string;
}
export interface Table {
  schema: string;
  name: string;
  kind: TableKind;
  columns: TableColumn[];
  key: Key;
  indexes: Index[];
  foreign_keys: ForeignKey[];
  referenced_by: ForeignKey[];
  triggers: Trigger[];
  checks: string[];
}

export interface DbUser {
  name: string;
  host: string;
  superuser: boolean;
  login: boolean;
  notes: string[];
}
/** A column, as the diagram shows it. */
export interface DiagramColumn {
  name: string;
  type_name: string;
  nullable: boolean;
  primary: boolean;
  unique: boolean;
  comment: string;
}
export interface DiagramTable {
  schema: string;
  name: string;
  kind: TableKind;
  comment: string;
  columns: DiagramColumn[];
}
/** A whole database, to draw it. */
export interface Diagram {
  tables: DiagramTable[];
  links: ForeignKey[];
  /** There was more than can be drawn. */
  cut: boolean;
}
export interface Names {
  schema: string;
  table: string;
  columns: string[];
}

export type Op =
  | "is"
  | "is_not"
  | "less"
  | "at_most"
  | "more"
  | "at_least"
  | "contains"
  | "not_contains"
  | "starts"
  | "ends"
  | "in"
  | "not_in"
  | "null"
  | "not_null"
  | "empty"
  | "not_empty";
export interface Filter {
  column: string;
  op: Op;
  value: string;
}
export interface Sort {
  column: string;
  descending: boolean;
}
export interface Query {
  filters: Filter[];
  /** Any filter is enough, instead of all. */
  any: boolean;
  /** A condition as SQL. */
  raw: string;
  sort: Sort[];
  limit: number;
  offset: number;
}
export interface Page {
  rows: Cell[][];
  /** What finds each row, for the changes; empty rows when nothing does. */
  keys: Input[][];
  more: boolean;
  sql: string;
}

export type Change =
  | { type: "insert"; values: [string, Input][] }
  | { type: "update"; key: Input[]; values: [string, Input][] }
  | { type: "delete"; key: Input[] };

export type Effect = "read" | "session" | "transaction" | "write" | "schema" | "admin";
/** A statement of a script. `start` and `end` count like an editor. */
export interface Found {
  sql: string;
  start: number;
  end: number;
  line: number;
  effect: Effect;
  verb: string;
  /** What it takes away for good, e.g. "drops the table orders". */
  danger: string | null;
}

export interface ServerFailure {
  message: string;
  code: string;
  /** From 1, in characters of the statement. */
  position: number | null;
  detail: string | null;
  hint: string | null;
}
export interface ResultSet {
  columns: Column[];
  rows: Cell[][];
  more: boolean;
}
export interface Outcome {
  sql: string;
  sets: ResultSet[];
  done: { affected: number | null; last_id: string | null; notes: string[]; stopped: boolean };
  error: { code: string; message: string; server: ServerFailure | null } | null;
  took_ms: number;
}
export type TransactionState = "none" | "open" | "failed";
export interface Ran {
  outcomes: Outcome[];
  transaction: TransactionState;
  database: string | null;
}

export interface ColumnDraft {
  name: string;
  type_name: string;
  nullable: boolean;
  default: string;
  auto: boolean;
  comment: string;
}
export type Action =
  | { type: "create_table"; schema: string; name: string; columns: ColumnDraft[]; primary: string[] }
  | { type: "rename_table"; schema: string; name: string; to: string }
  | { type: "truncate"; schema: string; name: string }
  | { type: "drop"; schema: string; name: string; kind: TableKind }
  | { type: "add_column"; schema: string; table: string; column: ColumnDraft }
  | { type: "change_column"; schema: string; table: string; before: ColumnDraft; column: ColumnDraft }
  | { type: "drop_column"; schema: string; table: string; name: string }
  | { type: "create_index"; schema: string; table: string; name: string; columns: string[]; unique: boolean }
  | { type: "drop_index"; schema: string; table: string; name: string }
  | {
      type: "add_foreign_key";
      schema: string;
      table: string;
      columns: string[];
      to_schema: string;
      to_table: string;
      to_columns: string[];
      on_update: string;
      on_delete: string;
    }
  | { type: "drop_foreign_key"; schema: string; table: string; name: string }
  | { type: "create_database"; name: string }
  | { type: "drop_database"; name: string }
  | { type: "create_schema"; name: string }
  | { type: "drop_schema"; name: string };

export type DbObject =
  | { type: "table"; schema: string; name: string }
  | { type: "routine"; schema: string; name: string; kind: string; arguments: string }
  | { type: "trigger"; schema: string; table: string; name: string };

export interface SavedQuery {
  id: string;
  /** Null for every connection. */
  connection_id: string | null;
  name: string;
  text: string;
  updated_at: number;
}

export type NullText = "empty" | "word" | "backslash";
export type Format =
  | { type: "csv"; delimiter: string; header: boolean; null: NullText; excel_safe: boolean }
  | { type: "json"; lines: boolean }
  | { type: "sql"; table: string };
/** What takes the place of a value in a copy that names nobody. */
export type Mask =
  | "email" | "name" | "first_name" | "last_name" | "phone" | "address" | "city" | "postcode" | "company" | "tax_id" | "ip" | "password" | "token" | "text" | "birthday" | "null" | "empty";
export interface MaskRule {
  schema?: string;
  table: string;
  column: string;
  mask: Mask;
  /** Only in the rows where this column holds one of `in_values`. */
  where_column?: string;
  in_values?: string[];
}
export interface MaskSuggestions {
  suggestions: { rule: MaskRule; confidence: "sure" | "maybe" }[];
  /** Tables best left without their rows: sessions, caches, logs. */
  skip: { schema: string; table: string; reason: string }[];
  /** Columns that seem to hold people and cannot be changed. */
  blocked: { schema: string; table: string; column: string; reason: string }[];
  tables: { schema: string; name: string; rows: number | null }[];
}
export interface DumpOptions {
  /** Empty for the whole database. */
  tables: { schema: string; name: string }[];
  structure: boolean;
  data: boolean;
  drop: boolean;
  masks?: MaskRule[];
  skip_data?: { schema?: string; name: string }[];
}
export type Task =
  | { type: "export_table"; schema: string; table: string; query: Query; format: Format; path: string }
  | { type: "export_result"; sql: string; format: Format; path: string }
  | { type: "dump"; options: DumpOptions; path: string }
  | { type: "copy"; options: DumpOptions; to: string; to_database: string }
  | { type: "load"; path: string; options: { transaction: boolean; keep_going: boolean; stay: boolean } }
  | {
      type: "load_csv";
      schema: string;
      table: string;
      path: string;
      options: { delimiter: string; header: boolean; null: NullText; columns: [number, string][]; replace: boolean };
    }
  | { type: "export_keys"; pattern: string; path: string }
  | { type: "import_keys"; path: string; replace: boolean };

export interface Job {
  id: string;
  connection: string;
  connection_name: string;
  database: string;
  kind: "export" | "import" | "copy";
  title: string;
  path: string | null;
  state: "running" | "done" | "failed" | "stopped";
  progress: { item: string; done: number; total: number | null };
  outcome: {
    count: number;
    unit: "row" | "statement" | "key";
    skipped: string[];
    failed: number;
    problems: { line: number; statement: string; message: string }[];
    /** Values that were made anonymous. */
    masked?: number;
    notes?: string[];
  } | null;
  failure: { message: string; line: number | null; statement: string | null } | null;
  started_at: number;
  took_ms: number;
}
export interface Inspected {
  size: number;
  first: string[];
  database: string | null;
  drops: string[];
}
export interface CsvPreview {
  delimiter: string;
  rows: string[][];
}

/** A table of a database, as the commands name it. */
export interface Place {
  connection: string;
  database: string;
  schema: string;
  table: string;
}

export const dbOpen = (id: string): Promise<Opened> => call("db_open", { connection: id });
export const dbClose = (id: string): Promise<void> => call("db_close", { connection: id });
/** Tries the form being edited. */
export const dbTestDraft = (data: DatabaseData): Promise<Report> =>
  call("db_test", { connection: null, data });
export const dbTestSaved = (id: string): Promise<Report> => call("db_test", { connection: id, data: null });
/** The SSH connection a database is reached through. */
export const dbSsh = (id: string): Promise<string | null> => call("db_ssh", { connection: id });
/** The connection as a URL, without its password. */
export const dbLink = (id: string): Promise<string> => call("db_link", { connection: id });
/** Copies the URL with the password in it, and says after how many seconds it leaves the clipboard. */
export const dbCopyLink = (id: string): Promise<number | null> => call("db_copy_link", { connection: id });

export const dbDatabases = (id: string, sizes: boolean): Promise<DatabaseEntry[]> =>
  call("db_databases", { connection: id, sizes });
export const dbObjects = (id: string, database: string): Promise<Objects> =>
  call("db_objects", { connection: id, database });
export const dbNames = (id: string, database: string): Promise<Names[]> =>
  call("db_names", { connection: id, database });
export const dbDiagram = (id: string, database: string): Promise<Diagram> => call("db_diagram", { connection: id, database });
export const dbUsers = (id: string): Promise<DbUser[]> => call("db_users", { connection: id });
export const dbTable = (place: Place): Promise<Table> => call("db_table", { ...place });
export const dbDefinition = (id: string, database: string, object: DbObject): Promise<string> =>
  call("db_definition", { connection: id, database, object });

/** With `fresh` the table is described again first. */
export const dbPage = (place: Place, query: Query, fresh: boolean): Promise<{ table: Table; page: Page }> =>
  call("db_page", { ...place, query, fresh });
export const dbCount = (
  place: Place,
  query: Query,
  limit: number | null,
): Promise<{ rows: number; capped: boolean }> => call("db_count", { ...place, query, limit });
export const dbCell = (place: Place, key: Input[], column: string): Promise<Cell> =>
  call("db_cell", { ...place, key, column });
export const dbReview = (place: Place, changes: Change[]): Promise<string[]> =>
  call("db_review", { ...place, changes });
/** Null when every change was made; otherwise none was. */
export const dbChange = (
  place: Place,
  changes: Change[],
): Promise<{ change: number | null; message: string } | null> => call("db_change", { ...place, changes });

export const dbPlan = (engine: Engine, action: Action): Promise<string[]> => call("db_plan", { engine, action });
export const dbReadScript = (engine: Engine, text: string): Promise<Found[]> =>
  call("db_read_script", { engine, text });
export const dbExplain = (engine: Engine, sql: string, measure: boolean): Promise<string> =>
  call("db_explain", { engine, sql, measure });
export const dbRun = (
  id: string,
  database: string,
  lane: string,
  statements: string[],
  limit: number,
): Promise<Ran> => call("db_run", { connection: id, database, lane, statements, limit });
export const dbCancel = (id: string, lane: string): Promise<void> => call("db_cancel", { connection: id, lane });
export const dbCloseLane = (id: string, lane: string): Promise<void> =>
  call("db_close_lane", { connection: id, lane });

export const dbQueries = (id: string): Promise<SavedQuery[]> => call("db_queries", { connection: id });
export const dbSaveQuery = (query: SavedQuery): Promise<string> => call("db_save_query", { query });
export const dbDeleteQuery = (id: string): Promise<void> => call("db_delete_query", { id });

/** Returns the job's id at once; the `db-job` event tells how it goes. */
export const dbStart = (id: string, database: string, task: Task): Promise<string> =>
  call("db_start", { connection: id, database, task });
/** What would be made anonymous in a copy of a database. */
export const dbSuggestMasks = (id: string, database: string): Promise<MaskSuggestions> => call("db_suggest_masks", { connection: id, database });
export const dbJobs = (): Promise<Job[]> => call("db_jobs");
export const dbStopJob = (id: string): Promise<void> => call("db_stop_job", { id });
export const dbForgetJob = (id: string): Promise<void> => call("db_forget_job", { id });
export const dbInspect = (id: string, path: string): Promise<Inspected> =>
  call("db_inspect", { connection: id, path });
export const dbPreviewCsv = (path: string, delimiter: string | null): Promise<CsvPreview> =>
  call("db_preview_csv", { path, delimiter });

// Redis

export interface Keyspace {
  index: number;
  keys: number;
}
export interface KeyInfo {
  name: Input;
  kind: string;
  /** Null for ever. */
  ttl_ms: number | null;
}
export interface Scan {
  cursor: string;
  pattern: string;
  /** Empty for every type. */
  kind: string;
  count: number;
}
export interface KeyEntry {
  /** A field, a place, a member or an id; null for a string. */
  id: Input;
  value: Cell;
  score: string | null;
  fields: [string, Cell][];
}
export interface KeyEntries {
  key: KeyInfo;
  length: number;
  memory: number | null;
  encoding: string;
  entries: KeyEntry[];
  cursor: string | null;
}
export type NewValue =
  | { kind: "string"; value: Input }
  | { kind: "json"; value: string }
  | { kind: "hash"; field: Input; value: Input }
  | { kind: "list"; value: Input; front: boolean }
  | { kind: "set"; member: Input }
  | { kind: "zset"; member: Input; score: string }
  | { kind: "stream"; fields: [string, string][] };
export type KeyEdit =
  | { type: "create"; value: NewValue; ttl_ms: number | null }
  | { type: "put"; value: NewValue }
  | { type: "replace"; id: Input; before?: Input; value: NewValue }
  | { type: "remove"; ids: Input[]; before?: Input }
  | { type: "expire"; ttl_ms: number | null }
  | { type: "rename"; to: Input };
export type Risk = "read" | "write" | "danger" | "never";
export interface ConsoleLine {
  kind: "nil" | "status" | "integer" | "string" | "error" | "empty";
  place: string;
  text: string;
}

export const redisDatabases = (id: string): Promise<Keyspace[]> => call("redis_databases", { connection: id });
export const redisInfo = (id: string): Promise<[string, [string, string][]][]> =>
  call("redis_info", { connection: id });
export const redisScan = (id: string, database: number, scan: Scan): Promise<{ keys: KeyInfo[]; cursor: string | null }> =>
  call("redis_scan", { connection: id, database, scan });
export const redisEntries = (
  id: string,
  database: number,
  key: Input,
  page: { cursor: string; pattern: string; count: number },
): Promise<KeyEntries> => call("redis_entries", { connection: id, database, key, page });
export const redisEntry = (id: string, database: number, key: Input, kind: string, entry: Input): Promise<Cell> =>
  call("redis_entry", { connection: id, database, key, kind, id: entry });
export const redisEdit = (id: string, database: number, key: Input, edit: KeyEdit): Promise<void> =>
  call("redis_edit", { connection: id, database, key, edit });
export const redisDelete = (id: string, database: number, keys: Input[]): Promise<number> =>
  call("redis_delete", { connection: id, database, keys });
export const redisRisk = (line: string): Promise<Risk> => call("redis_risk", { line });
export const redisComplete = (start: string): Promise<string[]> => call("redis_complete", { start });
export const redisConsole = (id: string, database: number, line: string): Promise<ConsoleLine[]> =>
  call("redis_console", { connection: id, database, line });
