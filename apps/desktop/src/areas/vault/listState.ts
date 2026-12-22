/** What each list was showing, so coming back to it finds it as it was. */
import { reactive } from "vue";

import { NO_FILTERS, type ListFilters, type Section, type Sort } from "./lists";

export interface ListState {
  filters: ListFilters;
  sort: Sort;
  /** The item last looked at. */
  current: string | null;
}

const SORT_KEY = "cipi.vault.sort";
const SORTS: readonly Sort[] = ["name", "used", "changed", "created"];

const states = new Map<Section, ListState>();

function storedSort(): Sort {
  try {
    const stored = localStorage.getItem(SORT_KEY) as Sort | null;
    return stored && SORTS.includes(stored) ? stored : "name";
  } catch {
    return "name";
  }
}

export function listState(section: Section): ListState {
  let state = states.get(section);
  if (!state) {
    state = reactive({ filters: { ...NO_FILTERS }, sort: storedSort(), current: null });
    states.set(section, state);
  }
  return state;
}

export function setSort(sort: Sort): void {
  for (const state of states.values()) state.sort = sort;
  try {
    localStorage.setItem(SORT_KEY, sort);
  } catch {
    /* A private window: the choice lasts until the app closes. */
  }
}

/** For tests. */
export function forgetLists(): void {
  states.clear();
}
