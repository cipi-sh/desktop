/** The drawing as a list of marks. The screen, a PNG, an SVG, a PDF and the
 *  printer all take this list, so they all show the same. */
import { HEAD, heightOf, INDENT, LETTER, NAME_SIZE, ROW, TITLE_SIZE, type Card, type Tie } from "./model";

export type Ink = "paper" | "card" | "head" | "line" | "text" | "soft" | "faint" | "key" | "tie" | "hot";
export type Mark =
  | { is: "box"; x: number; y: number; w: number; h: number; fill?: Ink; line?: Ink; width?: number; dash?: string }
  | { is: "way"; d: string; line: Ink; width: number; dash?: string }
  | { is: "dot"; x: number; y: number; r: number; fill: Ink; line: Ink }
  | { is: "text"; x: number; y: number; text: string; size: number; ink: Ink; bold?: boolean; end?: boolean };

/** For paper: no colour of the theme, and little ink. */
export const PAPER: Record<Ink, string> = {
  paper: "#ffffff", card: "#ffffff", head: "#eef1ea", line: "#c9cfc5", text: "#14201a", soft: "#51605a", faint: "#87928b", key: "#466212", tie: "#7f8a83", hot: "#466212",
};
/** For the screen: those of the theme it is in. */
export const SCREEN: Record<Ink, string> = {
  paper: "hsl(var(--background))", card: "hsl(var(--card))", head: "hsl(var(--secondary))", line: "hsl(var(--input))", text: "hsl(var(--foreground))", soft: "hsl(var(--muted-foreground))", faint: "hsl(var(--faint))", key: "hsl(var(--brand))", tie: "hsl(var(--faint))", hot: "hsl(var(--brand))",
};

/** A card with its corner at 0, 0. From `far`, only the name can be read. */
export function cardMarks(card: Card, far = false): Mark[] {
  const view = card.table.kind !== "table";
  const out: Mark[] = [{ is: "box", x: 0, y: 0, w: card.w, h: card.h, fill: "card", line: "line", dash: view ? "5 4" : undefined }];
  if (far) {
    const size = Math.min(40, (card.w - 16) / (card.title.length * LETTER), card.h * 0.6);
    out.push({ is: "box", x: 0, y: 0, w: card.w, h: card.h, fill: "head", line: "line" });
    out.push({ is: "text", x: (card.w - card.title.length * LETTER * size) / 2, y: card.h / 2 + size * 0.34, text: card.title, size, ink: "text", bold: true });
    return out;
  }
  out.push({ is: "box", x: 0.5, y: 0.5, w: card.w - 1, h: Math.min(HEAD, card.h) - 1, fill: "head" });
  out.push({ is: "text", x: 12, y: HEAD / 2 + 4.6, text: card.title, size: TITLE_SIZE, ink: "text", bold: true });
  if (card.h > HEAD) out.push({ is: "way", d: `M0 ${HEAD}L${card.w} ${HEAD}`, line: "line", width: 1 });
  card.lines.forEach((l, i) => {
    const y = HEAD + (i + 0.5) * ROW + 5;
    const mark = l.primary ? "PK" : l.foreign ? "FK" : l.unique ? "UQ" : "";
    if (mark) out.push({ is: "text", x: 12, y: y - 0.6, text: mark, size: 9.5, ink: l.primary || l.foreign ? "key" : "faint", bold: true });
    out.push({ is: "text", x: INDENT, y, text: l.shown, size: NAME_SIZE, ink: "text", bold: l.primary });
    out.push({ is: "text", x: card.w - 12, y, text: l.type, size: NAME_SIZE - 0.5, ink: "soft", end: true });
  });
  if (card.more) out.push({ is: "text", x: INDENT, y: HEAD + (card.lines.length + 0.5) * ROW + 5, text: `and ${card.more} more`, size: NAME_SIZE - 0.5, ink: "faint" });
  return out;
}

interface End {
  x: number;
  y: number;
  /** Which way it leaves the card. */
  side: 1 | -1;
}
/** Both ends of a tie, on the sides of the cards that face each other. */
export function endsOf(tie: Tie, from: Card, to: Card): [End, End] {
  const [y1, y2] = [heightOf(from, tie.key.columns), heightOf(to, tie.key.to_columns)];
  const right = (c: Card, y: number): End => ({ x: c.x + c.w, y, side: 1 });
  const left = (c: Card, y: number): End => ({ x: c.x, y, side: -1 });
  const room = 24;
  if (from !== to && to.x + to.w + room <= from.x) return [left(from, y1), right(to, y2)];
  if (from !== to && from.x + from.w + room <= to.x) return [right(from, y1), left(to, y2)];
  // One above the other: round the side that is nearer.
  return Math.abs(from.x - to.x) < Math.abs(from.x + from.w - to.x - to.w) ? [left(from, y1), left(to, y2)] : [right(from, y1), right(to, y2)];
}

const n = (v: number): string => String(Math.round(v * 10) / 10);

/** A tie: many at the end that points, one at the other. */
export function tieMarks(tie: Tie, from: Card, to: Card, hot = false): Mark[] {
  const [a, b] = endsOf(tie, from, to);
  const ink: Ink = hot ? "hot" : "tie";
  const width = hot ? 2 : 1.3;
  const foot = 11;
  const [ax, bx] = [a.x + a.side * foot, b.x + b.side * foot];
  const same = a.side === b.side;
  const bend = same ? 38 + Math.min(60, Math.abs(a.y - b.y) / 8) : Math.max(26, Math.abs(ax - bx) * 0.45);
  const out: Mark[] = [
    { is: "way", d: `M${n(a.x)} ${n(a.y)}L${n(ax)} ${n(a.y)}C${n(ax + a.side * bend)} ${n(a.y)} ${n(bx + b.side * bend)} ${n(b.y)} ${n(bx)} ${n(b.y)}L${n(b.x)} ${n(b.y)}`, line: ink, width, dash: tie.guess ? "5 4" : undefined },
    { is: "way", d: `M${n(b.x + b.side * 7)} ${n(b.y - 5)}L${n(b.x + b.side * 7)} ${n(b.y + 5)}`, line: ink, width },
  ];
  if (tie.single) out.push({ is: "way", d: `M${n(a.x + a.side * 7)} ${n(a.y - 5)}L${n(a.x + a.side * 7)} ${n(a.y + 5)}`, line: ink, width });
  else out.push({ is: "way", d: `M${n(a.x)} ${n(a.y - 5.5)}L${n(ax)} ${n(a.y)}L${n(a.x)} ${n(a.y + 5.5)}`, line: ink, width });
  if (tie.empty) out.push({ is: "dot", x: b.x + b.side * 14, y: b.y, r: 3.4, fill: "paper", line: ink });
  return out;
}

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}
export function boundsOf(cards: readonly Card[], room = 0): Bounds {
  if (!cards.length) return { x: 0, y: 0, w: 1, h: 1 };
  const [x, y] = [Math.min(...cards.map((c) => c.x)) - room, Math.min(...cards.map((c) => c.y)) - room];
  return { x, y, w: Math.max(...cards.map((c) => c.x + c.w)) + room - x, h: Math.max(...cards.map((c) => c.y + c.h)) + room - y };
}

const moved = (m: Mark, x: number, y: number): Mark =>
  m.is === "way" ? { ...m, d: m.d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, a: string, b: string) => `${n(Number(a) + x)} ${n(Number(b) + y)}`) } : { ...m, x: m.x + x, y: m.y + y };

/** All of it, for a file or for paper. */
export function picture(cards: readonly Card[], ties: readonly Tie[]): { marks: Mark[]; bounds: Bounds } {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const marks = ties.flatMap((t) => {
    const [from, to] = [byId.get(t.from), byId.get(t.to)];
    return from && to ? tieMarks(t, from, to) : [];
  });
  for (const c of cards) marks.push(...cardMarks(c).map((m) => moved(m, c.x, c.y)));
  // A tie can go round the side of a card.
  return { marks, bounds: boundsOf(cards, 72) };
}
