/** Where each pixel of the picture ends up. */
import type { Box, Edit, Size } from "./edit";

/** As in `setTransform`: x' = ax + cy + e, y' = bx + dy + f. */
export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];
export interface Point {
  x: number;
  y: number;
}

/** `second` after `first`. */
function chain(first: Matrix, second: Matrix): Matrix {
  const [a, b, c, d, e, f] = first;
  const [A, B, C, D, E, F] = second;
  return [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F];
}
const move = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
const spin = (degrees: number): Matrix => {
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return [cos, sin, -sin, cos, 0, 0];
};
export const at = ([a, b, c, d, e, f]: Matrix, { x, y }: Point): Point => ({ x: a * x + c * y + e, y: b * x + d * y + f });
export function back([a, b, c, d, e, f]: Matrix): Matrix {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** What is left of the picture once it is turned and tilted, before the crop:
 *  the largest part of the same shape with no empty corner, or all of it. */
export function frameOf(size: Size, edit: Edit): Size {
  const [width, height] = edit.turn % 2 ? [size.height, size.width] : [size.width, size.height];
  const angle = (Math.abs(edit.tilt) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  if (edit.corners) return { width: width * cos + height * sin, height: width * sin + height * cos };
  const zoom = cos + sin * Math.max(width / height, height / width);
  return { width: width / zoom, height: height / zoom };
}
export function sizeOf(size: Size, edit: Edit): Size {
  const frame = frameOf(size, edit);
  return { width: Math.max(1, Math.round(frame.width * (edit.crop?.width ?? 1))), height: Math.max(1, Math.round(frame.height * (edit.crop?.height ?? 1))) };
}
/** From the picture to what is seen. `whole` leaves the crop out. */
export function matrixOf(size: Size, edit: Edit, whole = false): Matrix {
  const frame = frameOf(size, edit);
  let m = chain(move(-size.width / 2, -size.height / 2), spin(edit.turn * 90));
  m = chain(m, [edit.flipX ? -1 : 1, 0, 0, edit.flipY ? -1 : 1, 0, 0]);
  m = chain(m, spin(edit.tilt));
  m = chain(m, move(frame.width / 2, frame.height / 2));
  return whole || !edit.crop ? m : chain(m, move(-edit.crop.x * frame.width, -edit.crop.y * frame.height));
}

/** A quarter clockwise, as it is seen: the crop goes with it. */
export function turned(edit: Edit): Partial<Edit> {
  const way = edit.flipX !== edit.flipY ? 3 : 1;
  const crop = edit.crop && { x: 1 - edit.crop.y - edit.crop.height, y: edit.crop.x, width: edit.crop.height, height: edit.crop.width };
  return { turn: ((edit.turn + way) % 4) as Edit["turn"], crop };
}
export function flipped(edit: Edit, across: boolean): Partial<Edit> {
  const { crop } = edit;
  if (across) return { flipX: !edit.flipX, tilt: -edit.tilt, crop: crop && { ...crop, x: 1 - crop.x - crop.width } };
  return { flipY: !edit.flipY, tilt: -edit.tilt, crop: crop && { ...crop, y: 1 - crop.y - crop.height } };
}

const WHOLE: Box = { x: 0, y: 0, width: 1, height: 1 };
const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));
/** The largest part with these proportions, where the crop is now. */
export function withRatio(crop: Box | null, ratio: number, frame: Size): Box {
  const wanted = (ratio * frame.height) / frame.width;
  const width = Math.min(1, wanted);
  const height = width / wanted;
  const { x, y, width: w, height: h } = crop ?? WHOLE;
  return { x: clamp(x + w / 2 - width / 2, 0, 1 - width), y: clamp(y + h / 2 - height / 2, 0, 1 - height), width, height };
}

export type Handle = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
/** The crop, as one of its handles is dragged by this much of the frame. The
 *  proportions, when they are fixed, are those of the frame too. */
export function dragged(crop: Box, handle: Handle, dx: number, dy: number, wanted: number | null, least: Size): Box {
  if (handle === "move") return { ...crop, x: clamp(crop.x + dx, 0, 1 - crop.width), y: clamp(crop.y + dy, 0, 1 - crop.height) };
  const [right, bottom] = [crop.x + crop.width, crop.y + crop.height];
  const [west, north] = [handle.includes("w"), handle.includes("n")];
  let width = west ? right - clamp(crop.x + dx, 0, right - least.width) : handle.includes("e") ? clamp(right + dx, crop.x + least.width, 1) - crop.x : crop.width;
  let height = north ? bottom - clamp(crop.y + dy, 0, bottom - least.height) : handle.includes("s") ? clamp(bottom + dy, crop.y + least.height, 1) - crop.y : crop.height;
  if (wanted) {
    // The side that was dragged leads, and the other follows while there is room.
    if (handle === "n" || handle === "s") width = height * wanted;
    else height = width / wanted;
    const most = { width: west ? right : 1 - crop.x, height: north ? bottom : 1 - crop.y };
    const fit = Math.min(1, most.width / width, most.height / height);
    width *= fit;
    height *= fit;
  }
  return { x: west ? right - width : crop.x, y: north ? bottom - height : crop.y, width, height };
}
export const isWhole = (box: Box): boolean => box.x < 0.001 && box.y < 0.001 && box.width > 0.999 && box.height > 0.999;
