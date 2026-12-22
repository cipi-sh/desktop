import type { Account, Action, Cell, Column, Connector, Field, Row, Section } from "./api";

/** For specs: what a connector says of itself, with only what a case is about. */
export const field = (more: Partial<Field> & { name: string }): Field => ({
  label: more.name, type: "text", required: false, secret: false, default: null, help: null, placeholder: null, options: null, dynamic_options: false, ...more,
});
export const action = (more: Partial<Action> & { key: string }): Action => ({
  label: more.key, icon: "bolt", confirm: null, danger: false, primary: false, opens: null, fields: [], ...more,
});
export const column = (name: string, format: Column["format"] = "text"): Column => ({ name, label: name, format });
export const section = (more: Partial<Section> & { key: string }): Section => ({
  label: more.key, icon: "server", kind: "table", description: null, group: null, parent: null, parent_label: null, columns: [column("name")], actions: [], toolbar: [], filters: [], ...more,
});
export const cell = (text: string, color = "zinc"): Cell => ({ text, color, href: null });
export const row = (id: string, cells: Record<string, Cell | string>, actions: string[] = []): Row => ({
  id,
  cells: Object.fromEntries(Object.entries(cells).map(([name, value]) => [name, typeof value === "string" ? cell(value) : value])),
  actions,
  row: JSON.stringify({ id }),
});
export const connector = (more: Partial<Connector> = {}): Connector => ({
  key: "cumulus", label: "Cumulus Cloud", short: "Cumulus", description: "Servers and DNS zones.", icon: "cloud", category: "cloud", also_in: {},
  docs: "https://example.com/docs", guide: "https://example.com/guide", instructions: ["Open the console, then API tokens."],
  fields: [field({ name: "token", label: "API token", type: "password", required: true, secret: true })], ...more,
});
export const account = (more: Partial<Account> = {}): Account => ({
  id: "a1b2c3d4e5f60718", connector: "cumulus", name: "Acme", status: "ok · 2 servers", healthy: true, checked_at: 1_700_000_000, ...more,
});
