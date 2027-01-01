/** Colours as numbers, and as a table of them. */
export type Rgb = [number, number, number];
/** Three rows of red, green, blue and what is added, from 0 to 1. */
export type Mix = number[];

export const SAME: Mix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
/** How light each one looks. */
export const EYE: Rgb = [0.2126, 0.7152, 0.0722];

export function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return Number.isNaN(n) || hex.length !== 7 ? [0, 0, 0] : [n >> 16, (n >> 8) & 255, n & 255];
}
export const hex = (colour: Rgb): string => `#${colour.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
export const lightOf = ([r, g, b]: Rgb): number => r * EYE[0] + g * EYE[1] + b * EYE[2];

/** `second` after `first`. */
export function join(first: Mix, second: Mix): Mix {
  const out: Mix = [];
  for (let row = 0; row < 3; row++)
    for (let col = 0; col < 4; col++) {
      let sum = col === 3 ? second[row * 4 + 3]! : 0;
      for (let k = 0; k < 3; k++) sum += second[row * 4 + k]! * first[k * 4 + col]!;
      out.push(sum);
    }
  return out;
}
/** Some of it. */
export const part = (mix: Mix, amount: number): Mix => mix.map((v, i) => SAME[i]! + (v - SAME[i]!) * amount);

/** 0 is grey, 1 as it is. */
export const saturate = (by: number): Mix => [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => EYE[col]! * (1 - by) + (row === col ? by : 0)).concat(0));
export function spinHue(degrees: number): Mix {
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [r, g, b] = EYE;
  return [
    r + cos * (1 - r) - sin * r, g - cos * g - sin * g, b - cos * b + sin * (1 - b), 0,
    r - cos * r + sin * 0.143, g + cos * (1 - g) + sin * 0.14, b - cos * b - sin * 0.283, 0,
    r - cos * r - sin * (1 - r), g - cos * g + sin * g, b + cos * (1 - b) + sin * b, 0,
  ];
}
/** From one colour where it is dark to the other where it is light. */
export const between = (dark: Rgb, light: Rgb): Mix => [0, 1, 2].flatMap((i) => [...EYE.map((e) => (e * (light[i]! - dark[i]!)) / 255), dark[i]! / 255]);
/** Everything in this colour, as light as it was. */
export const tinted = (colour: Rgb): Mix => [0, 1, 2].flatMap((i) => [...EYE, (colour[i]! - lightOf(colour)) / 255]);
/** Everything in this colour, and flat: a logo in white, an icon in the colour of the brand. */
export const flat = (colour: Rgb): Mix => colour.flatMap((v) => [0, 0, 0, v / 255]);
