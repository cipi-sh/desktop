import { toMermaid, readMermaid, withWords } from "@/areas/brief/draw/mermaid";
import { COLOURS, type Drawing } from "@/areas/brief/draw/model";

/** A drawing inside a page: a block of Mermaid, which GitHub draws too. Where
 *  things are is a comment in it. */
const PLACE = /^[ \t]*%% cipi (\{.*\})[ \t]*$/m;

export function writeBlock(d: Drawing): string {
  const at = Object.fromEntries(d.shapes.map((s) => [s.id, [s.x, s.y, s.w, s.h, ...((s.kind === "text" || s.kind === "area") && s.colour !== "plain" ? [s.colour] : [])]]));
  const place = { at, ...(d.strokes.length ? { pen: d.strokes.map((s) => [s.colour, ...s.points.flat()]) } : {}) };
  return `${toMermaid(d) || "flowchart TD"}\n  %% cipi ${JSON.stringify(place)}`;
}
/** The drawing of a block, or nothing when it is another kind of diagram. */
export function readBlock(code: string): Drawing | null {
  const words = readMermaid(code);
  if (!words) return null;
  let place: { at?: Record<string, unknown[]>; pen?: unknown[][] } = {};
  try {
    place = JSON.parse(PLACE.exec(code)?.[1] ?? "{}") as typeof place;
  } catch {
    // Somebody cut it: everything finds its place again.
  }
  const number = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const colour = (v: unknown): Drawing["shapes"][number]["colour"] => COLOURS.find((c) => c === v) ?? "plain";
  const before: Drawing = {
    version: 1, arrows: [],
    shapes: words.shapes.flatMap((s) => {
      const at = place.at?.[s.id];
      if (!Array.isArray(at) || !at.slice(0, 4).every(number) || at.length < 4) return [];
      const [x, y, w, h] = at as number[];
      return [{ id: s.id, kind: s.kind ?? "box", x: x!, y: y!, w: w!, h: h!, text: s.text ?? s.id, colour: colour(at[4]) }];
    }),
    strokes: (Array.isArray(place.pen) ? place.pen : []).filter(Array.isArray).map((p, i) => {
      const all = p.slice(1).filter(number);
      return { id: `s${i + 1}`, colour: colour(p[0]), points: Array.from({ length: Math.floor(all.length / 2) }, (_, n): [number, number] => [all[n * 2]!, all[n * 2 + 1]!]) };
    }).filter((s) => s.points.length > 1),
  };
  return withWords(before, words);
}
export const withoutPlace = (code: string): string => code.replace(PLACE, "").trimEnd();
