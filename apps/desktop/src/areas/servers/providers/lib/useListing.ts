import { onBeforeUnmount, onMounted, ref, shallowRef, watch, type Ref, type ShallowRef } from "vue";

import { askList, type Listing, type Scope } from "../api";
import { FRESH_MS, keepListing, keptListing } from "./listings";
import { problemOf, type Problem } from "./problem";

export interface Target {
  account: string;
  section: string;
  context: Scope;
}

export interface List {
  listing: ShallowRef<Listing | null>;
  problem: Ref<Problem | null>;
  /** The provider is being asked. What is shown meanwhile is older. */
  busy: Ref<boolean>;
  /** When what is shown was read. */
  at: Ref<number | null>;
  refresh: () => Promise<void>;
  /** Reads it now and once more a little later: a provider often says yes
   *  before the machine has started or stopped. */
  changed: () => Promise<void>;
}

const LATER_MS = 6_000;

/** The list of a section: at once when it was read lately, and again from the
 *  provider when that is a while ago. */
export function useListing(target: Ref<Target | null>): List {
  const listing = shallowRef<Listing | null>(null);
  const problem = ref<Problem | null>(null);
  const busy = ref(false);
  const at = ref<number | null>(null);
  let question = 0;

  async function refresh(): Promise<void> {
    const about = target.value;
    question += 1;
    const mine = question;
    if (!about) return;
    busy.value = true;
    try {
      const answer = await askList(about.account, about.section, about.context);
      const when = keepListing(about.account, about.section, about.context, answer);
      if (mine !== question) return;
      listing.value = answer;
      at.value = when;
      problem.value = null;
    } catch (e) {
      if (mine === question) problem.value = problemOf(e);
    } finally {
      if (mine === question) busy.value = false;
    }
  }

  watch(
    () => JSON.stringify(target.value),
    () => {
      const about = target.value;
      const known = about ? keptListing(about.account, about.section, about.context) : null;
      listing.value = known?.listing ?? null;
      at.value = known?.at ?? null;
      problem.value = null;
      busy.value = false;
      question += 1;
      if (about && !known?.fresh) void refresh();
    },
    { immediate: true },
  );

  let later: ReturnType<typeof setTimeout> | undefined;
  async function changed(): Promise<void> {
    clearTimeout(later);
    const about = JSON.stringify(target.value);
    later = setTimeout(() => {
      if (JSON.stringify(target.value) === about) void refresh();
    }, LATER_MS);
    await refresh();
  }

  /** Coming back to the window after a while reads the list again. */
  function onFocus(): void {
    if (at.value !== null && Date.now() - at.value > FRESH_MS && !busy.value) void refresh();
  }
  onMounted(() => window.addEventListener("focus", onFocus));
  onBeforeUnmount(() => {
    clearTimeout(later);
    window.removeEventListener("focus", onFocus);
  });

  return { listing, problem, busy, at, refresh, changed };
}
