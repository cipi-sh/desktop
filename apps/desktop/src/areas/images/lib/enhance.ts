/** Looks at a picture and sets the sliders as one would by hand. */
import { EYE } from "./colour";
import type { Edit, Pixels } from "./edit";

const limit = (v: number, most: number): number => Math.round(Math.min(most, Math.max(-most, v)));

export function enhance({ data }: Pixels): Partial<Edit> {
  const many = new Uint32Array(256);
  const sums = [0, 0, 0];
  let seen = 0;
  for (let p = 0; p < data.length; p += 4) {
    if (data[p + 3]! < 128) continue;
    const [r, g, b] = [data[p]!, data[p + 1]!, data[p + 2]!];
    many[Math.round(r * EYE[0] + g * EYE[1] + b * EYE[2])]!++;
    sums[0]! += r;
    sums[1]! += g;
    sums[2]! += b;
    seen++;
  }
  if (!seen) return {};
  /** The value below which there is this part of the picture. */
  const upTo = (share: number): number => {
    let left = share * seen;
    for (let i = 0; i < 256; i++) if ((left -= many[i]!) <= 0) return i / 255;
    return 1;
  };
  const [low, middle, high] = [upTo(0.005), upTo(0.5), upTo(0.995)];
  // A drawing in few flat colours has nothing to be improved.
  if (many.filter((n) => n > 0).length < 24) return {};
  // Not all the way: a picture of fog has no black.
  const blacks = Math.max(-40, limit(-low * 500 * 0.85, 60));
  const whites = limit((1 - high) * 500 * 0.85, 60);
  const [floor, ceiling] = [-blacks * 0.002, 1 - whites * 0.002];
  const now = Math.min(0.98, Math.max(0.02, (middle - floor) / (ceiling - floor)));
  const wanted = 85 * Math.log2(Math.log(now) / Math.log(0.46));
  // A bright picture is often meant to be: a dark one seldom is.
  const light = Math.max(-20, limit(wanted * (wanted < 0 ? 0.25 : 0.5), 40));
  const [r, , b] = sums.map((s) => s / seen) as [number, number, number];
  // Half of what would make it grey on average: a sunset is meant to be warm.
  const warmth = limit(((b - r) / Math.max(1, b + r)) * 120, 18);
  return {
    light,
    blacks,
    whites,
    contrast: high - low > 0.85 ? 8 : 14,
    shadows: middle < 0.35 ? 18 : 6,
    highlights: high > 0.97 ? -12 : 0,
    warmth,
    vibrance: 22,
    sharpness: 14,
  };
}
