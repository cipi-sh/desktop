/** The database a site uses, in Databases. */
import type { Engine } from "@/areas/vault/api";
import { openLocalDatabase } from "@/areas/vault/db/open";
import { useToast } from "@/composables/useToast";
import { listServices } from "@/ipc/client";
import type { ServiceStatus, SiteEntry } from "@/ipc/types";

import { currentDatabase, serviceOf, wpFolder, type Current, type Facts } from "./setup/plan";
import { textOf } from "./setup/useSetup";

/** Where the settings of a site lead: the name, and the service here behind it. */
export async function databaseOf(site: SiteEntry): Promise<{ current: Current | null; service: ServiceStatus | null }> {
  const at = wpFolder({ site } as Facts);
  const paths = [...new Set([".env", ".env.local", "config/application.php", "wp-config.php", `${at}wp-config.php`])];
  const [services, ...texts] = await Promise.all([listServices(), ...paths.map((path) => textOf(site.name, path))]);
  const files = Object.fromEntries(paths.map((path, i) => [path, texts[i]]).filter((f): f is [string, string] => typeof f[1] === "string"));
  const facts = { site, files, services, folders: {} } as unknown as Facts;
  const current = currentDatabase(facts);
  return { current, service: serviceOf(facts, current) };
}

export async function openDatabaseOf(site: SiteEntry): Promise<void> {
  const { router } = await import("@/router");
  const { current, service } = await databaseOf(site).catch(() => ({ current: null, service: null }));
  if (current && service) return openLocalDatabase({ engine: (service.type_id ?? service.service) as Engine, port: service.port, database: current.name });
  const why = !current ? `The settings of ${site.name} do not name a database.` : current.type === "sqlite" ? "It uses an SQLite file: add it as a new connection." : `It uses ${current.name} on ${current.host}, which is not one of Cipi's.`;
  useToast().info("Its database is not one of these", why);
  await router.push("/databases");
}
