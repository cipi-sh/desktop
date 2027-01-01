import { reactive, readonly } from "vue";

import { toolOf, type Tool } from "../tools";

/**
 * The tools a person keeps at hand: the ones they pinned, and the last they
 * opened. Only the names of the tools are stored, never what was done in them.
 */
const KEY = "cipi.toolbox";
const MOST = 6;

interface Shelf {
  pinned: string[];
  recent: string[];
}

/** A tool may have gone since it was stored. */
const known = (ids: unknown): string[] => (Array.isArray(ids) ? [...new Set(ids)].filter((id): id is string => typeof id === "string" && !!toolOf(id)) : []);

function stored(): Shelf {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Shelf> | null;
    return { pinned: known(raw?.pinned), recent: known(raw?.recent).slice(0, MOST) };
  } catch {
    return { pinned: [], recent: [] };
  }
}

const shelf = reactive<Shelf>(stored());

function store(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(shelf));
  } catch {
    /* A private window: they last until the app closes. */
  }
}

export const isPinned = (id: string): boolean => shelf.pinned.includes(id);

export function togglePin(id: string): void {
  shelf.pinned = isPinned(id) ? shelf.pinned.filter((p) => p !== id) : [...shelf.pinned, id];
  store();
}

/** Puts a tool first among the recent ones. */
export function used(id: string): void {
  if (shelf.recent[0] === id) return;
  shelf.recent = [id, ...shelf.recent.filter((r) => r !== id)].slice(0, MOST);
  store();
}

const tools = (ids: readonly string[]): Tool[] => ids.map(toolOf).filter((t): t is Tool => !!t);
export const pinnedTools = (): Tool[] => tools(shelf.pinned);
/** Without the pinned ones, which are next to them. */
export const recentTools = (): Tool[] => tools(shelf.recent.filter((id) => !isPinned(id)));

/** For the specs. */
export const shelfForSpecs = readonly(shelf);
export function reloadShelf(): void {
  Object.assign(shelf, stored());
}
