/** Paths in the folder of a site: always with `/`, never with one in front. */
export const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
export const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")));
export const join = (folder: string, name: string): string => (folder ? `${folder}/${name}` : name);
export const isIn = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}/`);
/** The path after `from` was given the name `to`. */
export const moved = (path: string, from: string, to: string): string => (isIn(path, from) ? to + path.slice(from.length) : path);

/** The folders above a path, outermost first. */
export function foldersTo(path: string): string[] {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}

const IMAGES = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;
export const isImage = (path: string): boolean => IMAGES.test(path);
/** An image the editor of images can change: not a drawing, which is text. */
export const isPicture = (path: string): boolean => isImage(path) && !/\.(svg|ico|gif)$/i.test(path);

export function mimeOf(path: string): string {
  const kind = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  if (kind === "svg") return "image/svg+xml";
  if (kind === "ico") return "image/x-icon";
  return `image/${kind === "jpg" ? "jpeg" : kind}`;
}

/** Tells two open files of the same name apart: `User.php` and `User.php, Policies`. */
export function tabNames(paths: readonly string[]): Map<string, { name: string; hint: string }> {
  const count = new Map<string, number>();
  for (const path of paths) count.set(baseName(path), (count.get(baseName(path)) ?? 0) + 1);
  return new Map(
    paths.map((path) => {
      const name = baseName(path);
      const hint = (count.get(name) ?? 0) > 1 ? baseName(folderOf(path)) || "/" : "";
      return [path, { name, hint }];
    }),
  );
}
