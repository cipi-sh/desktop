/**
 * What the command palette lists, as a pure function of the commands, the
 * query and what was used lately.
 *
 * With no query it is a short menu: recent entries, then the app's own
 * commands. The things of the user (sites, servers, passwords…) can be
 * hundreds, so they appear once something is typed. With a query every word
 * has to match, the best match comes first, and its group with it.
 */
import { commandTitle, type Command } from "./registry";

export interface PaletteGroup {
  title: string;
  items: Command[];
}

/** The app's own groups, in the order of the empty palette. */
const MENU_GROUPS = ["Go to", "Actions", "Sites", "General"];

/** The most entries one group shows, so no area buries the others. */
export const GROUP_LIMIT = 7;

export const RECENT_LIMIT = 5;

function words(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** How well one typed word fits a text: a word's start beats its middle. */
function fit(term: string, text: string, start: number, middle: number): number {
  const lower = text.toLowerCase();
  if (words(text).some((w) => w.startsWith(term)) || lower.startsWith(term)) return start;
  return lower.includes(term) ? middle : 0;
}

/** 0 when a word of the query is nowhere in the command. */
export function score(command: Command, query: string): number {
  const title = commandTitle(command);
  const rest = `${command.detail ?? ""} ${command.keywords ?? ""} ${command.group}`;
  let total = 0;
  for (const term of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const best = Math.max(fit(term, title, 100, 60), fit(term, rest, 40, 20));
    if (best === 0) return 0;
    total += best;
  }
  return total;
}

function grouped(items: Command[]): PaletteGroup[] {
  const groups = new Map<string, Command[]>();
  for (const command of items) {
    const list = groups.get(command.group);
    if (list) list.push(command);
    else groups.set(command.group, [command]);
  }
  return [...groups].map(([title, list]) => ({ title, items: list }));
}

export function paletteGroups(commands: Command[], query: string, recent: string[]): PaletteGroup[] {
  const listed = commands.filter((c) => c.inPalette);
  if (!query.trim()) {
    const lately = recent
      .flatMap((id) => listed.find((c) => c.id === id) ?? [])
      .slice(0, RECENT_LIMIT);
    const order = (g: PaletteGroup) => {
      const at = MENU_GROUPS.indexOf(g.title);
      return at === -1 ? MENU_GROUPS.length : at;
    };
    const menu = grouped(listed.filter((c) => !c.onSearch && !lately.includes(c)));
    menu.sort((a, b) => order(a) - order(b));
    return lately.length ? [{ title: "Recent", items: lately }, ...menu] : menu;
  }
  const found = listed
    .map((command) => ({ command, score: score(command, query) }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score || commandTitle(a.command).length - commandTitle(b.command).length);
  return grouped(found.map((hit) => hit.command)).map((g) => ({ ...g, items: g.items.slice(0, GROUP_LIMIT) }));
}

const RECENT_KEY = "cipi.palette.recent";

export function readRecent(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** Puts `id` first. Only the id is kept: a title could name a password. */
export function noteRecent(id: string): void {
  const next = [id, ...readRecent().filter((other) => other !== id)].slice(0, RECENT_LIMIT * 2);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    return;
  }
}
