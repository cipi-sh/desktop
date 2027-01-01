/** The typed client of the image commands (`src-tauri/src/areas/images.rs`). */
import { putBytes, readBytes, sendBytes, trashFile } from "@/areas/site/api";
import { call } from "@/ipc/client";

import type { Pixels, Size } from "./lib/edit";
import type { Format } from "./lib/files";

export interface Found {
  path: string;
  size: number;
  width: number | null;
  height: number | null;
  /** Seconds since 1970. */
  at: number;
}
export interface Looked {
  pictures: Found[];
  more: boolean;
}
export interface EncodeAsk {
  format: Format;
  quality: number;
  size: [width: number, height: number] | null;
  behind: [number, number, number];
}
/** A picture on this computer, by itself or in a site. */
export interface Place {
  site: string | null;
  path: string;
}

export const lookIn = (site: string): Promise<Looked> => call("images_in_site", { site });
export const lookAt = (paths: string[]): Promise<Looked> => call("images_look", { paths });
export const finder = (): Promise<{ ready: boolean; size: number }> => call("images_finder");

export const read = async ({ site, path }: Place): Promise<Uint8Array> => (site ? readBytes(site, path) : new Uint8Array(await call<ArrayBuffer>("images_read", { path })));
export const write = async ({ site, path }: Place, bytes: Uint8Array, replace: boolean): Promise<void> => void (site ? await putBytes(site, path, bytes, replace) : await sendBytes("images_write", { path, replace }, bytes));
export const trash = ({ site, path }: Place): Promise<void> => (site ? trashFile(site, path) : call("images_trash", { path }));

const raw = ({ data }: Pixels): Uint8Array => new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
const sides = ({ width, height }: Size): Size => ({ width, height });
export const encode = async (pixels: Pixels, ask: EncodeAsk): Promise<Uint8Array> => new Uint8Array(await sendBytes<ArrayBuffer>("images_encode", { ...sides(pixels), ...ask }, raw(pixels)));
/** How much each pixel belongs to the subject. */
export const cut = async (pixels: Pixels): Promise<Uint8ClampedArray> => new Uint8ClampedArray(await sendBytes<ArrayBuffer>("images_cut", { ...sides(pixels) }, raw(pixels)));
