/** The databases of this computer, from Local > Services: they need no
 *  connection of their own, their address and user are known. */
import { computed } from "vue";

import { useResource } from "@/composables/useResource";
import { listServices } from "@/ipc/client";
import type { ServiceStatus } from "@/ipc/types";

import type { Engine } from "../api";
import { ENGINES, localId } from "./engines";

export interface LocalDatabase {
  /** The connection id. */
  id: string;
  engine: Engine;
  port: number;
  label: string;
  version: string;
  running: boolean;
}

export function localDatabases(services: ServiceStatus[]): LocalDatabase[] {
  return services.flatMap((s): LocalDatabase[] => {
    const engine = (s.type_id ?? s.service) as Engine;
    if (!(engine in ENGINES) || engine === "sqlite" || !s.selected_version) return [];
    return [
      {
        id: localId(engine, s.port),
        engine,
        port: s.port,
        label: ENGINES[engine].label,
        version: s.selected_version,
        running: s.state === "running",
      },
    ];
  });
}

export function useLocalDatabases() {
  const { data, loading, refresh } = useResource("services", listServices);
  return { services: computed(() => localDatabases(data.value ?? [])), loading, refresh };
}
