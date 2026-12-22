/** The changed files as the changes view lists them, and which of them stays
 *  selected when the list changes under it. */
import type { Change, WorkFile } from "../api";

export type SectionId = "conflicts" | "staged" | "unstaged";

/** A file in one of the lists. One that is partly staged is in two of them. */
export interface Entry {
  key: string;
  section: SectionId;
  path: string;
  change: Change;
  file: WorkFile;
}

export interface Sections {
  conflicts: Entry[];
  staged: Entry[];
  unstaged: Entry[];
}

function entry(section: SectionId, file: WorkFile, change: Change): Entry {
  return { key: `${section}:${file.path}`, section, path: file.path, change, file };
}

export function sectionsOf(files: readonly WorkFile[], filter = ""): Sections {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = files.filter((f) => words.every((w) => f.path.toLowerCase().includes(w)));
  return {
    conflicts: shown.filter((f) => f.conflict).map((f) => entry("conflicts", f, "modified")),
    staged: shown.flatMap((f) => (f.staged ? [entry("staged", f, f.staged)] : [])),
    unstaged: shown.flatMap((f) => (f.unstaged ? [entry("unstaged", f, f.unstaged)] : [])),
  };
}

/**
 * What is selected after the list changed. A file that was staged leaves its
 * list, and the selection goes on to the next one there, so that a review
 * moves forward; with none left, it follows the file.
 */
export function keepSelection(selected: readonly string[], before: readonly Entry[], now: readonly Entry[]): string[] {
  const there = new Set(now.map((e) => e.key));
  const kept = selected.filter((key) => there.has(key));
  if (kept.length) return kept;
  const at = before.findIndex((e) => selected.includes(e.key));
  if (at < 0) return now[0] ? [now[0].key] : [];
  const was = before[at];
  const same = (e: Entry): boolean => e.section === was.section && there.has(e.key);
  const next = before.slice(at).find(same) ?? before.slice(0, at).reverse().find(same);
  const found = next ?? now.find((e) => e.path === was.path) ?? now[0];
  return found ? [found.key] : [];
}

/** The keys from one row to another, as a click with shift selects them. */
export function rangeOf(rows: readonly string[], from: string | undefined, to: string): string[] {
  const start = from === undefined ? -1 : rows.indexOf(from);
  const end = rows.indexOf(to);
  if (start < 0 || end < 0) return [to];
  return rows.slice(Math.min(start, end), Math.max(start, end) + 1);
}
