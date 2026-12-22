/**
 * The typed client of the provider integrations:
 * `src-tauri/src/areas/connectors.rs`, and what the package `cipi/connectors`
 * describes. Nothing here knows a provider: what a page has comes from its
 * connector.
 */
import { call } from "@/ipc/client";

export interface Choice {
  value: string;
  label: string;
}

export type FieldType =
  | "text"
  | "password"
  | "textarea"
  | "number"
  | "suggest"
  | "checkbox"
  | "select"
  | "multiselect";

export interface Field {
  name: string;
  label: string;
  type: FieldType;
  required: boolean;
  secret: boolean;
  default: unknown;
  help: string | null;
  placeholder: string | null;
  options: Choice[] | null;
  /** The provider knows the options: ask for them when the form opens. */
  dynamic_options: boolean;
}

export interface Connector {
  key: string;
  label: string;
  short: string;
  description: string;
  icon: string;
  category: string;
  /** Other groups it belongs to, with what it does there. */
  also_in: Record<string, string>;
  docs: string;
  guide: string;
  instructions: string[];
  fields: Field[];
}

export interface Action {
  key: string;
  label: string;
  icon: string;
  confirm: string | null;
  danger: boolean;
  primary: boolean;
  /** The section it goes to, instead of doing something. */
  opens: string | null;
  fields: Field[];
}

export interface Column {
  name: string;
  label: string;
  format: "text" | "badge" | "bool" | "mono" | "date";
}

export interface Section {
  key: string;
  label: string;
  icon: string;
  kind: "table" | "info";
  description: string | null;
  group: string | null;
  /** The section it is below: it opens from a row of that one. */
  parent: string | null;
  /** What of its scope names the row it was opened from. */
  parent_label: string | null;
  columns: Column[];
  actions: Action[];
  toolbar: Action[];
  filters: Field[];
}

export interface Cell {
  text: string;
  color: string;
  href: string | null;
  /** When, for a date. */
  title?: string | null;
}

export interface Row {
  id: string;
  cells: Record<string, Cell>;
  /** The keys of the actions that make sense on it now. */
  actions: string[];
  /** The row as the provider gave it, only to pass back. */
  row: string;
}

/** Facts with their names, or a text. */
export interface Block {
  title: string;
  lines: { label: string; value: string }[] | null;
  text: string | null;
}

export type Listing = { kind: "table"; rows: Row[] } | { kind: "info"; info: Block[] };

export interface Outcome {
  message: string | null;
  title: string | null;
  data: Block | null;
  /** The provider is still at it: ask again with this. */
  poll: string | null;
}

export interface Opened {
  opens: string;
  scope: Record<string, string>;
}

export interface Account {
  id: string;
  connector: string;
  name: string;
  status: string;
  healthy: boolean;
  /** Unix seconds. */
  checked_at: number | null;
}

export interface State {
  /** The connectors are part of this build. */
  bundled: boolean;
  /** The PHP that runs them, `8.4`. */
  php: string | null;
  accounts: Account[];
}

export interface Draft {
  id: string | null;
  connector: string;
  name: string;
  values: Record<string, unknown>;
}

/** What a page of a connector knows about where it is: its filters, and what
 *  the section above handed down. */
export type Scope = Record<string, unknown>;

/** Where a form is. */
export interface Place {
  section: string;
  action: string;
  toolbar: boolean;
  row: string | null;
  context: Scope;
}

export const providersState = () => call<State>("connectors_state");
export const providersCatalog = () => call<Connector[]>("connectors_catalog");
export const providerSections = (connector: string) => call<Section[]>("connectors_sections", { connector });
export const accountValues = (id: string) =>
  call<{ values: Record<string, unknown>; stored: string[] }>("connectors_values", { id });
export const saveAccount = (draft: Draft) => call<Account>("connectors_save", { draft });
export const verifyAccount = (id: string) => call<Account>("connectors_verify", { id });
export const removeAccount = (id: string) => call<null>("connectors_remove", { id });
export const tellServers = (servers: Record<string, string>) => call<null>("connectors_servers", { servers });

export const askList = (id: string, section: string, context: Scope) =>
  call<Listing>("connectors_ask", { id, ask: { method: "list", section, context } });
export const askOptions = (id: string, place: Place, field: string) =>
  call<Choice[]>("connectors_ask", { id, ask: { method: "options", ...place, field } });
export const askDefaults = (id: string, place: Place) =>
  call<Record<string, unknown>>("connectors_ask", { id, ask: { method: "defaults", ...place } });
export const askRun = (id: string, place: Place, input: Record<string, unknown>) =>
  call<Outcome | Opened>("connectors_ask", { id, ask: { method: "run", ...place, input } });
export const askPoll = (id: string, token: string) =>
  call<Outcome>("connectors_ask", { id, ask: { method: "poll", token } });
