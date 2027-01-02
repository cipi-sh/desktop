import { computed, onUnmounted, ref, type ComputedRef, type InjectionKey } from "vue";
import { useRoute } from "vue-router";

/** Below this a page that needs its room gets it, unless told otherwise. */
const ROOMY_QUERY = "(min-width: 1240px)";
const KEY = "cipi.sidebar";

export interface Sidebar {
  shown: ComputedRef<boolean>;
  /** Whether the area has one. Set by the shell. */
  available?: ComputedRef<boolean>;
  toggle: () => void;
}
export const SIDEBAR_KEY: InjectionKey<Sidebar> = Symbol("sidebar");

type Choices = Record<string, boolean>;
function read(): Choices {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    return kept && typeof kept === "object" ? (kept as Choices) : {};
  } catch {
    return {};
  }
}

/**
 * Whether the sidebar of an area is shown. It can be folded away on any page,
 * and is remembered apart for the pages that are short of room (a terminal, a
 * table, an editor), which start without it in a narrow window, or in any when
 * they are full by themselves.
 */
export function useSidebar(): Sidebar {
  const route = useRoute();
  const choices = ref(read());
  const media = globalThis.matchMedia?.(ROOMY_QUERY) ?? null;
  const wide = ref(media?.matches ?? true);
  const follow = (event: MediaQueryListEvent): void => void (wide.value = event.matches);
  media?.addEventListener?.("change", follow);
  onUnmounted(() => media?.removeEventListener?.("change", follow));

  const place = computed(() => {
    const area = route.meta.area ?? "local";
    if (route.meta.roomy === "full") return `${area}:full`;
    return `${area}${route.meta.roomy ? `:roomy${wide.value ? "" : ":narrow"}` : ""}`;
  });
  const shown = computed(() => choices.value[place.value] ?? (route.meta.roomy !== "full" && (!route.meta.roomy || wide.value)));
  function toggle(): void {
    choices.value = { ...choices.value, [place.value]: !shown.value };
    localStorage.setItem(KEY, JSON.stringify(choices.value));
  }
  return { shown, toggle };
}
