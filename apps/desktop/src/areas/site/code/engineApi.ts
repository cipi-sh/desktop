/**
 * The typed client of what Cipi knows of the code of a site
 * (`src-tauri/src/areas/site_navigate.rs`, `crates/cipi-code`). Lines and
 * columns are counted from 1.
 */
import { call } from "@/ipc/client";

export type Kind =
  | "class" | "interface" | "trait" | "enum" | "struct" | "type" | "module" | "function" | "method" | "property" | "constant"
  | "case" | "variable" | "macro" | "file";

/** A piece of a file. */
export interface Spot {
  path: string;
  line: number;
  column: number;
  length: number;
  /** The line, as it is written. */
  text: string;
  kind: Kind | null;
  name: string;
  /** What it is in: a class, a namespace. */
  inside: string;
  /** Of the site, and not of a package. */
  ours: boolean;
}
export interface About {
  name: string;
  kind: Kind | null;
  inside: string;
  /** Its first line, with its types. */
  says: string;
  /** What its comment says. */
  about: string;
  /** A class: the first line of what makes one. */
  makes: string;
  at: Spot | null;
  spots: Spot[];
  /** Known, and not guessed from the name. */
  sure: boolean;
  /** The cursor is on the definition itself. */
  here: boolean;
  /** Its page of the manual of PHP. */
  manual: string | null;
  package: string | null;
  above: number;
  below: number;
}
export interface Use extends Spot {
  sure: boolean;
  how: "defined" | "again" | "imported" | "used";
}
export interface Uses {
  name: string;
  kind: Kind | null;
  uses: Use[];
  files: number;
}
export interface Branch {
  spot: Spot | null;
  name: string;
  inside: string;
  tie: "extends" | "implements" | "uses" | "mixin" | null;
  more: Branch[];
}
export interface Tree {
  me: Branch;
  above: Branch[];
  below: Branch[];
}
export interface OutlineLine extends Spot {
  says: string;
  depth: number;
  end: number;
  below: number;
  above: boolean;
}
export interface OfferItem {
  name: string;
  put: string;
  kind: Kind | null;
  says: string;
  call: boolean;
  takes: boolean;
  also: { line: number; column: number; text: string } | null;
  rank: number;
}
export interface Offer {
  line: number;
  from: number;
  to: number;
  items: OfferItem[];
  /** There are no others: typing more only takes some away. */
  whole: boolean;
}
export interface Action {
  id: string;
  title: string;
  /** What it asks first: a label, and what to begin with. */
  asks: [label: string, value: string] | null;
  with: string;
}
export interface Selected {
  from: [line: number, column: number];
  to: [line: number, column: number];
}
export interface PlanChange {
  id: number;
  line: number;
  before: string;
  after: string;
  sure: boolean;
}
export interface PlanMove {
  from: string;
  to: string;
}
export interface Plan {
  id: number;
  title: string;
  files: { path: string; changes: PlanChange[] }[];
  moves: PlanMove[];
  notes: string[];
}
export interface Done {
  id: number;
  files: number;
  /** The new text of what is open and not saved. */
  drafts: Record<string, string>;
  moves: PlanMove[];
}

/** What is in the editor and not on the disk, by path. */
export type Drafts = Record<string, string>;
export interface Here {
  path: string;
  line: number;
  column: number;
  drafts: Drafts;
}

export const readCode = (site: string): Promise<number> => call("site_code_ready", { site });
export const aboutCode = (site: string, here: Here): Promise<About | null> => call("site_code_about", { site, here });
export const usesOf = (site: string, here: Here): Promise<Uses | null> => call("site_code_uses", { site, here });
export const treeOf = (site: string, here: Here): Promise<Tree | null> => call("site_code_tree", { site, here });
export const implementationsOf = (site: string, here: Here): Promise<Spot[]> => call("site_code_implementations", { site, here });
export const completeCode = (site: string, here: Here, asked: boolean): Promise<Offer | null> =>
  call("site_code_complete", { site, here, asked });
export const outlineOf = (site: string, path: string, drafts: Drafts): Promise<OutlineLine[]> =>
  call("site_code_outline", { site, path, drafts });
export const symbolsOf = (site: string, query: string, drafts: Drafts): Promise<Spot[]> =>
  call("site_code_symbols", { site, query, drafts });
export const actionsAt = (site: string, path: string, selected: Selected, drafts: Drafts): Promise<Action[]> =>
  call("site_code_actions", { site, path, selected, drafts });
export const planChange = (
  site: string,
  wanted: { path: string; selected: Selected; id: string; value: string; with: string },
  drafts: Drafts,
): Promise<Plan> => call("site_code_plan", { site, wanted, drafts });
export const applyChange = (site: string, id: number, skip: number[], drafts: Drafts): Promise<Done> =>
  call("site_code_apply", { site, id, skip, drafts });
export const undoChange = (site: string, id: number): Promise<Done> => call("site_code_undo", { site, id });
/** Opens the site, or a file at its line, in another program: an editor by its
 *  id, `text`, `terminal` or `folder`. */
export const openOutside = (site: string, place: { path: string; line?: number; column?: number } | null, app: string): Promise<void> =>
  call("site_open_outside", { site, place, with: app });
