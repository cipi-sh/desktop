/** The looks there is one click for. */
import { between, EYE, join, rgb, SAME, saturate, type Mix } from "./colour";
import type { Edit } from "./edit";

export interface Look {
  id: string;
  name: string;
  mix?: Mix;
  /** What becomes of each value, from 0 to 1, after it is mixed. */
  curve?: (v: number) => number;
}
const grey = (r: number, g: number, b: number): Mix => [0, 1, 2].flatMap(() => [r, g, b, 0]);
const soft = (v: number): number => (v < 0.5 ? 2 * v * v : 1 - 2 * (1 - v) * (1 - v));
const strong = (by: number) => (v: number) => v + (soft(v) - v) * by;
/** More of each where the number is over 1. */
const gains = (r: number, g: number, b: number, more: [number, number, number] = [0, 0, 0]): Mix => [r, 0, 0, more[0], 0, g, 0, more[1], 0, 0, b, more[2]];

export const LOOKS: Look[] = [
  { id: "none", name: "None" },
  { id: "bw", name: "Black & white", mix: grey(...EYE) },
  { id: "noir", name: "Noir", mix: grey(0.35, 0.55, 0.1), curve: strong(0.9) },
  { id: "silver", name: "Silver", mix: grey(0.3, 0.5, 0.2), curve: (v) => 0.1 + v * 0.84 },
  { id: "sepia", name: "Sepia", mix: [0.393, 0.769, 0.189, 0, 0.349, 0.686, 0.168, 0, 0.272, 0.534, 0.131, 0] },
  { id: "vivid", name: "Vivid", mix: saturate(1.45), curve: strong(0.35) },
  { id: "golden", name: "Golden", mix: join(saturate(1.05), gains(1.1, 1, 0.82, [0.02, 0.01, 0])) },
  { id: "arctic", name: "Arctic", mix: join(saturate(0.85), gains(0.9, 1, 1.14, [0, 0.01, 0.02])) },
  { id: "faded", name: "Faded", mix: saturate(0.7), curve: (v) => 0.11 + v * 0.8 },
  { id: "film", name: "Film", mix: join(saturate(0.9), [1.03, 0.02, -0.03, 0.015, 0, 0.98, 0.02, 0.01, 0.02, 0.06, 0.88, 0.035]), curve: strong(0.25) },
  { id: "duo", name: "Two colours" },
  { id: "poster", name: "Poster", mix: saturate(1.25), curve: (v) => Math.round(v * 4) / 4 },
  { id: "negative", name: "Negative", mix: [-1, 0, 0, 1, 0, -1, 0, 1, 0, 0, -1, 1] },
];
export function lookOf(edit: Pick<Edit, "look" | "duo">): { mix: Mix; curve?: (v: number) => number } {
  if (edit.look === "duo") return { mix: between(rgb(edit.duo[0]), rgb(edit.duo[1])) };
  const look = LOOKS.find((l) => l.id === edit.look);
  return { mix: look?.mix ?? SAME, curve: look?.curve };
}
