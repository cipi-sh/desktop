/** Does to the pixels what the user asked. The distances are parts of the
 *  picture, so that the small one on screen and the file look the same. */
import { EYE, flat, join, part, rgb, SAME, saturate, spinHue, tinted, type Mix } from "./colour";
import type { Edit, Pixels } from "./edit";
import { lookOf } from "./looks";

const clamp1 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const soft = (v: number): number => (v < 0.5 ? 2 * v * v : 1 - 2 * (1 - v) * (1 - v));

type Light = Pick<Edit, "light" | "contrast" | "highlights" | "shadows" | "whites" | "blacks" | "warmth" | "tint">;
/** What becomes of each value, for red, green and blue. They never cross: what
 *  was lighter stays lighter. */
export function tables(edit: Light): [Float32Array, Float32Array, Float32Array] {
  const low = -edit.blacks * 0.002;
  const high = 1 - edit.whites * 0.002;
  const gamma = 2 ** (-edit.light / 85);
  const [contrast, highlights, shadows] = [edit.contrast / 100, edit.highlights / 100, edit.shadows / 100];
  const tones = (v: number): number => {
    let x = clamp1((v - low) / (high - low)) ** gamma;
    x += shadows * 0.9 * x * (1 - x) * (1 - x) + highlights * 0.9 * x * x * (1 - x);
    return contrast >= 0 ? x + (soft(x) - x) * contrast : x + (0.5 - x) * -contrast * 0.6;
  };
  const made = (bend: number): Float32Array => Float32Array.from({ length: 256 }, (_, i) => clamp1(clamp1(tones(i / 255)) ** bend));
  return [made(2 ** (-edit.warmth / 300 - edit.tint / 700)), made(2 ** (edit.tint / 350)), made(2 ** (edit.warmth / 300 - edit.tint / 700))];
}

/** Everything that is a mix of the three colours, as one. */
function mixOf(edit: Edit): Mix {
  let mix = edit.saturation ? saturate(edit.saturation > 0 ? 1 + edit.saturation / 80 : 1 + edit.saturation / 100) : SAME;
  if (edit.hue) mix = join(mix, spinHue(edit.hue));
  return mix;
}
const isSame = (mix: Mix): boolean => mix.every((v, i) => v === SAME[i]);

function colours({ data }: Pixels, edit: Edit): void {
  const [red, green, blue] = tables(edit);
  const before = mixOf(edit);
  const look = lookOf(edit);
  const amount = edit.look === "none" ? 0 : edit.lookAmount / 100;
  const curve = amount && look.curve ? Float32Array.from({ length: 1025 }, (_, i) => i / 1024 + (look.curve!(i / 1024) - i / 1024) * amount) : null;
  const colour = rgb(edit.paintColour);
  const paint = edit.paint === "none" ? SAME : part(edit.paint === "solid" ? flat(colour) : tinted(colour), edit.paintAmount / 100);
  // Without a curve between them they are a single mix.
  const first = curve ? join(before, part(look.mix, amount)) : join(join(before, part(look.mix, amount)), paint);
  const second = curve && !isSame(paint) ? paint : null;
  const vibrance = edit.vibrance / 100;
  const plain = isSame(first);
  const [a, b, c, d, e, f, g, h, i, j, k, l] = first as [number, number, number, number, number, number, number, number, number, number, number, number];
  const [er, eg, eb] = EYE;
  for (let p = 0; p < data.length; p += 4) {
    let r = red[data[p]!]!;
    let n = green[data[p + 1]!]!;
    let u = blue[data[p + 2]!]!;
    if (vibrance) {
      const most = r > n ? (r > u ? r : u) : n > u ? n : u;
      const least = r < n ? (r < u ? r : u) : n < u ? n : u;
      // The duller a colour is, the more it gets.
      const by = 1 + vibrance * (1 - (most ? (most - least) / most : 0));
      const grey = r * er + n * eg + u * eb;
      r = grey + (r - grey) * by;
      n = grey + (n - grey) * by;
      u = grey + (u - grey) * by;
    }
    if (!plain) {
      const [x, y, z] = [r, n, u];
      r = a * x + b * y + c * z + d;
      n = e * x + f * y + g * z + h;
      u = i * x + j * y + k * z + l;
    }
    if (curve) {
      r = curve[(clamp1(r) * 1024 + 0.5) | 0]!;
      n = curve[(clamp1(n) * 1024 + 0.5) | 0]!;
      u = curve[(clamp1(u) * 1024 + 0.5) | 0]!;
      if (second) {
        const [x, y, z] = [r, n, u];
        r = second[0]! * x + second[1]! * y + second[2]! * z + second[3]!;
        n = second[4]! * x + second[5]! * y + second[6]! * z + second[7]!;
        u = second[8]! * x + second[9]! * y + second[10]! * z + second[11]!;
      }
    }
    data[p] = r * 255;
    data[p + 1] = n * 255;
    data[p + 2] = u * 255;
  }
}

/** The average around each pixel, along one way: three times is a soft blur. */
function smear(from: Float32Array, to: Float32Array, count: number, length: number, step: number, next: number, radius: number): void {
  const share = 1 / (radius * 2 + 1);
  for (let line = 0; line < count; line++) {
    for (let c = 0; c < 4; c++) {
      const start = line * next + c;
      const last = start + (length - 1) * step;
      let sum = from[start]! * (radius + 1);
      for (let i = 1; i <= radius; i++) sum += from[Math.min(start + i * step, last)]!;
      for (let i = 0; i < length; i++) {
        to[start + i * step] = sum * share;
        sum += from[Math.min(start + (i + radius + 1) * step, last)]! - from[Math.max(start + (i - radius) * step, start)]!;
      }
    }
  }
}
/** Blurred, with each colour counted as much as it can be seen. */
function blurred({ width, height, data }: Pixels, radius: number): Float32Array {
  const from = new Float32Array(data.length);
  for (let p = 0; p < data.length; p += 4) {
    const alpha = data[p + 3]! / 255;
    from[p] = data[p]! * alpha;
    from[p + 1] = data[p + 1]! * alpha;
    from[p + 2] = data[p + 2]! * alpha;
    from[p + 3] = data[p + 3]!;
  }
  const to = new Float32Array(data.length);
  for (let pass = 0; pass < 3; pass++) {
    smear(from, to, height, width, 4, width * 4, Math.min(radius, width - 1));
    smear(to, from, width, height, width * 4, 4, Math.min(radius, height - 1));
  }
  for (let p = 0; p < from.length; p += 4) {
    const alpha = from[p + 3]! / 255;
    if (alpha > 0) for (let c = p; c < p + 3; c++) from[c] = from[c]! / alpha;
  }
  return from;
}
function blur(pixels: Pixels, radius: number): void {
  pixels.data.set(blurred(pixels, radius));
}
function sharpen(pixels: Pixels, radius: number, by: number): void {
  const around = blurred(pixels, radius);
  const { data } = pixels;
  for (let p = 0; p < data.length; p += 4) for (let c = p; c < p + 3; c++) data[c] = data[c]! + (data[c]! - around[c]!) * by;
}

/** In squares of one colour. */
function squares({ width, height, data }: Pixels, side: number): void {
  for (let top = 0; top < height; top += side)
    for (let left = 0; left < width; left += side) {
      const [right, bottom] = [Math.min(left + side, width), Math.min(top + side, height)];
      const sum = [0, 0, 0, 0];
      for (let y = top; y < bottom; y++)
        for (let p = (y * width + left) * 4; p < (y * width + right) * 4; p += 4) {
          const alpha = data[p + 3]!;
          for (let c = 0; c < 3; c++) sum[c]! += data[p + c]! * alpha;
          sum[3]! += alpha;
        }
      const alpha = sum[3]!;
      const colour = [0, 1, 2].map((c) => (alpha ? sum[c]! / alpha : 0));
      colour.push(alpha / ((right - left) * (bottom - top)));
      for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) data.set(colour, (y * width + x) * 4);
    }
}

/** The same dot in the same place each time, from 0 to 1. */
function dot(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
function finish({ width, height, data }: Pixels, edit: Edit): void {
  const long = Math.max(width, height);
  const dark = edit.vignette / 100;
  const grain = edit.grain * 0.7;
  const cell = long / 1100;
  const half = Math.hypot(width, height) / 2;
  const opacity = edit.opacity / 100;
  const radius = ((edit.round / 100) * Math.min(width, height)) / 2;
  const behind = edit.behind ? rgb(edit.behind) : null;
  for (let y = 0; y < height; y++) {
    // How far into a corner this row is, if it is.
    const down = radius ? Math.max(radius - y - 0.5, y + 0.5 - (height - radius), 0) : 0;
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      if (dark || grain) {
        const away = dark ? Math.hypot(x - width / 2, y - height / 2) / half : 0;
        const t = clamp1((away - 0.35) / 0.7);
        const by = 1 - dark * 0.85 * t * t * (3 - 2 * t);
        const more = grain ? (dot(Math.floor(x / cell), Math.floor(y / cell)) - 0.5) * grain : 0;
        data[p] = data[p]! * by + more;
        data[p + 1] = data[p + 1]! * by + more;
        data[p + 2] = data[p + 2]! * by + more;
      }
      let alpha = (data[p + 3]! / 255) * opacity;
      if (down) {
        const across = Math.max(radius - x - 0.5, x + 0.5 - (width - radius), 0);
        if (across) alpha *= clamp1(radius - Math.hypot(across, down) + 0.5);
      }
      if (behind) {
        for (let c = 0; c < 3; c++) data[p + c] = data[p + c]! * alpha + behind[c]! * (1 - alpha);
        alpha = 1;
      }
      data[p + 3] = alpha * 255;
    }
  }
}

/** Changes the pixels, which are already cropped and turned. */
export function develop(pixels: Pixels, edit: Edit): Pixels {
  const long = Math.max(pixels.width, pixels.height);
  if (edit.pixels) squares(pixels, Math.max(2, Math.round(long * (0.004 + 0.06 * (edit.pixels / 100) ** 1.5))));
  if (edit.blur) blur(pixels, Math.max(1, Math.round(long * 0.02 * (edit.blur / 100) ** 1.4)));
  if (edit.sharpness) sharpen(pixels, Math.max(1, Math.round(long / 1600)), (edit.sharpness / 100) * 1.4);
  const tone = ["light", "contrast", "highlights", "shadows", "whites", "blacks", "warmth", "tint", "saturation", "vibrance", "hue"] as const;
  if (tone.some((k) => edit[k]) || edit.look !== "none" || edit.paint !== "none") colours(pixels, edit);
  if (edit.vignette || edit.grain || edit.opacity < 100 || edit.round || edit.behind) finish(pixels, edit);
  return pixels;
}
