import type { Colour } from "./model";

export interface Ink {
  fill: string;
  line: string;
  text: string;
}
/** On paper, and in the pictures: always the light ones. */
export const PAPER: Record<Colour, Ink> = {
  plain: { fill: "#ffffff", line: "#3c4a42", text: "#14201a" },
  lime: { fill: "#eaf6d3", line: "#5f8410", text: "#14201a" },
  blue: { fill: "#e2eefa", line: "#2c6aa3", text: "#14201a" },
  amber: { fill: "#fdf1cf", line: "#a8720f", text: "#14201a" },
  red: { fill: "#fce6e3", line: "#b93a2e", text: "#14201a" },
  violet: { fill: "#eee8fa", line: "#6b4fb0", text: "#14201a" },
};
export const NIGHT: Record<Colour, Ink> = {
  plain: { fill: "#1b2620", line: "#8d9b92", text: "#e6ede7" },
  lime: { fill: "#2a3811", line: "#a3d421", text: "#e6ede7" },
  blue: { fill: "#172c40", line: "#6cb0ec", text: "#e6ede7" },
  amber: { fill: "#3a2d0f", line: "#e0ac45", text: "#e6ede7" },
  red: { fill: "#401e1a", line: "#f08a7e", text: "#e6ede7" },
  violet: { fill: "#2b2342", line: "#b49af0", text: "#e6ede7" },
};
export const NAMES: Record<Colour, string> = { plain: "No colour", lime: "Green", blue: "Blue", amber: "Yellow", red: "Red", violet: "Violet" };
/** What is around the shapes, in the pictures. */
export const GROUND = "#f7f8f5";
