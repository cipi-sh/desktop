/** The search of the databases sidebar, and the connection a page shows: both
 *  are set from the one and read by the other. */
import { ref } from "vue";

import { recall } from "./remember";

export const query = ref("");
/** Goes up each time a page wants the search to have the focus. */
export const wanted = ref(0);
export const focusSearch = (): void => void (wanted.value += 1);

const KEY = "cipi.db.selected";
export const selected = ref(recall<string>(sessionStorage, KEY) ?? "");
export function select(id: string): void {
  selected.value = id;
  sessionStorage.setItem(KEY, JSON.stringify(id));
}
