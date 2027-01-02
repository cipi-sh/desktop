import { Database, Plus } from "lucide-vue-next";

import type { Command } from "@/lib/shortcuts/registry";

import { peekVault } from "../useVault";
import { ENGINES, environmentLabel, parseLocalId } from "./engines";
import { openDatabase, workspacePath } from "./open";
import { openQuery, openTable, openWorkspaces } from "./workspace";

const GROUP = "Databases";

/** The databases in the command palette: every saved connection, and the
 *  tables of those that are open. It never opens the vault by itself. */
export function databaseCommands(): Command[] {
  const { items, projects } = peekVault();
  const base = { group: GROUP, scopes: ["main"] as Command["scopes"], inPalette: true };
  const commands: Command[] = [
    { ...base, id: "db:list", title: "Databases", icon: Database, keywords: "sql redis mysql postgres sqlite", run: (ctx) => ctx.push("/databases") },
    { ...base, id: "db:new", title: "New database connection", icon: Plus, keywords: "add sql redis", run: (ctx) => ctx.push("/databases?new=1") },
  ];
  const names = new Map(projects.value.map((p) => [p.id, p.name]));
  for (const item of items.value) {
    if (item.kind !== "database") continue;
    commands.push({
      ...base,
      id: `db:open:${item.id}`,
      title: `Open database ${item.name}`,
      icon: Database,
      onSearch: true,
      detail: [item.project_id ? names.get(item.project_id) : "", item.detail].filter(Boolean).join(" · "),
      keywords: [item.engine ? ENGINES[item.engine].label : "", environmentLabel(item.environment), ...item.tags].join(" "),
      run: () => void openDatabase({ itemId: item.id }),
    });
  }
  for (const ws of openWorkspaces.value) {
    if (ws.state !== "open" || !ws.opened) continue;
    const { name, engine } = ws.opened;
    const path = workspacePath(ws.id);
    const here = parseLocalId(ws.id);
    commands.push({
      ...base,
      id: `db:go:${ws.id}`,
      title: `Go to ${here?.site ? `the database of ${here.site}` : name}`,
      icon: Database,
      detail: here ? "on this computer, open" : "open",
      run: (ctx) => ctx.push(path),
    });
    if (engine === "redis") continue;
    commands.push({
      ...base,
      id: `db:query:${ws.id}`,
      title: `New query on ${here?.site ? `the database of ${here.site}` : name}`,
      icon: Plus,
      onSearch: true,
      run: (ctx) => {
        openQuery(ws);
        ctx.push(path);
      },
    });
    for (const table of ws.objects?.tables ?? []) {
      commands.push({
        ...base,
        id: `db:table:${ws.id}:${table.schema}.${table.name}`,
        title: table.name,
        icon: Database,
        onSearch: true,
        detail: `${here?.site ?? name} · ${ws.database}`,
        keywords: "table",
        run: (ctx) => {
          openTable(ws, table);
          ctx.push(path);
        },
      });
    }
  }
  return commands;
}
