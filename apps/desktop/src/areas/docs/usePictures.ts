import { onBeforeUnmount } from "vue";

import { asPicture } from "@/areas/brief/draw/paint";
import { isPicture } from "@/areas/brief/lib/files";
import { readBytes } from "@/areas/site/api";
import { mimeOf } from "@/areas/site/code/paths";

import { FOLDER } from "./api";
import { readBlock } from "./lib/diagram";
import { resolve } from "./lib/links";

export interface Pictures {
  /** The address of a picture a page shows. One of the web is not fetched. */
  of: (page: string, href: string) => Promise<string | null>;
  /** A block of Mermaid, drawn. Nothing when it is another kind of diagram. */
  drawn: (code: string) => Promise<string | null>;
}
/** What the pages of a project show, kept until who shows it goes away. */
export function usePictures(site: () => string): Pictures {
  const made = new Map<string, Promise<string | null>>();
  const keep = (key: string, make: () => Promise<Blob | null>): Promise<string | null> => {
    let found = made.get(key);
    if (!found) {
      found = make().then((blob) => blob && URL.createObjectURL(blob)).catch(() => null);
      made.set(key, found);
    }
    return found;
  };
  onBeforeUnmount(() => {
    for (const url of made.values()) void url.then((u) => u && URL.revokeObjectURL(u));
  });
  return {
    of: async (page, href) => {
      const to = resolve(page, href);
      if (!to || "web" in to) return null;
      const path = "page" in to ? `${FOLDER}/${to.page}` : to.code;
      if (!isPicture(path)) return null;
      return keep(`${site()}:${path}`, async () => new Blob([(await readBytes(site(), path)) as BlobPart], { type: mimeOf(path) }));
    },
    drawn: (code) => keep(`draw:${code}`, async () => {
      const drawing = readBlock(code);
      const bytes = drawing && (await asPicture(drawing));
      return bytes ? new Blob([bytes as BlobPart], { type: "image/png" }) : null;
    }),
  };
}
