import { reactive } from "vue";

import { emptyForm, type AppForm } from "./form";

/** What was typed for a new app of each server: closing the dialog, or a
 *  creation that fails halfway, loses none of it. */
const drafts = new Map<string, AppForm>();

export function draftOf(server: string): AppForm {
  const kept = drafts.get(server) ?? reactive(emptyForm());
  drafts.set(server, kept);
  return kept;
}

export const forget = (server: string): boolean => drafts.delete(server);
