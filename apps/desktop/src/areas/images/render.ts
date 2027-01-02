/** Draws pictures: opens files, puts each pixel in its place, and hands the
 *  rest to `lib/develop.ts`. */
import { develop } from "./lib/develop";
import type { Edit, Mask, Pixels, Size } from "./lib/edit";
import { matrixOf, sizeOf, frameOf } from "./lib/geometry";
import { typeOf } from "./lib/files";

/** What the picture is drawn from: whole for the file, small for the screen. */
export interface Layer {
  canvas: HTMLCanvasElement;
  /** Of the picture it stands for. */
  size: Size;
}
/** More than this does not fit in the canvas of a web page. */
const MOST = 80_000_000;
export const SMALL = 1500;

export function canvasOf({ width, height }: Size): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}
function pen(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This picture is too large to be drawn here.");
  context.imageSmoothingQuality = "high";
  return context;
}

const asData = (blob: Blob): Promise<string> =>
  new Promise((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => failed(reader.error);
    reader.readAsDataURL(blob);
  });
/** The picture in a file. What holds no pixels, like an SVG, gets some. */
export async function open(bytes: Uint8Array, name: string): Promise<Layer> {
  const blob = new Blob([bytes.slice().buffer], { type: typeOf(name) });
  let source: ImageBitmap | HTMLImageElement;
  let size: Size;
  try {
    source = await createImageBitmap(blob);
    size = { width: source.width, height: source.height };
  } catch {
    const image = new Image();
    image.src = await asData(blob);
    await image.decode().catch(() => {
      throw new Error(`${name} cannot be opened: it is damaged, or of a kind this computer does not read.`);
    });
    source = image;
    const [width, height] = [image.naturalWidth || 512, image.naturalHeight || 512];
    // A drawing is as sharp as it is drawn.
    const by = typeOf(name) === "image/svg+xml" ? Math.max(1, 1024 / Math.max(width, height)) : 1;
    size = { width: Math.round(width * by), height: Math.round(height * by) };
  }
  if (size.width * size.height > MOST) throw new Error(`${name} has ${Math.round((size.width * size.height) / 1e6)} megapixels. Up to 80 can be opened here.`);
  const canvas = canvasOf(size);
  pen(canvas).drawImage(source, 0, 0, size.width, size.height);
  if ("close" in source) source.close();
  return { canvas, size };
}
/** The same picture, no larger than the screen needs. */
export function smaller(layer: Layer, longest = SMALL): Layer {
  const by = longest / Math.max(layer.size.width, layer.size.height);
  if (by >= 1) return layer;
  const canvas = canvasOf({ width: layer.size.width * by, height: layer.size.height * by });
  pen(canvas).drawImage(layer.canvas, 0, 0, canvas.width, canvas.height);
  return { canvas, size: layer.size };
}
export const pixelsOf = (canvas: HTMLCanvasElement): Pixels => pen(canvas).getImageData(0, 0, canvas.width, canvas.height);

const masked = new WeakMap<HTMLCanvasElement, { mask: Mask; canvas: HTMLCanvasElement }>();
/** The picture without what the mask takes away. */
function through(canvas: HTMLCanvasElement, mask: Mask | null): HTMLCanvasElement {
  if (!mask) return canvas;
  const made = masked.get(canvas);
  if (made?.mask === mask) return made.canvas;
  const holes = canvasOf(mask);
  const pixels = new ImageData(mask.width, mask.height);
  for (let i = 0; i < mask.data.length; i++) pixels.data[i * 4 + 3] = mask.data[i]!;
  pen(holes).putImageData(pixels, 0, 0);
  const out = made?.canvas ?? canvasOf(canvas);
  const context = pen(out);
  context.globalCompositeOperation = "copy";
  context.drawImage(canvas, 0, 0);
  context.globalCompositeOperation = "destination-in";
  context.drawImage(holes, 0, 0, out.width, out.height);
  context.globalCompositeOperation = "source-over";
  masked.set(canvas, { mask, canvas: out });
  return out;
}

export interface Wanted {
  /** The longest side, in pixels. */
  longest?: number;
  /** With what the crop takes away. */
  whole?: boolean;
}
/** Each pixel in its place, before its colours are changed. */
export function placed(layer: Layer, edit: Edit, { longest, whole }: Wanted = {}): Pixels {
  const size = whole ? frameOf(layer.size, edit) : sizeOf(layer.size, edit);
  const by = Math.min(1, (longest ?? Infinity) / Math.max(size.width, size.height));
  const canvas = canvasOf({ width: size.width * by, height: size.height * by });
  const context = pen(canvas);
  const [a, b, c, d, e, f] = matrixOf(layer.size, edit, whole);
  context.setTransform(a * by, b * by, c * by, d * by, e * by, f * by);
  context.drawImage(through(layer.canvas, edit.mask), 0, 0, layer.size.width, layer.size.height);
  return pixelsOf(canvas);
}
export const shown = (layer: Layer, edit: Edit, wanted: Wanted): Pixels => develop(placed(layer, edit, wanted), edit);
export function put(canvas: HTMLCanvasElement, { width, height, data }: Pixels): void {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  pen(canvas).putImageData(new ImageData(data, width, height), 0, 0);
}

let worker: Worker | null = null;
let asked = 0;
const waiting = new Map<number, { done: (pixels: Pixels) => void; failed: (e: Error) => void }>();
/** The whole picture, as it is saved. */
export function developed(layer: Layer, edit: Edit, longest?: number): Promise<Pixels> {
  const pixels = placed(layer, edit, { longest });
  if (typeof Worker === "undefined") return Promise.resolve(develop(pixels, edit));
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; pixels: Pixels }>) => {
      waiting.get(data.id)?.done(data.pixels);
      waiting.delete(data.id);
    };
    worker.onerror = () => {
      waiting.forEach((w) => w.failed(new Error("The picture is too large for the memory there is.")));
      waiting.clear();
      worker?.terminate();
      worker = null;
    };
  }
  const id = ++asked;
  return new Promise((done, failed) => {
    waiting.set(id, { done, failed });
    const { width, height, data } = pixels;
    worker?.postMessage({ id, pixels: { width, height, data }, edit: { ...edit, duo: [...edit.duo], crop: null, mask: null } }, [data.buffer]);
  });
}
