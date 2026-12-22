import { shallowRef } from "vue";

import type { Index, Query, TableColumn, TableEntry } from "./api";
import type { QueryTab } from "./workspace";

type TableRef = Pick<TableEntry, "schema" | "name">;

/** The dialogs a workspace can open, from the tree, a tab or the palette. */
export type WorkspaceDialog =
  | { type: "export_table"; database: string; table: TableRef; query: Query }
  | { type: "export_result"; database: string; sql: string }
  | { type: "export_database"; database: string; tables: TableRef[] }
  | { type: "import"; database: string; table: TableRef | null }
  | { type: "copy"; database: string; tables: TableRef[] }
  | { type: "create_table"; database: string }
  | { type: "rename_table"; database: string; table: TableRef }
  | { type: "column"; database: string; table: TableRef; column: TableColumn | null }
  | { type: "index"; database: string; table: TableRef; columns: TableColumn[]; taken: Index[] }
  | { type: "foreign_key"; database: string; table: TableRef; columns: TableColumn[] }
  | { type: "create_database" }
  | { type: "create_schema"; database: string }
  | { type: "save_query"; tab: QueryTab };

export const openDialog = shallowRef<WorkspaceDialog | null>(null);
