/** What is kept of a picture and what is taken away. */
import type { Rgb } from "./colour";
import type { Box, Mask, Pixels, Size } from "./edit";
import type { Point } from "./geometry";

/** A mask does not have to be as fine as a large photo, and there is one for
 *  each step back. */
const MOST = 2400;
export function maskSize({ width, height }: Size): Size {
  const by = Math.min(1, MOST / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)) };
}
const everything = ({ width, height }: Size): Uint8ClampedArray => new Uint8ClampedArray(width * height).fill(255);

/** What is in both. */
export function both(one: Mask | null, other: Mask): Mask {
  if (!one) return other;
  return { ...other, data: other.data.map((v, i) => Math.min(v, one.data[i]!)) };
}

/** A stroke of the brush: the points are of the mask, in its pixels. */
export function stroke(mask: Mask | null, size: Size, points: readonly Point[], radius: number, softness: number, keep: boolean): Mask {
  const data = mask ? mask.data.slice() : everything(size);
  const inner = radius * (1 - softness);
  const touch = (from: Point, to: Point): void => {
    const [left, right] = [Math.min(from.x, to.x) - radius, Math.max(from.x, to.x) + radius];
    const [top, bottom] = [Math.min(from.y, to.y) - radius, Math.max(from.y, to.y) + radius];
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const length = dx * dx + dy * dy;
    for (let y = Math.max(0, Math.floor(top)); y < Math.min(size.height, bottom); y++)
      for (let x = Math.max(0, Math.floor(left)); x < Math.min(size.width, right); x++) {
        const along = length ? Math.min(1, Math.max(0, ((x + 0.5 - from.x) * dx + (y + 0.5 - from.y) * dy) / length)) : 0;
        const away = Math.hypot(x + 0.5 - from.x - along * dx, y + 0.5 - from.y - along * dy);
        const by = Math.min(1, Math.max(0, (radius - away) / Math.max(1, radius - inner)));
        if (!by) continue;
        const i = y * size.width + x;
        // Going over the same place twice does not add up.
        data[i] = keep ? Math.max(data[i]!, by * 255) : Math.min(data[i]!, 255 - by * 255);
      }
  };
  points.forEach((p, i) => touch(points[i - 1] ?? p, p));
  return { width: size.width, height: size.height, data };
}

/** How different two colours look, from 0 to about 1. */
function apart(r: number, g: number, b: number, to: Rgb): number {
  const mean = (r + to[0]) / 2;
  const [dr, dg, db] = [r - to[0], g - to[1], b - to[2]];
  return Math.sqrt((2 + mean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - mean) / 256) * db * db) / 765;
}
/**
 * Takes a colour away: everywhere, or only what touches `from`. Colours that
 * are almost it are taken in part, which leaves a soft edge.
 */
export function withoutColour({ width, height, data }: Pixels, colour: Rgb, tolerance: number, from: Point | null): Mask {
  const full = (tolerance / 100) * 0.6 + 0.004;
  const edge = full * 1.35 + 0.015;
  const away = (i: number): number => apart(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!, colour);
  const kept = (d: number): number => (d <= full ? 0 : d >= edge ? 255 : (255 * (d - full)) / (edge - full));
  const out = everything({ width, height });
  if (!from) {
    for (let i = 0; i < out.length; i++) out[i] = kept(away(i));
    return { width, height, data: out };
  }
  const start = Math.min(height - 1, Math.max(0, Math.floor(from.y))) * width + Math.min(width - 1, Math.max(0, Math.floor(from.x)));
  const seen = new Uint8Array(width * height);
  const next = [start];
  seen[start] = 1;
  while (next.length) {
    const i = next.pop()!;
    const d = away(i);
    out[i] = kept(d);
    // An edge is where it stops.
    if (d > full) continue;
    const x = i % width;
    const near = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width];
    for (const n of near)
      if (n >= 0 && n < seen.length && !seen[n]) {
        seen[n] = 1;
        next.push(n);
      }
  }
  return { width, height, data: out };
}
/** The colour around the picture, when it is one. */
export function colourAround({ width, height, data }: Pixels): Rgb | null {
  const at = (x: number, y: number): Rgb => [data[(y * width + x) * 4]!, data[(y * width + x) * 4 + 1]!, data[(y * width + x) * 4 + 2]!];
  const first = at(0, 0);
  const around: Rgb[] = [];
  for (let i = 0; i < 40; i++) {
    const [x, y] = [Math.floor((i / 39) * (width - 1)), Math.floor((i / 39) * (height - 1))];
    around.push(at(x, 0), at(x, height - 1), at(0, y), at(width - 1, y));
  }
  return around.filter((c) => apart(...c, first) < 0.04).length > around.length * 0.94 ? first : null;
}

/** The part where there is something: not transparent, nor of the colour
 *  there is all around. Nothing when that is all of it. */
export function something(pixels: Pixels): Box | null {
  const { width, height, data } = pixels;
  const empty = data[3]! < 8;
  const colour = colourAround(pixels);
  if (!empty && !colour) return null;
  const is = (i: number): boolean => (empty ? data[i * 4 + 3]! > 8 : apart(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!, colour!) > 0.05);
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (is(y * width + x)) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
  if (right < 0 || (left === 0 && top === 0 && right === width - 1 && bottom === height - 1)) return null;
  return { x: left / width, y: top / height, width: (right - left + 1) / width, height: (bottom - top + 1) / height };
}
/** How much of the picture is taken away, from 0 to 1. */
export const taken = (mask: Mask): number => mask.data.reduce((sum, v) => sum + 255 - v, 0) / 255 / mask.data.length;
