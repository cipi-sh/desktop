import { useFile, type Text } from "@/areas/site/useFile";

import { FOLDER } from "./api";
import { useBriefs } from "./store";

/** A file of a brief that saves itself, and follows what others write in it. */
export function useText(site: string, path: string, more: { create?: string; wait?: number } = {}): Text {
  const { piece, look } = useBriefs();
  return useFile(site, `${FOLDER}/${path}`, { ...more, theirs: () => piece(site, path)?.text, written: () => void look([site]).catch(() => {}) });
}
