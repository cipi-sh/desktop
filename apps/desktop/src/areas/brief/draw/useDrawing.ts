import { computed, ref, shallowRef, type ComputedRef, type Ref, type ShallowRef } from "vue";

import { grown, snap, strokeBox, withContents } from "./geometry";
import { copyOf, freeId, join, without, type Arrow, type Colour, type Drawing, type Kind, type Shape } from "./model";

/** What was copied, for any drawing. */
let clip: Drawing | null = null;
const MOST = 200;

export interface DrawingStore {
  now: ShallowRef<Drawing>;
  picked: Ref<Set<string>>;
  shapes: ComputedRef<Shape[]>;
  arrow: ComputedRef<Arrow | null>;
  canUndo: Ref<boolean>;
  canRedo: Ref<boolean>;
  /** Changes what is shown, without a step back until `commit`. */
  show: (next: Drawing) => void;
  commit: (before: Drawing) => void;
  change: (edit: (d: Drawing) => Drawing | void) => void;
  replace: (next: Drawing) => void;
  undo: () => void;
  redo: () => void;
  pick: (ids: Iterable<string>) => void;
  remove: () => void;
  duplicate: () => void;
  copy: () => void;
  paste: () => void;
  nudge: (dx: number, dy: number) => void;
  paint: (colour: Colour) => void;
  become: (kind: Kind) => void;
  all: () => void;
}

export function useDrawing(first: Drawing, changed: (d: Drawing) => void): DrawingStore {
  const now = shallowRef(copyOf(first));
  const picked = ref(new Set<string>());
  const past: Drawing[] = [];
  const ahead: Drawing[] = [];
  const [canUndo, canRedo] = [ref(false), ref(false)];
  const settle = (): void => {
    canUndo.value = past.length > 0;
    canRedo.value = ahead.length > 0;
    const ids = new Set([...now.value.shapes, ...now.value.arrows, ...now.value.strokes].map((i) => i.id));
    if ([...picked.value].some((id) => !ids.has(id))) picked.value = new Set([...picked.value].filter((id) => ids.has(id)));
  };
  const commit = (before: Drawing): void => {
    if (before === now.value) return;
    past.push(before);
    if (past.length > MOST) past.shift();
    ahead.length = 0;
    settle();
    changed(now.value);
  };
  const change = (edit: (d: Drawing) => Drawing | void): void => {
    const before = now.value;
    const next = copyOf(before);
    now.value = edit(next) ?? next;
    commit(before);
  };
  const step = (from: Drawing[], to: Drawing[]): void => {
    const next = from.pop();
    if (!next) return;
    to.push(now.value);
    now.value = next;
    settle();
    changed(next);
  };
  const pick = (ids: Iterable<string>): void => void (picked.value = new Set(ids));
  const held = (): Set<string> => withContents(now.value, picked.value);

  /** Puts a copy of some things in the drawing, and picks it. */
  const add = (what: Drawing, by: number): void => {
    const ids = new Map<string, string>();
    change((d) => {
      for (const s of what.shapes) {
        const id = freeId(d);
        ids.set(s.id, id);
        d.shapes.push({ ...s, id, x: s.x + by, y: s.y + by });
      }
      for (const a of what.arrows) ids.set(a.id, join(d, ids.get(a.from)!, ids.get(a.to)!, { text: a.text, dashed: a.dashed, heads: a.heads }).id);
      for (const s of what.strokes) {
        const id = freeId(d, "s");
        ids.set(s.id, id);
        d.strokes.push({ ...s, id, points: s.points.map(([x, y]) => [x + by, y + by]) });
      }
    });
    pick(ids.values());
  };
  const some = (): Drawing => {
    const ids = held();
    const d = now.value;
    return copyOf({ version: 1, shapes: d.shapes.filter((s) => ids.has(s.id)), arrows: d.arrows.filter((a) => ids.has(a.from) && ids.has(a.to)), strokes: d.strokes.filter((s) => ids.has(s.id)) });
  };

  return {
    now, picked, canUndo, canRedo, commit, change, pick,
    shapes: computed(() => now.value.shapes.filter((s) => picked.value.has(s.id))),
    arrow: computed(() => (picked.value.size === 1 ? (now.value.arrows.find((a) => picked.value.has(a.id)) ?? null) : null)),
    show: (next) => void (now.value = next),
    replace: (next) => {
      past.push(now.value);
      ahead.length = 0;
      now.value = copyOf(next);
      settle();
    },
    undo: () => step(past, ahead),
    redo: () => step(ahead, past),
    remove: () => {
      if (picked.value.size) change((d) => without(d, picked.value));
    },
    copy: () => {
      const what = some();
      if (what.shapes.length || what.strokes.length) clip = what;
    },
    paste: () => {
      if (!clip) return;
      add(clip, 20);
      // The next one goes a little further.
      clip = copyOf({ ...clip, shapes: clip.shapes.map((s) => ({ ...s, x: s.x + 20, y: s.y + 20 })) });
    },
    duplicate: () => {
      const what = some();
      if (what.shapes.length || what.strokes.length) add(what, 20);
    },
    nudge: (dx, dy) => {
      const ids = held();
      if (ids.size) change((d) => moved(d, ids, dx, dy));
    },
    paint: (colour) => change((d) => {
      for (const s of [...d.shapes, ...d.strokes]) if (picked.value.has(s.id)) s.colour = colour;
    }),
    become: (kind) => change((d) => {
      d.shapes = d.shapes.map((s) => (picked.value.has(s.id) && s.kind !== "area" ? grown({ ...s, kind }) : s));
    }),
    all: () => pick([...now.value.shapes, ...now.value.strokes].map((s) => s.id)),
  };
}

export function moved(d: Drawing, ids: ReadonlySet<string>, dx: number, dy: number): Drawing {
  return {
    ...d,
    shapes: d.shapes.map((s) => (ids.has(s.id) ? { ...s, x: s.x + dx, y: s.y + dy } : s)),
    strokes: d.strokes.map((s) => (ids.has(s.id) ? { ...s, points: s.points.map(([x, y]): [number, number] => [x + dx, y + dy]) } : s)),
  };
}

export type Corner = "nw" | "ne" | "sw" | "se";
/** A shape pulled by a corner: the one across stays where it is. */
export function pulled(s: Shape, corner: Corner, to: { x: number; y: number }): Shape {
  const [left, top] = [corner.includes("w"), corner.includes("n")];
  const [x, y] = [snap(to.x), snap(to.y)];
  const [fx, fy] = [left ? s.x + s.w : s.x, top ? s.y + s.h : s.y];
  const w = Math.max(40, left ? fx - x : x - fx);
  const h = Math.max(s.kind === "text" ? 27 : 30, top ? fy - y : y - fy);
  const next = grown({ ...s, w, h });
  return { ...next, x: left ? fx - next.w : fx, y: top ? fy - next.h : fy };
}
export const boxOf = (item: Shape | Drawing["strokes"][number]): { x: number; y: number; w: number; h: number } => ("points" in item ? strokeBox(item) : item);
