import { computed, type ComputedRef } from "vue";

import { useServerData } from "./useServer";

/** The apps of the server, for a field that asks for one. */
export function useAppNames(): ComputedRef<string[]> {
  const apps = useServerData("apps/names", async (api) => ((await api.get<{ app: string }[]>("/apps")) ?? []).map((a) => a.app));
  return computed(() => apps.data.value ?? []);
}
