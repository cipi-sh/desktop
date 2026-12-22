/** Changes to the structure: planned in Rust, shown as SQL, asked, then run. */
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { dbPlan, type Action, type TableKind } from "./api";
import { ask, type Question } from "./ask";
import { closeTab, runPlan, type TableTab, type Workspace } from "./workspace";

const KIND: Record<TableKind, string> = {
  table: "table",
  view: "view",
  materialized_view: "materialized view",
  foreign: "foreign table",
};
export const kindLabel = (kind: TableKind): string => KIND[kind];

/** What a script takes away, in a few words: "drops the tables a, b and 3 more". */
export function dropsText(drops: string[]): string {
  const TABLE = "drops the table ";
  const tables = drops.every((d) => d.startsWith(TABLE));
  const all = tables ? drops.map((d) => d.slice(TABLE.length)) : drops;
  const named = all.length > 4 ? [...all.slice(0, 3), `${all.length - 3} more`] : all;
  const list = named.length > 1 ? `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}` : named.join("");
  return tables ? `drops the ${drops.length === 1 ? "table" : "tables"} ${list}` : list;
}

interface Wording {
  question: Question | null;
  done: string;
}

/** What to ask before a change, and what to say after it. */
export function wording(ws: Workspace, action: Action): Wording {
  const name = ws.opened?.name ?? "";
  const production = ws.opened?.environment === "production";
  const where = production ? ` in ${name}, in production` : "";
  const gone = (title: string, body: string, confirmLabel: string, typeName?: string): Question => ({
    title,
    body,
    confirmLabel,
    tone: "danger",
    ...(typeName ? { typeName } : {}),
  });
  switch (action.type) {
    case "truncate":
      return {
        question: gone(`Empty ${action.name}${where}?`, "Every row in it is deleted for good.", "Delete every row", action.name),
        done: `Emptied ${action.name}`,
      };
    case "drop":
      return {
        question: gone(
          `Drop the ${KIND[action.kind]} ${action.name}${where}?`,
          action.kind === "table" ? "The table goes for good, with its rows." : "Its definition goes for good. The rows it shows stay in their tables.",
          `Drop the ${KIND[action.kind]}`,
          action.name,
        ),
        done: `Dropped ${action.name}`,
      };
    case "drop_database":
      return {
        question: gone(`Drop the database ${action.name}${where}?`, "It goes for good, with every table in it.", "Drop the database", action.name),
        done: `Dropped ${action.name}`,
      };
    case "drop_schema":
      return {
        question: gone(`Drop the schema ${action.name}${where}?`, "It has to be empty.", "Drop the schema", action.name),
        done: `Dropped ${action.name}`,
      };
    case "drop_column":
      return {
        question: gone(
          `Drop the column ${action.name} of ${action.table}${where}?`,
          "What the rows hold in it goes for good.",
          "Drop the column",
          production ? action.name : undefined,
        ),
        done: `Dropped ${action.name}`,
      };
    case "drop_index":
      return {
        question: gone(`Drop the index ${action.name}${where}?`, "No rows are lost, but queries that use it get slower.", "Drop the index"),
        done: `Dropped ${action.name}`,
      };
    case "drop_foreign_key":
      return {
        question: gone(`Drop the foreign key ${action.name}${where}?`, "Nothing checks that the rows it points to exist any more.", "Drop the foreign key"),
        done: `Dropped ${action.name}`,
      };
    default: {
      const target = "name" in action ? action.name : action.table;
      const done: Record<string, string> = {
        create_table: `Created ${target}`,
        create_database: `Created ${target}`,
        create_schema: `Created ${target}`,
        create_index: `Created the index ${target}`,
        rename_table: `Renamed ${target}`,
        add_column: `Changed ${target}`,
        change_column: `Changed ${target}`,
        add_foreign_key: `Changed ${target}`,
      };
      return {
        question: production
          ? {
              title: `Change the structure of ${name}, in production?`,
              body: "Large tables can be locked while this runs.",
              confirmLabel: "Change it",
              tone: "danger",
            }
          : null,
        done: done[action.type]!,
      };
    }
  }
}

/** Asks, runs the change and says how it went. Returns what went wrong, or
 *  null, or undefined when the user thought better of it. */
export async function applyAction(ws: Workspace, database: string, action: Action): Promise<string | null | undefined> {
  if (!ws.opened) return "The connection is closed.";
  let statements: string[];
  try {
    statements = await dbPlan(ws.opened.engine, action);
  } catch (e) {
    return (e as IpcError).message;
  }
  const { question, done } = wording(ws, action);
  if (question && !(await ask({ ...question, lines: statements, code: true }))) return undefined;
  const failed = await runPlan(ws, database, statements);
  if (failed) return failed;
  useToast().success(done);
  return null;
}

/** The same for buttons without a form to show the problem in. */
export async function applyAndTell(ws: Workspace, database: string, action: Action): Promise<boolean> {
  const failed = await applyAction(ws, database, action);
  if (failed) useToast().error("Nothing was changed", failed);
  return failed === null;
}

export async function dropTable(ws: Workspace, table: { schema: string; name: string; kind: TableKind }): Promise<void> {
  const database = ws.database;
  const { schema, name, kind } = table;
  if (!(await applyAndTell(ws, database, { type: "drop", schema, name, kind }))) return;
  const open = ws.tabs.filter(
    (t): t is TableTab => t.kind === "table" && t.database === database && t.schema === schema && t.name === name,
  );
  for (const tab of open) {
    tab.pending = { edits: {}, deleted: {}, added: [] };
    await closeTab(ws, tab.id);
  }
}
