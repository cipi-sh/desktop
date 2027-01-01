import { develop } from "./lib/develop";
import type { Edit, Pixels } from "./lib/edit";

/** Develops a whole picture away from the page, which stays quick. */
self.onmessage = ({ data }: MessageEvent<{ id: number; pixels: Pixels; edit: Edit }>) => {
  const pixels = develop(data.pixels, data.edit);
  (self as unknown as Worker).postMessage({ id: data.id, pixels }, [pixels.data.buffer]);
};
