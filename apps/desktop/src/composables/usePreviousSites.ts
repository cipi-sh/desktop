import { computed, ref } from "vue";

import {
  availablePhp,
  link,
  park,
  previousSetup,
  setPhp,
  setSecure,
  sitesAndParked,
  type IpcError,
} from "@/ipc/client";
import type { PreviousSetup } from "@/ipc/types";

const DONE_KEY = "cipi.previous.done";

const setup = ref<PreviousSetup | null>(null);
const busy = ref(false);
const problems = ref<string[]>([]);
const brought = ref(false);

/**
 * The local folders and sites of Cipi 2, offered once. Each is added on its own:
 * one that fails is named and does not stop the others.
 */
export function usePreviousSites() {
  const offered = computed(() => setup.value !== null);

  async function look(): Promise<void> {
    if (localStorage.getItem(DONE_KEY)) return;
    setup.value = await previousSetup().catch(() => null);
  }

  function dismiss(): void {
    localStorage.setItem(DONE_KEY, "1");
    setup.value = null;
    problems.value = [];
  }

  async function bring(): Promise<void> {
    const from = setup.value;
    if (!from || busy.value) return;
    busy.value = true;
    problems.value = [];
    const attempt = async (what: string, action: () => Promise<unknown>): Promise<void> => {
      try {
        await action();
      } catch (e) {
        problems.value.push(`${what}: ${(e as IpcError).message}`);
      }
    };
    try {
      const before = await sitesAndParked();
      for (const folder of from.folders) {
        if (!before.parked.includes(folder)) await attempt(folder, () => park(folder));
      }
      const known = new Set(before.sites.map((site) => site.name));
      for (const site of from.sites) {
        if (!site.parked && !known.has(site.name)) await attempt(site.name, () => link(site.name, site.path));
      }

      const { installed } = await availablePhp().catch(() => ({ installed: [] as string[] }));
      const settings = new Map(from.sites.map((site) => [site.name, site]));
      const missing = new Map<string, string[]>();
      for (const site of (await sitesAndParked()).sites) {
        if (known.has(site.name)) continue;
        const old = settings.get(site.name);
        if (old?.php && old.php !== site.php) {
          const php = old.php;
          if (installed.includes(php)) await attempt(site.name, () => setPhp(site.name, php));
          else missing.set(php, [...(missing.get(php) ?? []), site.name]);
        }
        if ((old?.secure ?? true) && !site.secure) await attempt(site.name, () => setSecure(site.name, true));
      }
      for (const [php, names] of missing) {
        problems.value.push(`${names.join(", ")} used PHP ${php}. Add it in PHP, then choose it for the site.`);
      }
      localStorage.setItem(DONE_KEY, "1");
      brought.value = true;
    } catch (e) {
      problems.value.push((e as IpcError).message);
    } finally {
      busy.value = false;
    }
  }

  return { setup, offered, busy, brought, problems, look, bring, dismiss };
}
