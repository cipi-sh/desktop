/** The database of a site, from the other parts of the app: its tab. */
import type { SiteEntry } from "@/ipc/types";

export async function openDatabaseOf(site: SiteEntry): Promise<void> {
  // The router imports the page of a site, this one with it.
  const { router } = await import("@/router");
  await router.push({ name: "site", params: { name: site.name, tab: "database" } });
}
