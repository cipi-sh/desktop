import type { Ref } from "vue";

import { kept } from "./kept";

const MOST = 5;

/** The last addresses a tool was asked about, newest first, while the window is
 *  open. They are never written down. */
export const recentOf = (tool: string): Ref<string[]> => kept<string[]>(`${tool}.recent`, []);

export function remember(tool: string, value: string): void {
  const list = recentOf(tool);
  list.value = [value, ...list.value.filter((v) => v !== value)].slice(0, MOST);
}
