import { Bot } from "lucide-vue-next";

import type { Command } from "@/lib/shortcuts/registry";

import { agentChats } from "./useAgent";

export function commands(): Command[] {
  const base = { group: "AI Agent", scopes: ["main"] as Command["scopes"], inPalette: true, icon: Bot };
  return [
    { ...base, id: "agent.new", title: "Ask the agent", detail: "On all your projects", keywords: "ai chat claude codex cursor assistant new conversation", run: (ctx) => ctx.push("/agent?new=1") },
    ...agentChats().chats.list.slice(0, 30).map((h): Command => ({ ...base, id: `agent.chat.${h.id}`, title: h.title, detail: "Conversation", onSearch: true, run: (ctx) => ctx.push(`/agent/${h.id}`) })),
  ];
}
