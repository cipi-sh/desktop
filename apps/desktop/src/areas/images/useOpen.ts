import { useRouter } from "vue-router";

import { useToast } from "@/composables/useToast";

import { lookAt, type Place } from "./backend";
import { batch, useImages } from "./store";

/** Brings pictures in: one is opened, many are made together. */
export function useOpen() {
  const router = useRouter();
  const toast = useToast();
  const { open, add } = useImages();

  async function one(place: Place): Promise<void> {
    try {
      const picture = await open(place);
      await router.push(`/images/edit/${picture.id}`);
    } catch (e) {
      toast.error("Couldn't open the picture", (e as Error).message);
    }
  }
  async function pasted(bytes: Uint8Array, name: string): Promise<void> {
    try {
      const picture = await add(bytes, name, null);
      await router.push(`/images/edit/${picture.id}`);
    } catch (e) {
      toast.error("Couldn't open the picture", (e as Error).message);
    }
  }
  async function paths(given: string[], together = false): Promise<void> {
    try {
      const { pictures } = await lookAt(given);
      if (!pictures.length) return void toast.info("There are no pictures there", "PNG, JPEG, WebP, AVIF, GIF, SVG and more can be opened.");
      if (pictures.length === 1 && !together) return await one({ site: null, path: pictures[0]!.path });
      const known = new Set(batch.value.filter((b) => !b.place.site).map((b) => b.place.path));
      batch.value = [...batch.value, ...pictures.filter((p) => !known.has(p.path)).map((p) => ({ place: { site: null, path: p.path }, weight: p.size, size: p.width && p.height ? { width: p.width, height: p.height } : null }))];
      await router.push("/images/many");
    } catch (e) {
      toast.error("Couldn't open the pictures", (e as Error).message);
    }
  }
  async function choose(together = false): Promise<void> {
    const { open: ask } = await import("@tauri-apps/plugin-dialog");
    const chosen = await ask({ multiple: true, filters: [{ name: "Pictures", extensions: ["png", "jpg", "jpeg", "webp", "avif", "gif", "svg", "ico", "bmp", "heic", "tiff"] }] });
    if (Array.isArray(chosen) && chosen.length) await paths(chosen, together);
  }
  return { one, paths, pasted, choose };
}
