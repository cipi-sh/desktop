import { ref } from "vue";

import type { Chat } from "@/areas/site/assistant/items";
import { useAssistants } from "@/areas/site/assistant/useAssistants";
import { useChats } from "@/areas/site/assistant/useChats";
import { placeOf } from "@/areas/site/assistant/words";
import { kept } from "@/areas/site/code/settings";
import type { Agent } from "@/areas/site/assistant/api";

import type { Project } from "./useProjects";

/** Whether the assistant is beside a brief or a board. */
export const paneShown = kept("cipi.brief.assistant", false);
/** What is put where the user writes, for the pane to take. */
export const draft = ref<{ site: string; text: string } | null>(null);

/** The assistant that would answer, if one can. */
export async function whoAnswers(project: Project): Promise<Agent> {
  const { overview, load, best } = useAssistants();
  if (!overview.value) await load();
  const now = useChats(project.id).current();
  return best(undefined, now?.account)?.agent ?? "claude";
}

/** Starts a conversation in a project. Without `go` the words wait to be sent;
 *  so they do when no assistant is ready yet. */
export async function ask(project: Project, text: string, { go = true, acts = true } = {}): Promise<Chat | null> {
  const chats = useChats(project.id);
  chats.settle(placeOf(project.site, project.url));
  const { overview, load, best } = useAssistants();
  if (!overview.value) await load();
  const chat = chats.start();
  const who = best(undefined, chat.account);
  paneShown.value = true;
  if (!who?.ready || !go) {
    draft.value = { site: project.id, text };
    return null;
  }
  if (who.id !== chat.account || who.agent !== chat.agent) chats.choose(chat, { agent: who.agent, account: who.id });
  // One that may only look would do nothing. This conversation only.
  if (acts && (chat.mode === "plan" || (chat.mode === "ask" && chat.agent !== "claude"))) chat.mode = "edit";
  await chats.send(chat, text);
  return chat;
}
