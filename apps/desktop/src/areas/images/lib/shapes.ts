/** The proportions people ask for, and what for. */
export interface Shape {
  id: string;
  name: string;
  /** Width over height; 0 is that of the picture. */
  ratio: number | null;
  text?: string;
}
export const SHAPES: Shape[] = [
  { id: "free", name: "Free", ratio: null },
  { id: "same", name: "As it is", ratio: 0 },
  { id: "1:1", name: "1 : 1", ratio: 1, text: "Square" },
  { id: "4:3", name: "4 : 3", ratio: 4 / 3 },
  { id: "3:2", name: "3 : 2", ratio: 3 / 2 },
  { id: "16:9", name: "16 : 9", ratio: 16 / 9, text: "Video, hero" },
  { id: "3:4", name: "3 : 4", ratio: 3 / 4 },
  { id: "9:16", name: "9 : 16", ratio: 9 / 16, text: "Story" },
  { id: "share", name: "1.91 : 1", ratio: 1200 / 630, text: "Link preview" },
];
