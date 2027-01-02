/** The queues of the sites. Reading one asks its database, so they are read
 *  one after the other, and kept for who comes back. */
import { ref } from "vue";

import type { SiteEntry } from "@/ipc/types";

import type { App } from "./api";
import { HAS_QUEUE, queueOf, type Queue } from "./lib/queue";

const queues = ref<Record<string, Queue>>({});
const reading = ref(false);
let again: { sites: readonly SiteEntry[]; apps: Record<string, App> } | null = null;
const AT_ONCE = 3;

async function read(sites: readonly SiteEntry[], apps: Record<string, App>): Promise<void> {
  if (reading.value) {
    again = { sites, apps };
    return;
  }
  reading.value = true;
  const left = sites.filter((s) => HAS_QUEUE.includes(apps[s.name] ?? "other"));
  const work = async (): Promise<void> => {
    for (let site = left.shift(); site; site = left.shift()) {
      const app = apps[site.name]!;
      const found = await queueOf(site, app).catch((e: unknown): Queue => ({ site: site!.name, app, store: "", lines: [], failed: [], failures: 0, batches: [], note: "", problem: e instanceof Error ? e.message : String(e) }));
      queues.value = { ...queues.value, [site.name]: found };
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  reading.value = false;
  const next = again;
  again = null;
  if (next) await read(next.sites, next.apps);
}

export const useQueues = (): { queues: typeof queues; reading: typeof reading; read: typeof read } => ({ queues, reading, read });
