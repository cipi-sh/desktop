import { boundsOf, grown } from "./geometry";
import type { Arrow, Shape } from "./model";

/** Puts shapes in order, for a drawing that came as words only: who starts an
 *  arrow comes before who it leads to. */
type Flow = "down" | "right";
interface Item {
  id: string;
  w: number;
  h: number;
}
const [BETWEEN, AFTER] = [40, 84];

/** One level: rows from the first to the last, each centred on what leads to it. */
function rows(items: readonly Item[], links: readonly [string, string][], flow: Flow): Map<string, { x: number; y: number }> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const next = new Map<string, string[]>(items.map((i) => [i.id, []]));
  for (const [a, b] of links) if (a !== b && byId.has(a) && byId.has(b) && !next.get(a)!.includes(b)) next.get(a)!.push(b);

  // An arrow that goes back to where it came from does not count.
  const state = new Map<string, "open" | "closed">();
  const order: string[] = [];
  const visit = (id: string): void => {
    state.set(id, "open");
    next.set(id, next.get(id)!.filter((to) => state.get(to) !== "open"));
    for (const to of next.get(id)!) if (!state.has(to)) visit(to);
    state.set(id, "closed");
    order.unshift(id);
  };
  const entered = new Set([...next.values()].flat());
  for (const { id } of [...items.filter((i) => !entered.has(i.id)), ...items]) if (!state.has(id)) visit(id);

  const depth = new Map(items.map((i) => [i.id, 0]));
  for (const id of order) for (const to of next.get(id)!) depth.set(to, Math.max(depth.get(to)!, depth.get(id)! + 1));
  const before = new Map<string, string[]>(items.map((i) => [i.id, []]));
  for (const [id, all] of next) for (const to of all) before.get(to)!.push(id);

  const layers: string[][] = [];
  for (const { id } of items) (layers[depth.get(id)!] ??= []).push(id);
  const place = new Map<string, number>();
  const count = (): void => layers.forEach((l) => l.forEach((id, i) => place.set(id, i - (l.length - 1) / 2)));
  count();
  for (let turn = 0; turn < 6; turn++) {
    const near = turn % 2 ? next : before;
    for (const layer of turn % 2 ? [...layers].reverse() : layers) {
      const score = new Map(layer.map((id) => {
        const all = near.get(id)!;
        return [id, all.length ? all.reduce((sum, n) => sum + place.get(n)!, 0) / all.length : place.get(id)!];
      }));
      layer.sort((a, b) => score.get(a)! - score.get(b)!);
      count();
    }
  }

  const [wide, deep] = flow === "down" ? (["w", "h"] as const) : (["h", "w"] as const);
  const centre = new Map<string, number>();
  const out = new Map<string, { x: number; y: number }>();
  let at = 0;
  for (const layer of layers) {
    const wanted = layer.map((id) => {
      const from = before.get(id)!.filter((b) => centre.has(b));
      return from.length ? from.reduce((sum, b) => sum + centre.get(b)!, 0) / from.length : null;
    });
    const put: number[] = [];
    layer.forEach((id, i) => {
      const size = byId.get(id)![wide];
      const least = i ? put[i - 1]! + byId.get(layer[i - 1]!)![wide] / 2 + BETWEEN + size / 2 : Number.NEGATIVE_INFINITY;
      put.push(Math.max(least, wanted[i] ?? (i ? least : 0)));
    });
    // Pushed to one side by who came first: the row goes back by half of that.
    const off = put.map((p, i) => (wanted[i] === null ? null : p - wanted[i]!)).filter((o): o is number => o !== null);
    const shift = off.length ? off.reduce((a, b) => a + b, 0) / off.length : (put[0]! + put[put.length - 1]!) / 2;
    const depthHere = Math.max(...layer.map((id) => byId.get(id)![deep]));
    layer.forEach((id, i) => {
      const item = byId.get(id)!;
      const c = put[i]! - shift;
      centre.set(id, c);
      const [x, y] = flow === "down" ? [c - item.w / 2, at + (depthHere - item.h) / 2] : [at + (depthHere - item.w) / 2, c - item.h / 2];
      out.set(id, { x: Math.round(x), y: Math.round(y) });
    });
    at += depthHere + AFTER;
  }
  return out;
}

/** `within` says which area each shape is in. */
export function laidOut(shapes: readonly Shape[], arrows: readonly Arrow[], within: ReadonlyMap<string, string>, flow: Flow = "down"): Shape[] {
  const sized = new Map(shapes.map((s) => [s.id, grown(s)]));
  const home = (id: string): string => within.get(id) ?? "";
  const up = (id: string): string[] => {
    const all = [id];
    for (let now = home(id); now && !all.includes(now); now = home(now)) all.push(now);
    return all;
  };
  const place = (area: string): void => {
    const here = shapes.filter((s) => home(s.id) === area);
    for (const s of here) if (s.kind === "area" && shapes.some((o) => home(o.id) === s.id)) place(s.id);
    // An arrow to something further in counts for the area it is in.
    const links = arrows.flatMap((a): [string, string][] => {
      const ends = [a.from, a.to].map((end) => up(end).find((id) => home(id) === area));
      return ends[0] && ends[1] ? [[ends[0], ends[1]]] : [];
    });
    const spots = rows(here.map((s) => sized.get(s.id)!), links, flow);
    for (const [id, at] of spots) move(id, at.x - sized.get(id)!.x, at.y - sized.get(id)!.y);
    if (!area) return;
    const box = boundsOf(here.map((s) => sized.get(s.id)!))!;
    sized.set(area, { ...sized.get(area)!, x: box.x - 28, y: box.y - 44, w: box.w + 56, h: box.h + 72 });
  };
  const move = (id: string, dx: number, dy: number): void => {
    for (const s of shapes) if (up(s.id).includes(id)) sized.set(s.id, { ...sized.get(s.id)!, x: sized.get(s.id)!.x + dx, y: sized.get(s.id)!.y + dy });
  };
  place("");
  return shapes.map((s) => sized.get(s.id)!);
}
