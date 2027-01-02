import { GROUND, PAPER } from "./colours";
import { boundsOf, fontOf, LINE, linesOf, outline, strokeBox, strokePath, textArea, wayOf, wrapped } from "./geometry";
import type { Drawing } from "./model";

const ROOM = 36;
/** A picture is never larger than this on a side. */
const MOST = 4096;

/** The drawing as a PNG, with the typeface of the page. */
export async function asPicture(d: Drawing): Promise<Uint8Array | null> {
  const byId = new Map(d.shapes.map((s) => [s.id, s]));
  const ways = d.arrows.flatMap((a) => {
    const [from, end] = [byId.get(a.from), byId.get(a.to)];
    return from && end ? [{ a, way: wayOf(a, from, end, d.arrows, d.shapes) }] : [];
  });
  // An arrow can go around, and its words with it.
  const words = ways.map(({ a, way }) => ({ x: way.middle.x - Math.min(85, a.text.length * 4), y: way.middle.y, w: Math.min(170, a.text.length * 8), h: 0 }));
  const box = boundsOf([...d.shapes, ...d.strokes.map(strokeBox), ...words]);
  if (!box) return null;
  await document.fonts?.load?.(fontOf("box")).catch(() => undefined);
  const [w, h] = [box.w + ROOM * 2, box.h + ROOM * 2];
  const scale = Math.min(2, MOST / Math.max(w, h));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.ceil(w * scale), height: Math.ceil(h * scale) });
  const to = canvas.getContext("2d");
  if (!to) return null;
  to.fillStyle = GROUND;
  to.fillRect(0, 0, canvas.width, canvas.height);
  to.setTransform(scale, 0, 0, scale, (ROOM - box.x) * scale, (ROOM - box.y) * scale);
  to.lineJoin = "round";
  to.lineCap = "round";
  to.textBaseline = "middle";

  const shape = (s: Drawing["shapes"][number]): void => {
    const ink = PAPER[s.colour];
    const { body, over } = outline(s);
    to.lineWidth = 1.5;
    if (s.kind !== "text") {
      to.fillStyle = ink.fill;
      to.strokeStyle = ink.line;
      to.globalAlpha = s.kind === "area" ? 0.45 : 1;
      to.fill(new Path2D(body));
      to.globalAlpha = 1;
      to.setLineDash(s.kind === "area" ? [6, 5] : []);
      to.stroke(new Path2D(body));
      to.setLineDash([]);
      if (over) to.stroke(new Path2D(over));
    }
    const area = textArea(s);
    const lines = wrapped(s);
    to.font = fontOf(s.kind);
    to.fillStyle = s.kind === "text" && s.colour !== "plain" ? ink.line : ink.text;
    to.textAlign = area.align;
    const top = area.top ? area.y : area.y + (area.h - lines.length * LINE) / 2;
    lines.forEach((line, i) => to.fillText(line, area.align === "left" ? area.x : area.x + area.w / 2, top + (i + 0.5) * LINE));
  };
  d.shapes.filter((s) => s.kind === "area").sort((a, b) => b.w * b.h - a.w * a.h).forEach(shape);
  for (const { a, way } of ways) {
    to.strokeStyle = to.fillStyle = PAPER.plain.line;
    to.setLineDash(a.dashed ? [5, 5] : []);
    to.stroke(new Path2D(way.path));
    to.setLineDash([]);
    to.fill(new Path2D(way.heads));
  }
  d.shapes.filter((s) => s.kind !== "area").forEach(shape);
  for (const { a, way } of ways) {
    if (!a.text.trim()) continue;
    to.font = fontOf("box").replace("14px", "12.5px");
    to.textAlign = "center";
    const lines = linesOf(a.text, 160, to.font);
    const wide = Math.max(...lines.map((l) => to.measureText(l).width)) + 10;
    to.fillStyle = GROUND;
    to.fillRect(way.middle.x - wide / 2, way.middle.y - lines.length * 8.5, wide, lines.length * 17);
    to.fillStyle = PAPER.plain.text;
    lines.forEach((l, i) => to.fillText(l, way.middle.x, way.middle.y + (i - (lines.length - 1) / 2) * 17));
  }
  to.lineWidth = 2.5;
  for (const s of d.strokes) {
    to.strokeStyle = PAPER[s.colour].line;
    to.stroke(new Path2D(strokePath(s.points)));
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}
