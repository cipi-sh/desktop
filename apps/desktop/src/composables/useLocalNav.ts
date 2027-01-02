import { computed, onMounted, watch, type ComputedRef } from "vue";
import { useI18n } from "vue-i18n";

import type { NavItem } from "@/components/shell/types";
import { useDaemon } from "@/composables/useDaemon";
import { loadPlatform, usePlatform } from "@/composables/usePlatform";
import { useResource } from "@/composables/useResource";
import { insightsStatus, listPhp, showMailsWindow } from "@/ipc/client";
import { needsElevation } from "@/lib/elevation";
import { PAGE_ICONS } from "@/lib/pageIcons";

/** Some pages of Local, under a title. */
export interface LocalGroup {
  id: "sites" | "stack" | "activity" | "pinned";
  label?: string;
  items: NavItem[];
}

/**
 * The pages of Local, in groups: what you serve, what it runs on, what it does,
 * and Doctor. The column of Local shows them, and the menu on the page of a
 * site, which has no column.
 *
 * Badges: Sites shows the parked + linked count; PHP, Node and Tooling their
 * update counts; Mail its unread count (clicking it opens the viewer); Share the
 * shared-site count; LAN an "on" mark while LAN mode is on; Insights its
 * open-issue count; Doctor an amber square when an OS privilege is unelevated.
 */
export function useLocalNav(): ComputedRef<LocalGroup[]> {
  const { t } = useI18n();
  const { report } = useDaemon();
  const { isMac } = usePlatform();
  const siteCount = computed(() =>
    report.value ? report.value.sites.parked + report.value.sites.linked : 0,
  );
  const unread = computed(() => report.value?.mail?.unread ?? 0);
  const sharedSites = computed(() => report.value?.shared_sites ?? 0);
  const nodeUpdates = computed(() => report.value?.node_updates ?? 0);
  const toolUpdates = computed(() => report.value?.tool_updates ?? 0);
  // The daemon reports `lan_ip` only while LAN mode is saved on and a LAN address
  // was found at startup, so the badge means "reachable on the LAN". It can differ
  // from the LAN page's switch, which follows the running daemon, after a failed
  // restart or when no address was found.
  const lanOn = computed(() => report.value?.lan_ip != null);

  // Same shared "php" cache the PHP view uses, so the badge count matches what
  // that page shows. `updates` is populated on the list_php response.
  const { data: phpData } = useResource("php", listPhp);
  const phpUpdates = computed(() => phpData.value?.updates?.length ?? 0);

  // Insights' open-issue count has no field on the status report, so it is
  // re-read on every status tick from the daemon's running per-site sets.
  const { data: insights, refresh: refreshInsights } = useResource(
    "insights-status",
    insightsStatus,
    { immediate: false },
  );
  watch(
    report,
    (r) => {
      if (r) void refreshInsights();
    },
    { immediate: true },
  );
  const openIssues = computed(() => (report.value ? (insights.value?.open_issues ?? 0) : 0));

  const unelevated = computed(() =>
    report.value ? needsElevation(report.value, isMac.value) : false,
  );

  onMounted(() => {
    void loadPlatform();
  });

  const sites = computed<NavItem[]>(() => [
    { to: "/overview", label: t("nav.overview"), icon: PAGE_ICONS["/overview"] },
    { to: "/sites", label: t("nav.sites"), icon: PAGE_ICONS["/sites"], badge: siteCount.value },
    { to: "/proxies", label: t("nav.proxies"), icon: PAGE_ICONS["/proxies"] },
    { to: "/integrations", label: t("nav.share"), icon: PAGE_ICONS["/integrations"], badge: sharedSites.value },
    { to: "/lan", label: t("nav.lan"), icon: PAGE_ICONS["/lan"], state: lanOn.value ? "on" : undefined },
  ]);

  const stack = computed<NavItem[]>(() => [
    { to: "/php", label: t("nav.php"), icon: PAGE_ICONS["/php"], badge: phpUpdates.value },
    { to: "/node", label: t("nav.node"), icon: PAGE_ICONS["/node"], badge: nodeUpdates.value },
    { to: "/services", label: t("nav.services"), icon: PAGE_ICONS["/services"] },
    { to: "/tooling", label: t("nav.tooling"), icon: PAGE_ICONS["/tooling"], badge: toolUpdates.value },
    { to: "/suite", label: t("nav.suite"), icon: PAGE_ICONS["/suite"] },
  ]);

  const activity = computed<NavItem[]>(() => [
    {
      to: "/mail",
      label: t("nav.mail"),
      icon: PAGE_ICONS["/mail"],
      badge: unread.value,
      onBadgeClick: () => void showMailsWindow(),
      badgeTitle: t("sideNav.openMailViewer"),
    },
    { to: "/observe", label: t("nav.observability"), icon: PAGE_ICONS["/observe"], badge: openIssues.value },
  ]);

  const pinned = computed<NavItem[]>(() => [
    {
      to: "/doctor",
      label: t("nav.doctor"),
      icon: PAGE_ICONS["/doctor"],
      warn: unelevated.value,
      warnTitle: t("sideNav.needsElevation"),
    },
  ]);

  return computed(() => [
    { id: "sites", items: sites.value },
    { id: "stack", label: t("sideNav.stack"), items: stack.value },
    { id: "activity", label: t("sideNav.activity"), items: activity.value },
    { id: "pinned", items: pinned.value },
  ]);
}
