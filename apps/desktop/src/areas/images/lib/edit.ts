/** What the user does to a picture. The picture itself is never touched: it is
 *  developed from this each time, so everything can be changed or undone. */

export interface Size {
  width: number;
  height: number;
}
export interface Pixels extends Size {
  data: Uint8ClampedArray;
}
/** How much is kept of each pixel. It is never changed: a stroke makes another. */
export interface Mask extends Size {
  readonly data: Uint8ClampedArray;
}
/** From 0 to 1 of the frame. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Edit {
  // ── how it is placed ──
  /** Quarters, clockwise. */
  turn: 0 | 1 | 2 | 3;
  flipX: boolean;
  flipY: boolean;
  /** Degrees, from -45 to 45. */
  tilt: number;
  /** When tilted, keeps the whole picture with empty corners around. */
  corners: boolean;
  crop: Box | null;
  // ── light and colour, from -100 to 100 ──
  light: number;
  contrast: number;
  highlights: number;
  shadows: number;
  whites: number;
  blacks: number;
  warmth: number;
  tint: number;
  saturation: number;
  vibrance: number;
  /** Degrees, from -180 to 180. */
  hue: number;
  // ── from 0 to 100 ──
  sharpness: number;
  blur: number;
  pixels: number;
  vignette: number;
  grain: number;
  look: string;
  lookAmount: number;
  /** The two colours of the look that has two. */
  duo: [dark: string, light: string];
  paint: "none" | "tint" | "solid";
  paintColour: string;
  paintAmount: number;
  // ── what is seen through ──
  mask: Mask | null;
  opacity: number;
  /** 100 is a circle, when it is a square. */
  round: number;
  behind: string | null;
}

export const AS_IT_IS: Edit = {
  turn: 0,
  flipX: false,
  flipY: false,
  tilt: 0,
  corners: false,
  crop: null,
  light: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  warmth: 0,
  tint: 0,
  saturation: 0,
  vibrance: 0,
  hue: 0,
  sharpness: 0,
  blur: 0,
  pixels: 0,
  vignette: 0,
  grain: 0,
  look: "none",
  lookAmount: 100,
  duo: ["#14201a", "#84cc16"],
  paint: "none",
  paintColour: "#84cc16",
  paintAmount: 100,
  mask: null,
  opacity: 100,
  round: 0,
  behind: null,
};

/** The numbers there is a slider for. */
export type Amount = { [K in keyof Edit]: Edit[K] extends number ? K : never }[keyof Edit];
export const COLOUR: Amount[] = ["light", "contrast", "highlights", "shadows", "whites", "blacks", "warmth", "tint", "saturation", "vibrance", "hue", "sharpness", "blur"];
export const EFFECTS: (keyof Edit)[] = ["look", "lookAmount", "duo", "paint", "paintColour", "paintAmount", "vignette", "grain", "pixels"];
export const PLACE: (keyof Edit)[] = ["turn", "flipX", "flipY", "tilt", "corners", "crop"];
export const CUT: (keyof Edit)[] = ["mask", "opacity", "round", "behind"];

/** As it was before, in these. */
export const reset = (keys: readonly (keyof Edit)[]): Partial<Edit> => Object.fromEntries(keys.map((k) => [k, AS_IT_IS[k]]));
export const isTouched = (edit: Edit, keys: readonly (keyof Edit)[] = Object.keys(AS_IT_IS) as (keyof Edit)[]): boolean => keys.some((k) => JSON.stringify(k === "mask" ? !!edit.mask : edit[k]) !== JSON.stringify(k === "mask" ? false : AS_IT_IS[k]));
/** Whether something can be seen through it: a JPEG would fill it. */
export const isSeeThrough = (edit: Edit): boolean => !edit.behind && (!!edit.mask || edit.opacity < 100 || edit.round > 0 || (edit.corners && edit.tilt !== 0));
