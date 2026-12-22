import { computed } from "vue";

import { str } from "../../lib/format";
import { useServerData } from "../../useServer";
import type { Engine } from "./app";
import { newestFirst, phpChoices } from "./rules";

/** What the server can run an app with: its PHP and Node versions, its
 *  database servers. Read when a form needs them. */
export function useRuntimes() {
  const phpData = useServerData<Record<string, unknown>>("php", (api) => api.get("/php"), { immediate: false });
  const nodeData = useServerData<unknown>("node", (api) => api.get("/node"), { immediate: false });
  const engineData = useServerData<{ engines?: Engine[] }>("dbs/engines", (api) => api.get("/dbs/engines"), { immediate: false });

  const php = computed(() => ({ ...phpChoices(phpData.data.value ?? null), standard: str(phpData.data.value?.default) }));
  const node = computed(() => {
    const data = nodeData.data.value;
    const rows = (Array.isArray(data) ? data : ((data as { runtimes?: unknown[] } | null)?.runtimes ?? [])) as Record<string, unknown>[];
    const majors = rows.map((row) => str(row.major)).filter((major) => /^\d+$/.test(major));
    return { majors: majors.sort(newestFirst), standard: str(rows.find((row) => row.default)?.major) };
  });
  const engines = computed(() => (engineData.data.value?.engines ?? []).filter((e) => ["installed", "running"].includes(e.status ?? "installed")));

  const load = (): Promise<void[]> => Promise.all([phpData.refresh(), nodeData.refresh(), engineData.refresh()]);
  return { php, node, engines, load };
}
