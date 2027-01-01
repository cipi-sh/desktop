import { ImagePlus, Shrink } from "lucide-vue-next";

import type { Command } from "@/lib/shortcuts/registry";

/** The two ways to start from anywhere. */
export function commands(): Command[] {
  const base = { group: "Images", scopes: ["main"] as Command["scopes"], inPalette: true };
  return [
    { ...base, id: "images.open", title: "Edit a picture", detail: "Crop, colours, background, format", keywords: "image photo background remove crop resize convert webp", icon: ImagePlus, run: (ctx) => ctx.push("/images") },
    { ...base, id: "images.many", title: "Make pictures lighter", detail: "Many at once", keywords: "image optimise optimize compress webp avif convert", icon: Shrink, run: (ctx) => ctx.push("/images/many") },
  ];
}
