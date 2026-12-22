/**
 * What the diff view works out from a hunk: numbered lines, the pairs of the
 * side-by-side view, the words that changed inside a line, and which part of a
 * diff is chosen. Building the patch itself is the core's work.
 */
import type { DiffLine, FileDiff, Hunk, Part } from "../api";

export interface NumberedLine extends DiffLine {
  /** Its place in the hunk, which names it when a part is staged. */
  index: number;
  old: number | null;
  new: number | null;
}

export interface SplitRow {
  left: NumberedLine | null;
  right: NumberedLine | null;
}

/** A run of text, and whether it is what changed. */
export interface Segment {
  text: string;
  changed: boolean;
}

export function numberLines(hunk: Hunk): NumberedLine[] {
  let before = hunk.old_start;
  let after = hunk.new_start;
  return hunk.lines.map((line, index) => ({
    ...line,
    index,
    old: line.kind === "added" ? null : before++,
    new: line.kind === "removed" ? null : after++,
  }));
}

/** Calls `each` with every run of lines removed and then added together. */
function eachChange(
  lines: readonly NumberedLine[],
  context: (line: NumberedLine) => void,
  change: (removed: NumberedLine[], added: NumberedLine[]) => void,
): void {
  let removed: NumberedLine[] = [];
  let added: NumberedLine[] = [];
  const flush = (): void => {
    if (removed.length || added.length) change(removed, added);
    removed = [];
    added = [];
  };
  for (const line of lines) {
    if (line.kind === "removed") {
      if (added.length) flush();
      removed.push(line);
    } else if (line.kind === "added") {
      added.push(line);
    } else {
      flush();
      context(line);
    }
  }
  flush();
}

/** The rows of the side-by-side view: what was removed faces what replaced it. */
export function pairLines(lines: readonly NumberedLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  eachChange(
    lines,
    (line) => rows.push({ left: line, right: line }),
    (removed, added) => {
      for (let i = 0; i < Math.max(removed.length, added.length); i++) {
        rows.push({ left: removed[i] ?? null, right: added[i] ?? null });
      }
    },
  );
  return rows;
}

const WORDS = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu;

/** More words than this are not compared: the line was not written by hand. */
const MAX_WORDS = 300;

/** The longest run of words two lines share, as the words of each that are not in it. */
function changedWords(a: string[], b: string[]): [boolean[], boolean[]] {
  const width = b.length + 1;
  const best = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      best[i * width + j] =
        a[i] === b[j]
          ? best[(i + 1) * width + j + 1] + 1
          : Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);
    }
  }
  const left = a.map(() => true);
  const right = b.map(() => true);
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      left[i++] = false;
      right[j++] = false;
    } else if (best[(i + 1) * width + j] >= best[i * width + j + 1]) i++;
    else j++;
  }
  return [left, right];
}

function segments(words: string[], changed: boolean[]): Segment[] {
  const out: Segment[] = [];
  words.forEach((text, i) => {
    const last = out[out.length - 1];
    // A blank between two changed words belongs to the change.
    const blank = !changed[i] && /^\s+$/.test(text) && last?.changed && changed[i + 1];
    const isChanged = changed[i] || Boolean(blank);
    if (last && last.changed === isChanged) last.text += text;
    else out.push({ text, changed: isChanged });
  });
  return out;
}

/** What changed inside a line, or null when the two have too little in common
 *  for the marks to say anything. */
export function compareLines(before: string, after: string): [Segment[], Segment[]] | null {
  const a = before.match(WORDS) ?? [];
  const b = after.match(WORDS) ?? [];
  if (!a.length || !b.length || a.length > MAX_WORDS || b.length > MAX_WORDS) return null;
  const [left, right] = changedWords(a, b);
  const solid = (words: string[], changed: boolean[]): number =>
    words.reduce((n, word, i) => (changed[i] ? n : n + word.trim().length), 0);
  const total = Math.max(before.replace(/\s/g, "").length, after.replace(/\s/g, "").length);
  if (total === 0 || solid(a, left) / total < 0.4) return null;
  return [segments(a, left), segments(b, right)];
}

/** The marks inside the lines of a hunk, by line. */
export function wordChanges(lines: readonly NumberedLine[]): Map<number, Segment[]> {
  const marks = new Map<number, Segment[]>();
  eachChange(
    lines,
    () => {},
    (removed, added) => {
      if (removed.length !== added.length) return;
      removed.forEach((line, i) => {
        const pair = compareLines(line.text, added[i].text);
        if (!pair) return;
        marks.set(line.index, pair[0]);
        marks.set(added[i].index, pair[1]);
      });
    },
  );
  return marks;
}

/** The chosen lines of a diff: hunk by hunk, only ones that changed. */
export type Selection = ReadonlyMap<number, ReadonlySet<number>>;

export const NOTHING: Selection = new Map();

const isChange = (line: DiffLine | undefined): boolean => line !== undefined && line.kind !== "context";

/** Chooses or lets go every changed line from `from` to `to` in one hunk. */
export function selectLines(
  diff: FileDiff,
  selection: Selection,
  hunk: number,
  from: number,
  to: number,
  chosen: boolean,
): Selection {
  const next = new Map(selection);
  const lines = new Set(next.get(hunk));
  for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
    if (!isChange(diff.hunks[hunk]?.lines[i])) continue;
    if (chosen) lines.add(i);
    else lines.delete(i);
  }
  if (lines.size) next.set(hunk, lines);
  else next.delete(hunk);
  return next;
}

export function countSelected(selection: Selection, hunk?: number): number {
  if (hunk !== undefined) return selection.get(hunk)?.size ?? 0;
  return [...selection.values()].reduce((n, lines) => n + lines.size, 0);
}

/** What to ask for: the chosen lines, or one whole hunk when none is chosen in it. */
export function partsOf(selection: Selection, hunk?: number): Part[] {
  const hunks = hunk === undefined ? [...selection.keys()].sort((a, b) => a - b) : [hunk];
  return hunks.map((index) => {
    const lines = selection.get(index);
    return lines?.size ? { hunk: index, lines: [...lines].sort((a, b) => a - b) } : { hunk: index };
  });
}

/** Every changed line in reading order, for moving through them with the keys. */
export function changedLines(diff: FileDiff): { hunk: number; line: number }[] {
  return diff.hunks.flatMap((hunk, h) =>
    hunk.lines.flatMap((line, i) => (isChange(line) ? [{ hunk: h, line: i }] : [])),
  );
}
