/** Where the tables go: what is pointed at on the left, what points at it on
 *  its right, each group of tied tables by itself, and the loose ones after. */
export interface Box {
  id: string;
  w: number;
  h: number;
}
export type Spot = [x: number, y: number];

const ACROSS = 96;
const BELOW = 28;
const APART = 72;
/** Width over height, as a window is. */
const SHAPE = 1.7;

interface Piece {
  w: number;
  h: number;
  at: Map<string, Spot>;
}

/** One group of tied tables. */
function grouped(boxes: readonly Box[], links: readonly [child: string, parent: string][]): Piece {
  const byId = new Map(boxes.map((b) => [b.id, b]));
  const next = new Map<string, string[]>(boxes.map((b) => [b.id, []]));
  for (const [child, parent] of links) if (child !== parent && !next.get(parent)!.includes(child)) next.get(parent)!.push(child);

  // A tie that goes back to where it came from does not count.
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
  for (const { id } of [...boxes.filter((b) => !entered.has(b.id)), ...boxes]) if (!state.has(id)) visit(id);
  const before = new Map<string, string[]>(boxes.map((b) => [b.id, []]));
  for (const [id, all] of next) for (const to of all) before.get(to)!.push(id);
  const depth = new Map(boxes.map((b) => [b.id, 0]));
  for (const id of order) for (const to of next.get(id)!) depth.set(to, Math.max(depth.get(to)!, depth.get(id)! + 1));
  // What has nothing before it stands next to the first that needs it.
  for (const id of order) if (!before.get(id)!.length && next.get(id)!.length) depth.set(id, Math.min(...next.get(id)!.map((to) => depth.get(to)!)) - 1);

  const layers: string[][] = [];
  for (const { id } of boxes) (layers[depth.get(id)!] ??= []).push(id);
  const rows = layers.filter(Boolean);
  const place = new Map<string, number>();
  const count = (): void => rows.forEach((l) => l.forEach((id, i) => place.set(id, i - (l.length - 1) / 2)));
  count();
  for (let turn = 0; turn < 8; turn++) {
    const near = turn % 2 ? next : before;
    for (const layer of turn % 2 ? [...rows].reverse() : rows) {
      const score = new Map(
        layer.map((id) => {
          const all = near.get(id)!;
          return [id, all.length ? all.reduce((sum, n) => sum + place.get(n)!, 0) / all.length : place.get(id)!];
        }),
      );
      layer.sort((a, b) => score.get(a)! - score.get(b)!);
      count();
    }
  }

  // A table that everything points at would make a column without end: it is
  // cut in more, so the whole keeps the shape of a window.
  const area = boxes.reduce((sum, b) => sum + (b.w + ACROSS) * (b.h + BELOW), 0);
  const tall = Math.max(...boxes.map((b) => b.h), Math.sqrt(area / SHAPE) * 1.25);
  const columns: string[][] = rows.flatMap((layer) => {
    const all = layer.reduce((sum, id) => sum + byId.get(id)!.h + BELOW, 0);
    const pieces = Math.max(1, Math.ceil(all / tall));
    const out: string[][] = [[]];
    let used = 0;
    for (const id of layer) {
      const { h } = byId.get(id)!;
      if (used > 0 && used + h > all / pieces + BELOW && out.length < pieces) {
        out.push([]);
        used = 0;
      }
      out[out.length - 1]!.push(id);
      used += h + BELOW;
    }
    return out;
  });

  const at = new Map<string, Spot>();
  const middle = new Map<string, number>();
  let x = 0;
  for (const column of columns) {
    const w = Math.max(...column.map((id) => byId.get(id)!.w));
    const wanted = column.map((id) => {
      const known = before.get(id)!.filter((n) => middle.has(n));
      return known.length ? known.reduce((sum, n) => sum + middle.get(n)!, 0) / known.length : null;
    });
    const whole = column.reduce((sum, id) => sum + byId.get(id)!.h + BELOW, -BELOW);
    const towards = wanted.filter((y): y is number => y !== null);
    let y = (towards.length ? towards.reduce((a, b) => a + b, 0) / towards.length : 0) - whole / 2;
    for (const id of column) {
      const { h } = byId.get(id)!;
      at.set(id, [x, y]);
      middle.set(id, y + h / 2);
      y += h + BELOW;
    }
    x += w + ACROSS;
  }
  const top = Math.min(...[...at.values()].map(([, y]) => y));
  let h = 0;
  for (const [id, spot] of at) {
    spot[1] -= top;
    h = Math.max(h, spot[1] + byId.get(id)!.h);
  }
  return { w: x - ACROSS, h, at };
}

/** The tables tied to nothing, in even columns. */
function loose(boxes: readonly Box[], wide: number): Piece {
  const w = Math.max(...boxes.map((b) => b.w));
  const many = Math.max(1, Math.min(boxes.length, Math.round((wide + BELOW) / (w + BELOW))));
  const heights = Array<number>(many).fill(0);
  const at = new Map<string, Spot>();
  for (const b of boxes) {
    const i = heights.indexOf(Math.min(...heights));
    at.set(b.id, [i * (w + BELOW), heights[i]!]);
    heights[i]! += b.h + BELOW;
  }
  return { w: many * (w + BELOW) - BELOW, h: Math.max(...heights) - BELOW, at };
}

/** A place for each box. The same boxes and links always give the same ones. */
export function layout(boxes: readonly Box[], links: readonly [child: string, parent: string][]): Map<string, Spot> {
  const group = new Map(boxes.map((b) => [b.id, b.id]));
  const top = (id: string): string => {
    let at = id;
    while (group.get(at) !== at) at = group.get(at)!;
    group.set(id, at);
    return at;
  };
  const here = links.filter(([a, b]) => group.has(a) && group.has(b));
  for (const [a, b] of here) group.set(top(a), top(b));
  const sets = new Map<string, Box[]>();
  for (const b of boxes) sets.set(top(b.id), [...(sets.get(top(b.id)) ?? []), b]);
  const tied = [...sets.entries()].filter(([, all]) => all.length > 1);
  const pieces = tied
    .map(([root, all]) => grouped(all, here.filter(([a]) => top(a) === root)))
    .sort((a, b) => b.w * b.h - a.w * a.h);

  const alone = [...sets.values()].filter((all) => all.length === 1).flat();
  const area = pieces.reduce((sum, p) => sum + (p.w + APART) * (p.h + APART), 0) + alone.reduce((sum, b) => sum + (b.w + BELOW) * (b.h + BELOW), 0);
  const wide = Math.max(...pieces.map((p) => p.w), Math.sqrt(area * SHAPE));
  if (alone.length) pieces.push(loose(alone, wide));

  const out = new Map<string, Spot>();
  let [x, y, high] = [0, 0, 0];
  for (const piece of pieces) {
    if (x > 0 && x + piece.w > wide * 1.05) [x, y, high] = [0, y + high + APART, 0];
    for (const [id, [dx, dy]] of piece.at) out.set(id, [Math.round(x + dx), Math.round(y + dy)]);
    x += piece.w + APART;
    high = Math.max(high, piece.h);
  }
  return out;
}
