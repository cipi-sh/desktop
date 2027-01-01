import { computed, markRaw, ref, shallowReactive, shallowRef } from "vue";

import { cut, encode, lookIn, read, trash, write, type Place } from "./backend";
import { rgb } from "./lib/colour";
import { AS_IT_IS, isTouched, type Edit, type Size } from "./lib/edit";
import { enhance } from "./lib/enhance";
import { baseOf, formatInfo, isMoving, type Format } from "./lib/files";
import { sizeOf } from "./lib/geometry";
import { both, maskSize } from "./lib/mask";
import { canvasOf, developed, open as openLayer, pixelsOf, put, shown, smaller, type Layer } from "./render";

/** A picture that is open, with what was done to it. */
export interface Picture {
  id: string;
  name: string;
  /** Where it is, if it is somewhere: one that was pasted is not yet. */
  place: Place | null;
  /** Of the file, in bytes. */
  weight: number;
  moving: boolean;
  whole: Layer;
  small: Layer;
  edit: Edit;
  before: Edit[];
  after: Edit[];
  /** As it was last saved. */
  saved: Edit;
  thumb: string;
}
/** How many steps back. Each one that changes the mask holds another. */
const STEPS = 60;

const pictures = shallowReactive(new Map<string, Picture>());
/** Waiting to be made together. */
export const batch = shallowRef<{ place: Place; weight: number; size: Size | null }[]>([]);
/** Counts the changes, so that what is shown follows. */
const beat = ref(0);

export const keyOf = (place: Place): string => `${place.site ?? ""}:${place.path}`;
let count = 0;

export function thumbOf(layer: Layer, edit: Edit, longest = 72): string {
  const canvas = canvasOf({ width: 1, height: 1 });
  put(canvas, shown(layer, edit, { longest }));
  return canvas.toDataURL();
}

export function useImages() {
  const list = computed(() => [...pictures.values()]);

  async function add(bytes: Uint8Array, name: string, place: Place | null): Promise<Picture> {
    const id = `p${++count}`;
    const whole = markRaw(await openLayer(bytes, name));
    const small = markRaw(smaller(whole));
    const picture: Picture = { id, name, place, weight: bytes.length, moving: isMoving(bytes), whole, small, edit: AS_IT_IS, before: [], after: [], saved: AS_IT_IS, thumb: thumbOf(small, AS_IT_IS) };
    pictures.set(id, shallowReactive(picture));
    return pictures.get(id)!;
  }
  /** The one that is open already stays as it is. */
  async function open(place: Place): Promise<Picture> {
    const there = list.value.find((p) => p.place && keyOf(p.place) === keyOf(place));
    return there ?? add(await read(place), baseOf(place.path), place);
  }
  const close = (id: string): void => void pictures.delete(id);
  const find = (id: string): Picture | null => pictures.get(id) ?? null;

  /** While a slider moves: it can be undone once, when it stops. */
  function preview(picture: Picture, more: Partial<Edit>): void {
    picture.edit = { ...picture.edit, ...more };
    beat.value++;
  }
  function keep(picture: Picture, from: Edit): void {
    if (from === picture.edit) return;
    picture.before = [...picture.before, from].slice(-STEPS);
    picture.after = [];
    picture.thumb = thumbOf(picture.small, picture.edit);
  }
  function change(picture: Picture, more: Partial<Edit>): void {
    const from = picture.edit;
    preview(picture, more);
    keep(picture, from);
  }
  function step(picture: Picture, back: boolean): void {
    const [from, to] = back ? [picture.before, picture.after] : [picture.after, picture.before];
    const edit = from[from.length - 1];
    if (!edit) return;
    const now = picture.edit;
    if (back) [picture.before, picture.after] = [from.slice(0, -1), [...to, now]];
    else [picture.after, picture.before] = [from.slice(0, -1), [...to, now]];
    picture.edit = edit;
    picture.thumb = thumbOf(picture.small, edit);
    beat.value++;
  }
  const isDirty = (picture: Picture): boolean => picture.edit !== picture.saved && (isTouched(picture.edit) || isTouched(picture.saved));

  return { list, beat, add, open, close, find, preview, keep, change, step, isDirty };
}

/** The mask of the subject, for a picture at the size masks have. */
export async function subjectOf(layer: Layer): Promise<{ mask: NonNullable<Edit["mask"]> }> {
  const size = maskSize(layer.size);
  const pixels = pixelsOf(smaller(layer, Math.max(size.width, size.height)).canvas);
  return { mask: { width: pixels.width, height: pixels.height, data: await cut(pixels) } };
}
export async function cutSubject(picture: Picture): Promise<Partial<Edit>> {
  const { mask } = await subjectOf(picture.whole);
  return { mask: both(picture.edit.mask, mask) };
}

export interface Output {
  format: Format;
  quality: number;
  /** The width it is saved at. */
  width: number;
}
export const outputSize = (picture: { whole: Layer; edit: Edit }, width: number): Size => {
  const size = sizeOf(picture.whole.size, picture.edit);
  return { width, height: Math.max(1, Math.round((size.height * width) / size.width)) };
};
/** The file of a picture, at the widths that are asked for. */
export async function make(whole: Layer, edit: Edit, output: Output, widths: readonly number[]): Promise<Uint8Array[]> {
  const size = sizeOf(whole.size, edit);
  const pixels = await developed(whole, edit);
  const out: Uint8Array[] = [];
  for (const width of widths) {
    const to: [number, number] = [width, Math.max(1, Math.round((size.height * width) / size.width))];
    out.push(await encode(pixels, { format: output.format, quality: output.quality, size: to, behind: rgb(edit.behind ?? "#ffffff") }));
  }
  return out;
}

export interface Recipe {
  format: Format | "same";
  quality: number;
  /** The longest side, or none. */
  longest: number | null;
  enhance: boolean;
  cut: boolean;
}
/** One picture of many, without a page of its own. */
export async function cook(place: Place, recipe: Recipe, format: Format): Promise<{ bytes: Uint8Array; size: Size; before: number }> {
  const bytes = await read(place);
  if (isMoving(bytes)) throw new Error("It moves, and only its first picture would be left.");
  const whole = await openLayer(bytes, baseOf(place.path));
  const edit: Edit = { ...AS_IT_IS, ...(recipe.enhance ? enhance(pixelsOf(smaller(whole, 800).canvas)) : {}), ...(recipe.cut ? await subjectOf(whole) : {}) };
  const by = Math.min(1, (recipe.longest ?? Infinity) / Math.max(whole.size.width, whole.size.height));
  const width = Math.max(1, Math.round(whole.size.width * by));
  const quality = formatInfo(format).id === "ico" ? 100 : recipe.quality;
  const [made] = await make(whole, edit, { format, quality, width }, [width]);
  return { bytes: made!, size: outputSize({ whole, edit }, width), before: bytes.length };
}

/** Writes a picture. What it takes the place of goes to the trash, where it
 *  can be found again. */
export async function save(place: Place, bytes: Uint8Array, replaces: Place | null): Promise<void> {
  const same = replaces && keyOf(replaces) === keyOf(place);
  if (same) {
    await trash(replaces);
    await write(place, bytes, true).catch((e: Error) => {
      throw new Error(`${e.message} The original is in the trash.`);
    });
    return;
  }
  await write(place, bytes, false);
  if (replaces) await trash(replaces);
}

const looked = shallowReactive(new Map<string, Awaited<ReturnType<typeof lookIn>>>());
/** The pictures of a site, as they were when it was last looked at. */
export function useAssets() {
  async function look(site: string): Promise<void> {
    looked.set(site, await lookIn(site));
  }
  return { looked, look };
}
/** For the tests. */
export function resetImages(): void {
  pictures.clear();
  looked.clear();
  batch.value = [];
}
