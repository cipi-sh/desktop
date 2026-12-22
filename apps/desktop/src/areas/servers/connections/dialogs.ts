import { ref } from "vue";

import type { Server } from "../api";

/** Which connection window is open. `ConnectionDialogs`, in the sidebar,
 *  shows them; any page of the area, and the palette, may open them. */
export const addingServer = ref(false);
export const importingServers = ref(false);
export const editingServer = ref<Server | null>(null);
export const removingServer = ref<Server | null>(null);
