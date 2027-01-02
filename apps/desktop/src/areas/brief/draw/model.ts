/** A drawing: shapes, and arrows that always join two of them, so that it can
 *  be told in words as well. What is drawn by hand is only to look at. */
export const KINDS = ["box", "screen", "person", "database", "decision", "note", "text", "area"] as const;
export type Kind = (typeof KINDS)[number];
export const COLOURS = ["plain", "lime", "blue", "amber", "red", "violet"] as const;
export type Colour = (typeof COLOURS)[number];

export interface Shape {
  id: string;
  kind: Kind;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  colour: Colour;
}
export interface Arrow {
  id: string;
  from: string;
  to: string;
  text: string;
  dashed: boolean;
  heads: "end" | "both" | "none";
}
export interface Stroke {
  id: string;
  points: [number, number][];
  colour: Colour;
}
export interface Drawing {
  version: 1;
  shapes: Shape[];
  arrows: Arrow[];
  strokes: Stroke[];
}

export const SIZES: Record<Kind, { w: number; h: number }> = {
  box: { w: 160, h: 64 }, screen: { w: 180, h: 110 }, person: { w: 150, h: 48 }, database: { w: 150, h: 84 },
  decision: { w: 180, h: 104 }, note: { w: 180, h: 90 }, text: { w: 180, h: 32 }, area: { w: 380, h: 260 },
};

export const empty = (): Drawing => ({ version: 1, shapes: [], arrows: [], strokes: [] });
export const isEmpty = (d: Drawing): boolean => !d.shapes.length && !d.strokes.length;
export const copyOf = (d: Drawing): Drawing => JSON.parse(JSON.stringify(d)) as Drawing;

/** `n1`, `n2`…: short, and never a word Mermaid keeps for itself. */
export function freeId(d: Drawing, letter: "n" | "e" | "s" = "n"): string {
  const numbers = { n: d.shapes, e: d.arrows, s: d.strokes }[letter].map((i) => Number(new RegExp(`^${letter}(\\d+)$`).exec(i.id)?.[1] ?? 0));
  return `${letter}${Math.max(0, ...numbers) + 1}`;
}

export function newShape(d: Drawing, kind: Kind, at: { x: number; y: number }, more: Partial<Shape> = {}): Shape {
  const { w, h } = { ...SIZES[kind], ...more };
  return { id: freeId(d), kind, text: "", colour: kind === "note" ? "amber" : "plain", ...more, w, h, x: Math.round(at.x - w / 2), y: Math.round(at.y - h / 2) };
}
export function join(d: Drawing, from: string, to: string, more: Partial<Arrow> = {}): Arrow {
  const arrow: Arrow = { id: freeId(d, "e"), from, to, text: "", dashed: false, heads: "end", ...more };
  d.arrows.push(arrow);
  return arrow;
}

/** Takes things away, and the arrows that would lead nowhere. */
export function without(d: Drawing, ids: ReadonlySet<string>): Drawing {
  return {
    ...d,
    shapes: d.shapes.filter((s) => !ids.has(s.id)),
    strokes: d.strokes.filter((s) => !ids.has(s.id)),
    arrows: d.arrows.filter((a) => !ids.has(a.id) && !ids.has(a.from) && !ids.has(a.to)),
  };
}

const number = (value: unknown, or = 0): number => (typeof value === "number" && Number.isFinite(value) ? Math.round(value * 10) / 10 : or);
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((v): v is Record<string, unknown> => !!v && typeof v === "object") : []);
const one = <T extends string>(all: readonly T[], value: unknown, or: T): T => (all.includes(value as T) ? (value as T) : or);

/** What is in a `.json`, which anybody may have touched. */
export function readDrawing(text: string | null | undefined): Drawing | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text ?? "");
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as Drawing).shapes)) return null;
  const from = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const fresh = (id: unknown): id is string => typeof id === "string" && /^[\p{L}\p{N}_-]+$/u.test(id) && !seen.has(id) && !!seen.add(id);
  const shapes = list(from.shapes).filter((s) => fresh(s.id)).map((s): Shape => {
    const kind = one(KINDS, s.kind, "box");
    return { id: s.id as string, kind, x: number(s.x), y: number(s.y), w: Math.max(24, number(s.w, SIZES[kind].w)), h: Math.max(24, number(s.h, SIZES[kind].h)), text: String(s.text ?? ""), colour: one(COLOURS, s.colour, "plain") };
  });
  const known = new Set(shapes.map((s) => s.id));
  return {
    version: 1, shapes,
    arrows: list(from.arrows).filter((a) => known.has(String(a.from)) && known.has(String(a.to)) && fresh(a.id)).map((a): Arrow => ({
      id: a.id as string, from: a.from as string, to: a.to as string, text: String(a.text ?? ""), dashed: a.dashed === true, heads: one(["end", "both", "none"] as const, a.heads, "end"),
    })),
    strokes: list(from.strokes).filter((s) => fresh(s.id) && Array.isArray(s.points)).map((s): Stroke => ({
      id: s.id as string, colour: one(COLOURS, s.colour, "plain"), points: (s.points as unknown[]).filter(Array.isArray).map((p): [number, number] => [number(p[0]), number(p[1])]),
    })),
  };
}
/** One thing per line: Git then shows what changed. */
export function writeDrawing(d: Drawing): string {
  const rows = (items: unknown[]): string => (items.length ? `[\n${items.map((i) => `    ${JSON.stringify(i)}`).join(",\n")}\n  ]` : "[]");
  return `{\n  "version": 1,\n  "shapes": ${rows(d.shapes)},\n  "arrows": ${rows(d.arrows)},\n  "strokes": ${rows(d.strokes)}\n}\n`;
}
