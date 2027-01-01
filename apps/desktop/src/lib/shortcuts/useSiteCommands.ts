/**
 * Dynamic command-palette entries for the user's sites: per site "Open
 * {domain}", "Edit {domain}", "Show {domain}" and "Secure/Unsecure {domain}". The palette lists
 * them once something is typed.
 *
 * The list is fetched lazily when the palette opens (sites aren't in the daemon
 * report, only counts), and falls back to empty when the daemon is unreachable.
 *
 * The command list keys off the `tld` string rather than the whole report
 * object: the daemon poll replaces the report by identity every few seconds, so
 * depending on it directly would churn the list and reset the palette selection
 * while it is open.
 */
import { Code2, ExternalLink, Globe, Lock, LockOpen } from "lucide-vue-next";
import { computed, watch, type Component, type Ref } from "vue";
import { useRouter } from "vue-router";

import { useDaemon } from "@/composables/useDaemon";
import { useResource } from "@/composables/useResource";
import { useTld } from "@/composables/useTld";
import { useToast } from "@/composables/useToast";
import { t } from "@/i18n";
import { IpcError, openInBrowser, setSecure, sitesAndParked } from "@/ipc/client";
import { siteUrl } from "@/lib/siteUrl";
import type { Site, SiteEntry } from "@/ipc/types";
import type { Command } from "./registry";
import { sitesSelectIntent } from "./sitesIntent";

export interface SiteCommandHandlers {
  onOpen: (site: Site) => void;
  onEdit: (site: Site) => void;
  onShow: (site: Site) => void;
  onToggleSecure: (site: Site) => void;
}

/** Pure: build the per-site palette commands, by name. Titles use the site's
 *  primary domain (its customised address), falling back to the default
 *  `{name}.{tld}` apex. */
export function buildSiteCommands(
  sites: SiteEntry[],
  tld: string,
  handlers: SiteCommandHandlers,
): Command[] {
  const ordered = [...sites].sort((a, b) => a.name.localeCompare(b.name));
  return ordered.flatMap((s): Command[] => {
    const domain = s.primary_domain ?? `${s.name}.${tld}`;
    const entry = (id: string, titleKey: string, icon: Component, run: () => void): Command => ({
      id: `site-${id}:${s.name}`,
      titleKey,
      titleArgs: { domain },
      detail: `PHP ${s.php}`,
      keywords: `${s.name} ${s.document_root}`,
      group: "Sites",
      icon,
      scopes: ["main"],
      inPalette: true,
      onSearch: true,
      run,
    });
    return [
      entry("open", "palette.siteOpen", ExternalLink, () => handlers.onOpen(s)),
      entry("edit", "palette.siteEdit", Code2, () => handlers.onEdit(s)),
      entry("show", "palette.siteShow", Globe, () => handlers.onShow(s)),
      s.secure
        ? entry("secure", "palette.siteUnsecure", LockOpen, () => handlers.onToggleSecure(s))
        : entry("secure", "palette.siteSecure", Lock, () => handlers.onToggleSecure(s)),
    ];
  });
}

/**
 * Live per-site palette commands. Backed by the shared `"sites"` resource (same
 * key + fetcher as the Sites view and Overview), so the palette renders from the
 * same data with no clear-then-load flash. `immediate:false` because the palette
 * is always mounted - it only revalidates when it opens. A toggle invalidates the
 * shared cache via `Promise.all([refresh(), reloadSites()])` so the Sites view and
 * Overview reflect the change too.
 */
export function useSiteCommands(paletteOpen: Ref<boolean>): Ref<Command[]> {
  const { report, refresh } = useDaemon();
  const toast = useToast();
  const router = useRouter();
  const { data, refresh: reloadSites } = useResource("sites", sitesAndParked, {
    immediate: false,
  });
  const sites = computed(() => data.value?.sites ?? []);

  watch(paletteOpen, (open) => {
    if (open) void reloadSites();
  });

  const handlers: SiteCommandHandlers = {
    onOpen: (s) => void openInBrowser(siteUrl(s, report.value)),
    onEdit: (s) => void router.push({ name: "site", params: { name: s.name, tab: "code" } }),
    onShow: (s) => {
      sitesSelectIntent.value = s.name;
      void router.push("/sites");
    },
    onToggleSecure: async (s) => {
      try {
        await setSecure(s.name, !s.secure);
        toast.success(t("palette.siteUpdated", { name: s.name }));
        await Promise.all([refresh(), reloadSites({ force: true })]);
      } catch (e) {
        toast.error(t("palette.siteUpdateFailed"), (e as IpcError).message);
      }
    },
  };

  const tld = useTld();
  return computed(() => buildSiteCommands(sites.value, tld.value, handlers));
}
