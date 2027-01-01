import { shallowRef } from "vue";

/** The field that filters the sidebar: the page next to it can send there who
 *  looks for another tool. */
export const filterField = shallowRef<{ focus: () => void } | null>(null);
export const focusFilter = (): void => filterField.value?.focus();
