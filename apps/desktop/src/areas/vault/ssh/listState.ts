/** What is typed in the search of the SSH sidebar. The pages can send the user
 *  to it, so it lives outside both. */
import { ref } from "vue";

export const query = ref("");
/** Goes up each time a page wants the search to have the focus. */
export const wanted = ref(0);
export const focusSearch = (): void => void (wanted.value += 1);
