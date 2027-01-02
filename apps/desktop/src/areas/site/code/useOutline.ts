import { computed, ref, watch } from "vue";

import type { OutlineLine } from "./engineApi";
import { isRead } from "./languages";
import type { OpenFile } from "./useCode";
import type { At, Engine } from "./useEngine";

/** What the file in front defines, read again while it is written. */
export function useOutline(engine: Engine, file: () => OpenFile | undefined, at: () => At | null) {
  const lines = ref<OutlineLine[]>([]);
  /** The file `lines` are of. */
  const of = ref("");
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function read(path: string): Promise<void> {
    const mine = (turn += 1);
    const found = await engine.outline(path).catch(() => []);
    if (mine !== turn) return;
    lines.value = found;
    of.value = path;
  }
  watch(
    () => [file()?.path, file()?.state, file()?.text] as const,
    ([path, state], before) => {
      clearTimeout(timer);
      if (!path || state !== "text" || !isRead(path)) {
        turn += 1;
        lines.value = [];
        of.value = "";
        return;
      }
      if (path !== before?.[0]) void read(path);
      else timer = setTimeout(() => void read(path), 500);
    },
    { immediate: true },
  );

  /** What the cursor is in, from the outside: a class, then its method. */
  const inside = computed(() => {
    const now = at();
    if (!now || now.path !== of.value) return [];
    return lines.value.filter((l) => l.line <= now.line && now.line <= l.end).sort((a, b) => a.depth - b.depth || a.line - b.line).filter((l, i, all) => !all.slice(i + 1).some((m) => m.depth === l.depth));
  });
  return { lines, of, inside, again: () => void (of.value && read(of.value)) };
}
export type Outline = ReturnType<typeof useOutline>;
