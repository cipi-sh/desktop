import { reactive } from "vue";

import type { Rgb } from "./lib/colour";
import type { Mask } from "./lib/edit";
import type { Point } from "./lib/geometry";

export type Tab = "colour" | "effects" | "crop" | "cut" | "save";
/** What the hand does over the picture. */
export type Hand = "move" | "erase" | "restore" | "pick";

/** The colour that is being taken away, and how the mask was before. */
export interface Picked {
  colour: Rgb;
  /** Of the picture, from 0 to 1. */
  at: Point;
  before: Mask | null;
}
/** What stays chosen from a picture to the next. */
export const tools = reactive({
  tab: "colour" as Tab,
  hand: "move" as Hand,
  /** Of the brush, in parts of a thousand of the longest side. */
  size: 60,
  softness: 40,
  tolerance: 12,
  /** Only what touches the place that was clicked. */
  touching: true,
  /** The proportions of the crop, by name. */
  shape: "free",
});
