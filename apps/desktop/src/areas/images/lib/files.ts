/** Names, kinds and addresses of picture files. */
import type { Size } from "./edit";

export type Format = "png" | "jpeg" | "webp" | "avif" | "ico";
export interface FormatInfo {
  id: Format;
  name: string;
  extension: string;
  /** What is good of it, in few words. */
  text: string;
  /** What looks the same as the original, without being larger than it has to. */
  quality: number;
  seeThrough: boolean;
}
export const FORMATS: FormatInfo[] = [
  { id: "webp", name: "WebP", extension: "webp", text: "Small, and every browser reads it", quality: 82, seeThrough: true },
  { id: "avif", name: "AVIF", extension: "avif", text: "The smallest. Takes a few seconds", quality: 65, seeThrough: true },
  { id: "jpeg", name: "JPEG", extension: "jpg", text: "For emails and old programs", quality: 82, seeThrough: false },
  { id: "png", name: "PNG", extension: "png", text: "Sharp: for screens and drawings", quality: 90, seeThrough: true },
  { id: "ico", name: "ICO", extension: "ico", text: "The icon of a site, at 16, 32 and 48", quality: 100, seeThrough: true },
];
export const formatInfo = (id: Format): FormatInfo => FORMATS.find((f) => f.id === id)!;

export const baseOf = (path: string): string => path.split(/[\\/]/).pop() ?? path;
export const extensionOf = (path: string): string => /\.([^.\\/]+)$/.exec(path)?.[1]?.toLowerCase() ?? "";
/** What a file is now, if it is something that can be written. */
export const formatOf = (path: string): Format | null => ({ png: "png", jpg: "jpeg", jpeg: "jpeg", webp: "webp", avif: "avif", ico: "ico" } as Record<string, Format>)[extensionOf(path)] ?? null;
/** The same name with something before the extension, and another one. */
export function renamed(path: string, format: Format | null, suffix = ""): string {
  const extension = format && format !== formatOf(path) ? formatInfo(format).extension : extensionOf(path);
  const stem = path.replace(/\.[^.\\/]+$/, "");
  return `${stem}${suffix}${extension ? `.${extension}` : ""}`;
}

/** Only its first picture would be left of it. */
export function isMoving(bytes: Uint8Array): boolean {
  const word = (at: number, text: string): boolean => [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0));
  if (word(0, "GIF8")) {
    let pictures = 0;
    for (let i = 13; i < bytes.length - 3; i++) if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 4 && ++pictures > 1) return true;
    return false;
  }
  if (word(0, "RIFF") && word(8, "WEBP")) return word(12, "VP8X") && (bytes[20]! & 2) !== 0;
  if (word(1, "PNG")) for (let i = 33; i < Math.min(bytes.length, 2000); i++) if (word(i, "acTL")) return true;
  return false;
}
export const typeOf = (path: string): string => {
  const e = extensionOf(path);
  return `image/${({ jpg: "jpeg", svg: "svg+xml", ico: "x-icon", tif: "tiff" } as Record<string, string>)[e] ?? (e || "png")}`;
};

/** WordPress keeps the name of its uploads in the database, and makes smaller
 *  copies of each one. */
export const isUpload = (path: string): boolean => path.includes("wp-content/uploads/");
export function isCopyOfWordPress(path: string, all: ReadonlySet<string>): boolean {
  const found = /^(.*)-\d+x\d+(\.\w+)$/.exec(path);
  return !!found && isUpload(path) && (all.has(found[1]! + found[2]!) || all.has(`${found[1]}-scaled${found[2]}`));
}

/** Where a page finds a file of the site. */
export function addressOf(path: string, framework: string | null, root: string): { text: string; blade: boolean } {
  if (path.startsWith("storage/app/public/")) return { text: `/storage/${path.slice(19)}`, blade: false };
  if (framework === "laravel" && path.startsWith("resources/")) return { text: `{{ Vite::asset('${path}') }}`, blade: true };
  return { text: `/${root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path}`, blade: false };
}
export interface Copy {
  src: string;
  width: number;
}
const quoted = (text: string): string => text.replace(/&(?!\w+;)/g, "&amp;").replace(/"/g, "&quot;");
/** The tag of a picture, with its smaller copies when it has some. */
export function tagOf(src: string, size: Size, copies: readonly Copy[] = [], alt = ""): string {
  const set = copies.length ? ` srcset="${[...copies, { src, width: size.width }].map((c) => `${quoted(c.src)} ${c.width}w`).join(", ")}" sizes="(min-width: ${size.width}px) ${size.width}px, 100vw"` : "";
  return `<img src="${quoted(src)}"${set} width="${size.width}" height="${size.height}" alt="${quoted(alt)}" loading="lazy">`;
}
/** The widths worth a copy, for a phone and a tablet. */
export const copiesFor = (width: number): number[] => [640, 1280].filter((w) => w < width * 0.8);

/** "42% smaller", "twice as large". */
export function compared(before: number, after: number): string {
  if (!before) return "";
  const by = after / before;
  if (by < 0.995) return `${Math.max(1, Math.round((1 - by) * 100))}% smaller`;
  if (by < 1.01) return "As large as before";
  return by < 1.95 ? `${Math.round((by - 1) * 100)}% larger` : `${by.toFixed(1).replace(".0", "")} times larger`;
}
/** What is looked for in the code to find who uses a picture. */
export const lookFor = (path: string): string => path.split("/").slice(-2).join("/");
