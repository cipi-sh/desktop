import type { Arrow, Drawing, Kind, Shape, Stroke } from "./model";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Point {
  x: number;
  y: number;
}
export type Side = "top" | "right" | "bottom" | "left";
export const SIDES: readonly Side[] = ["top", "right", "bottom", "left"];

export const middle = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
export const holds = (b: Box, p: Point, room = 0): boolean => p.x >= b.x - room && p.x <= b.x + b.w + room && p.y >= b.y - room && p.y <= b.y + b.h + room;
export const touch = (a: Box, b: Box, room = 0): boolean => a.x < b.x + b.w + room && a.x + a.w + room > b.x && a.y < b.y + b.h + room && a.y + a.h + room > b.y;
export const around = (a: Point, b: Point): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
export const inside = (outer: Box, inner: Box): boolean => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

export function boundsOf(boxes: readonly Box[]): Box | null {
  if (!boxes.length) return null;
  const [x, y] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
export function strokeBox(s: Stroke): Box {
  const [xs, ys] = [s.points.map((p) => p[0]), s.points.map((p) => p[1])];
  return around({ x: Math.min(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.max(...ys) });
}

// ── text ──
export const LINE = 19;
export const FONT = '"Schibsted Grotesk", "Helvetica Neue", Arial, sans-serif';
export const weightOf = (kind: Kind): number => ({ text: 600, area: 600, note: 400 } as Partial<Record<Kind, number>>)[kind] ?? 500;
export const fontOf = (kind: Kind): string => `${weightOf(kind)} 14px ${FONT}`;

let pen: CanvasRenderingContext2D | null | undefined;
function widthOf(text: string, font: string): number {
  if (pen === undefined) {
    try {
      pen = document.createElement("canvas").getContext("2d");
    } catch {
      pen = null;
    }
  }
  if (!pen) return text.length * 7.4;
  pen.font = font;
  return pen.measureText(text).width;
}

/** Breaks a text where it has to, so that it fits a width. */
export function linesOf(text: string, width: number, font: string): string[] {
  const out: string[] = [];
  for (const row of text.split("\n")) {
    let line = "";
    for (let word of row.split(" ")) {
      const longer = line ? `${line} ${word}` : word;
      if (widthOf(longer, font) <= width) {
        line = longer;
        continue;
      }
      if (line) out.push(line);
      // A word longer than the line is cut.
      while (word.length > 1 && widthOf(word, font) > width) {
        let n = word.length - 1;
        while (n > 1 && widthOf(word.slice(0, n), font) > width) n -= 1;
        out.push(word.slice(0, n));
        word = word.slice(n);
      }
      line = word;
    }
    out.push(line);
  }
  return out;
}

/** Where the text of a shape goes. */
export function textArea(s: Shape): Box & { align: "center" | "left"; top: boolean } {
  const pad = (left: number, top: number, right = left, bottom = top): Box => ({ x: s.x + left, y: s.y + top, w: Math.max(16, s.w - left - right), h: Math.max(LINE, s.h - top - bottom) });
  switch (s.kind) {
    case "screen": return { ...pad(12, 26, 12, 8), align: "center", top: false };
    case "person": return { ...pad(36, 8, 16), align: "left", top: false };
    case "database": return { ...pad(12, 24, 12, 8), align: "center", top: false };
    case "decision": return { ...pad(s.w * 0.2, s.h * 0.2), align: "center", top: false };
    case "note": return { ...pad(12, 10), align: "left", top: true };
    case "text": return { ...pad(0, 4), align: "left", top: true };
    case "area": return { ...pad(12, 8), align: "left", top: true };
    default: return { ...pad(12, 8), align: "center", top: false };
  }
}
export const wrapped = (s: Shape): string[] => linesOf(s.text, textArea(s).w, fontOf(s.kind));
/** As tall as its text needs, never less than it was made. */
export function grown(s: Shape): Shape {
  if (s.kind === "area") return s;
  const needs = wrapped(s).length * LINE - textArea(s).h;
  return needs > 0 ? { ...s, h: Math.ceil((s.h + (s.kind === "decision" ? needs / 0.6 : needs)) / 2) * 2 } : s;
}

// ── shapes ──
/** The outline, which is filled, and the lines drawn over it. */
export function outline(s: Shape): { body: string; over: string } {
  const { x, y, w, h } = s;
  const [r, b] = [x + w, y + h];
  const frame = `M${x} ${y}H${r}V${b}H${x}Z`;
  switch (s.kind) {
    case "person": {
      const c = Math.min(h / 2, w / 2);
      const [cx, cy] = [x + 23, y + h / 2];
      return {
        body: `M${x + c} ${y}H${r - c}A${c} ${c} 0 0 1 ${r - c} ${b}H${x + c}A${c} ${c} 0 0 1 ${x + c} ${y}Z`,
        over: `M${cx - 3.5} ${cy - 4}a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0M${cx - 6.5} ${cy + 8}a6.5 6 0 0 1 13 0`,
      };
    }
    case "screen": return { body: frame, over: `M${x} ${y + 18}H${r}M${x + 8} ${y + 9}h3M${x + 15} ${y + 9}h3M${x + 22} ${y + 9}h3` };
    case "database": {
      const [rx, ry] = [w / 2, Math.min(10, h / 4)];
      return {
        body: `M${x} ${y + ry}A${rx} ${ry} 0 0 1 ${r} ${y + ry}V${b - ry}A${rx} ${ry} 0 0 1 ${x} ${b - ry}Z`,
        over: `M${x} ${y + ry}A${rx} ${ry} 0 0 0 ${r} ${y + ry}`,
      };
    }
    case "decision": return { body: `M${x + w / 2} ${y}L${r} ${y + h / 2}L${x + w / 2} ${b}L${x} ${y + h / 2}Z`, over: "" };
    case "note": return { body: `M${x} ${y}H${r - 14}L${r} ${y + 14}V${b}H${x}Z`, over: `M${r - 14} ${y}V${y + 14}H${r}` };
    default: return { body: frame, over: "" };
  }
}

export const sidePoint = (b: Box, side: Side, slide = 0): Point => {
  const c = middle(b);
  if (side === "top") return { x: c.x + slide, y: b.y };
  if (side === "bottom") return { x: c.x + slide, y: b.y + b.h };
  return side === "left" ? { x: b.x, y: c.y + slide } : { x: b.x + b.w, y: c.y + slide };
};
const OUT: Record<Side, Point> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
export const outOf = (side: Side): Point => OUT[side];

/** The sides that look at each other. */
export function facing(a: Box, b: Box): [Side, Side] {
  const [ca, cb] = [middle(a), middle(b)];
  const across = Math.abs(cb.x - ca.x) - (a.w + b.w) / 2;
  const down = Math.abs(cb.y - ca.y) - (a.h + b.h) / 2;
  if (across > down) return cb.x > ca.x ? ["right", "left"] : ["left", "right"];
  return cb.y > ca.y ? ["bottom", "top"] : ["top", "bottom"];
}

export interface Way {
  path: string;
  /** Triangles at the ends. */
  heads: string;
  middle: Point;
}
const triangle = (at: Point, side: Side): string => {
  const o = OUT[side];
  const [bx, by] = [at.x + o.x * 9, at.y + o.y * 9];
  return `M${at.x} ${at.y}L${bx - o.y * 4.5} ${by - o.x * 4.5}L${bx + o.y * 4.5} ${by + o.x * 4.5}Z`;
};
/** A curve that leaves and arrives straight. `out` is how far its handles go. */
export function curve(from: Point, a: Side, to: Point, b: Side, out?: number): { path: string; middle: Point; crosses: (box: Box) => boolean } {
  const [oa, ob] = [OUT[a], OUT[b]];
  const reach = out ?? Math.max(18, Math.min(120, Math.hypot(to.x - from.x, to.y - from.y) * 0.4));
  const [p, q] = [{ x: from.x + oa.x * reach, y: from.y + oa.y * reach }, { x: to.x + ob.x * reach, y: to.y + ob.y * reach }];
  return {
    path: `M${from.x} ${from.y}C${p.x} ${p.y} ${q.x} ${q.y} ${to.x} ${to.y}`,
    middle: { x: (from.x + 3 * p.x + 3 * q.x + to.x) / 8, y: (from.y + 3 * p.y + 3 * q.y + to.y) / 8 },
    crosses: (box) => Array.from({ length: 23 }, (_, i) => (i + 1) / 24).some((t) => {
      const u = 1 - t;
      const [k0, k1, k2, k3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      return holds(box, { x: k0 * from.x + k1 * p.x + k2 * q.x + k3 * to.x, y: k0 * from.y + k1 * p.y + k2 * q.y + k3 * to.y }, 3);
    }),
  };
}
/** How far out a side of these boxes goes. */
const reachOf = (side: Side, boxes: readonly Box[]): number => Math.max(...boxes.map((b) => { const [p, o] = [sidePoint(b, side), OUT[side]]; return p.x * o.x + p.y * o.y; }));
/** `others` are the shapes it should not pass over. */
export function wayOf(arrow: Arrow, a: Shape, b: Shape, among: readonly Arrow[], others: readonly Shape[] = []): Way {
  const [first, last] = [arrow.heads === "both", arrow.heads !== "none"];
  if (a.id === b.id) {
    const from = sidePoint(a, "right", -a.h / 4);
    const to = sidePoint(a, "top", a.w / 4);
    const far = { x: a.x + a.w + 44, y: a.y - 44 };
    const end = last ? { x: to.x, y: to.y - 8 } : to;
    return { path: `M${from.x} ${from.y}C${far.x} ${from.y} ${to.x} ${far.y} ${end.x} ${end.y}`, heads: last ? triangle(to, "top") : "", middle: { x: a.x + a.w + 14, y: a.y - 14 } };
  }
  // Two arrows between the same shapes go side by side.
  const pair = among.filter((o) => (o.from === arrow.from && o.to === arrow.to) || (o.from === arrow.to && o.to === arrow.from));
  const slide = (pair.findIndex((o) => o.id === arrow.id) - (pair.length - 1) / 2) * 22;
  const back = (at: Point, side: Side, head: boolean): Point => (head ? { x: at.x + OUT[side].x * 8, y: at.y + OUT[side].y * 8 } : at);
  let [sa, sb] = facing(a, b);
  let [from, to] = [sidePoint(a, sa, slide), sidePoint(b, sb, slide)];
  let line = curve(back(from, sa, first), sa, back(to, sb, last), sb);
  const rest = others.filter((s) => s.id !== a.id && s.id !== b.id && s.kind !== "area");
  const between = rest.filter((s) => line.crosses(s));
  if (between.length) {
    // Around it, on the side where there is less.
    const upright = sa === "top" || sa === "bottom";
    const trips = (upright ? ["right", "left"] as const : ["bottom", "top"] as const).map((side) => {
      const ends = [sidePoint(a, side), sidePoint(b, side)] as const;
      // A curve goes three quarters of the way to its handles.
      const out = Math.max(40, (reachOf(side, [a, b, ...between]) + 22 - (reachOf(side, [a]) + reachOf(side, [b])) / 2) / 0.75);
      const round = curve(back(ends[0], side, first), side, back(ends[1], side, last), side, out);
      return { side, ends, round, cost: rest.filter((s) => round.crosses(s)).length * 10_000 + out };
    });
    const best = trips[1]!.cost < trips[0]!.cost ? trips[1]! : trips[0]!;
    sa = sb = best.side;
    [from, to] = best.ends;
    line = best.round;
  }
  return { path: line.path, middle: line.middle, heads: `${first ? triangle(from, sa) : ""}${last ? triangle(to, sb) : ""}` };
}

/** What was drawn by hand, without its tremble. */
export function strokePath(points: readonly [number, number][]): string {
  const [first, ...rest] = points;
  if (!first) return "";
  if (!rest.length) return `M${first[0]} ${first[1]}h0.1`;
  let path = `M${first[0]} ${first[1]}`;
  rest.forEach((p, i) => {
    const next = rest[i + 1];
    path += next ? `Q${p[0]} ${p[1]} ${(p[0] + next[0]) / 2} ${(p[1] + next[1]) / 2}` : `L${p[0]} ${p[1]}`;
  });
  return path;
}
/** Leaves out the points that say nothing. */
export function thinned(points: readonly [number, number][], least = 3): [number, number][] {
  const out: [number, number][] = [];
  points.forEach((p, i) => {
    const last = out[out.length - 1];
    if (!last || i === points.length - 1 || Math.hypot(p[0] - last[0], p[1] - last[1]) >= least) out.push([Math.round(p[0]), Math.round(p[1])]);
  });
  return out;
}

// ── areas ──
/** The smallest area a shape is in. */
export function areaOf(d: Drawing, s: Shape): Shape | null {
  const within = d.shapes.filter((a) => a.kind === "area" && a.id !== s.id && (s.kind === "area" ? inside(a, s) && a.w * a.h > s.w * s.h : holds(a, middle(s))));
  return within.sort((a, b) => a.w * a.h - b.w * b.h)[0] ?? null;
}
/** An area takes what is in it along. */
export function withContents(d: Drawing, ids: ReadonlySet<string>): Set<string> {
  const out = new Set(ids);
  for (const area of d.shapes.filter((s) => s.kind === "area" && ids.has(s.id))) {
    for (const s of d.shapes) if (s.id !== area.id && (s.kind === "area" ? inside(area, s) : holds(area, middle(s)))) out.add(s.id);
    for (const s of d.strokes) if (inside(area, strokeBox(s))) out.add(s.id);
  }
  return out;
}

// ── where things go ──
export const GRID = 10;
export const snap = (n: number): number => Math.round(n / GRID) * GRID;

/** How far to push what is moved so that it lines up with the others, and the
 *  lines that say so. */
export function aligned(box: Box, others: readonly Box[], reach = 6): { dx: number; dy: number; lines: { x?: number; y?: number; from: number; to: number }[] } {
  const find = (at: number, size: number, start: "x" | "y", length: "w" | "h"): { by: number; line: number; other: Box } | null => {
    let best: { by: number; line: number; other: Box } | null = null;
    for (const other of others) {
      for (const theirs of [other[start], other[start] + other[length] / 2, other[start] + other[length]]) {
        for (const ours of [at, at + size / 2, at + size]) {
          const by = theirs - ours;
          if (Math.abs(by) <= reach && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, line: theirs, other };
        }
      }
    }
    return best;
  };
  const [across, down] = [find(box.x, box.w, "x", "w"), find(box.y, box.h, "y", "h")];
  const [dx, dy] = [across?.by ?? 0, down?.by ?? 0];
  const lines: { x?: number; y?: number; from: number; to: number }[] = [];
  if (across) lines.push({ x: across.line, from: Math.min(box.y + dy, across.other.y), to: Math.max(box.y + box.h + dy, across.other.y + across.other.h) });
  if (down) lines.push({ y: down.line, from: Math.min(box.x + dx, down.other.x), to: Math.max(box.x + box.w + dx, down.other.x + down.other.w) });
  return { dx, dy, lines };
}

/** A free place beside a shape, on the side asked for. */
export function beside(d: Drawing, next: Box, side: Side, size: { w: number; h: number }, gap = 70): Point {
  const o = OUT[side];
  const c = middle(next);
  const first = { x: c.x + o.x * (next.w / 2 + gap + size.w / 2), y: c.y + o.y * (next.h / 2 + gap + size.h / 2) };
  const taken = d.shapes.filter((s) => s.kind !== "area");
  for (let n = 0; n < 40; n++) {
    // Straight on, then one place to either side, further each time.
    const slip = Math.ceil(n / 2) * (n % 2 ? 1 : -1);
    const at = { x: first.x + slip * Math.abs(o.y) * (size.w + 30), y: first.y + slip * Math.abs(o.x) * (size.h + 30) };
    if (!taken.some((s) => touch(s, { x: at.x - size.w / 2, y: at.y - size.h / 2, ...size }, 10))) return at;
  }
  return first;
}
