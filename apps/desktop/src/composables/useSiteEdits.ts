import { ref, type Ref } from "vue";

import { useTld } from "@/composables/useTld";
import { useToast } from "@/composables/useToast";
import { t } from "@/i18n";
import {
  clearPhp,
  type IpcError,
  setFrontController,
  setPhp,
  setSecure,
  setWebRoot,
  setWordpressAutoLogin,
  unlink,
} from "@/ipc/client";
import type { Site, SiteEntry } from "@/ipc/types";

/** What can be changed of a site, from the list and from its settings. `reload`
 *  brings back what the daemon kept; `busy` says which site is at work. */
export function useSiteEdits(reload: () => Promise<unknown>, busy: Ref<string | null> = ref(null)) {
  const toast = useToast();
  const tld = useTld();

  async function toggleSecure(site: Site): Promise<void> {
    const next = !site.secure;
    busy.value = `edit:${site.name}`;
    try {
      await setSecure(site.name, next);
      toast.success(
        next
          ? t("sites.view.httpsEnabled", { domain: `${site.name}.${tld.value}` })
          : t("sites.view.httpsDisabled", { domain: `${site.name}.${tld.value}` }),
      );
      await reload();
    } catch (e) {
      toast.error(t("sites.view.httpsFailed"), (e as IpcError).message);
    } finally {
      busy.value = null;
    }
  }

  async function changeSitePhp(site: SiteEntry, version: string): Promise<void> {
    if (version === site.php && site.php_pinned) return;
    busy.value = `edit:${site.name}`;
    try {
      await setPhp(site.name, version);
      toast.success(t("sites.view.phpSelected", { version, site: site.name }));
      await reload();
    } catch (e) {
      toast.error(t("sites.view.phpFailed"), (e as IpcError).message);
    } finally {
      busy.value = null;
    }
  }

  async function clearSitePhp(site: SiteEntry): Promise<void> {
    busy.value = `edit:${site.name}`;
    try {
      await clearPhp(site.name);
      toast.success(t("sites.view.phpFollowsDefault", { site: site.name }));
      await reload();
    } catch (e) {
      toast.error(t("sites.view.phpFailed"), (e as IpcError).message);
    } finally {
      busy.value = null;
    }
  }

  async function changeSiteWebRoot(site: SiteEntry, path: string): Promise<void> {
    const current = site.web_subpath ?? "";
    if (path === current) return;
    busy.value = `edit:${site.name}`;
    try {
      await setWebRoot(site.name, path === "" ? null : path);
      toast.success(
        path === ""
          ? t("sites.view.webRootReset", { site: site.name })
          : t("sites.view.webRootChanged", { site: site.name }),
      );
      await reload();
    } catch (e) {
      toast.error(t("sites.view.webRootFailed"), (e as IpcError).message);
    } finally {
      busy.value = null;
    }
  }

  async function toggleFrontController(site: SiteEntry, enabled: boolean): Promise<void> {
    if (enabled === site.uses_front_controller) return;
    busy.value = `edit:${site.name}`;
    try {
      await setFrontController(site.name, enabled);
      toast.success(
        enabled
          ? t("sites.view.frontControllerEnabled", { site: site.name })
          : t("sites.view.frontControllerDisabled", { site: site.name }),
      );
      await reload();
    } catch (e) {
      toast.error(t("sites.view.frontControllerFailed"), (e as IpcError).message);
    } finally {
      busy.value = null;
    }
  }

  async function changeWpAutoLogin(
    site: SiteEntry,
    enabled: boolean,
    user: string | null,
  ): Promise<void> {
    if (enabled === (site.wp_auto_login ?? false) && (user ?? "") === (site.wp_auto_login_user ?? "")) {
      return;
    }
    busy.value = `edit:${site.name}`;
    try {
      await setWordpressAutoLogin(site.name, enabled, user);
      toast.success(
        enabled
          ? t("sites.view.autoLoginEnabled", { site: site.name })
          : t("sites.view.autoLoginDisabled", { site: site.name }),
      );
      await reload();
    } catch (e) {
      toast.error(t("sites.view.autoLoginFailed"), (e as IpcError).message);
    } finally {
      busy.value = null;
    }
  }

  async function removeSite(site: Site): Promise<boolean> {
    busy.value = `unlink:${site.name}`;
    try {
      await unlink(site.name);
      toast.success(t("sites.view.removed", { site: site.name }));
      await reload();
      return true;
    } catch (e) {
      toast.error(t("sites.view.removeFailed"), (e as IpcError).message);
      return false;
    } finally {
      busy.value = null;
    }
  }

  return { busy, toggleSecure, changeSitePhp, clearSitePhp, changeSiteWebRoot, toggleFrontController, changeWpAutoLogin, removeSite };
}
