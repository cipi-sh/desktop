<script setup lang="ts">
import { MessageSquarePlus, Trash2 } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import NavSearch from "@/areas/vault/components/NavSearch.vue";
import { AGENTS } from "@/areas/site/assistant/words";
import type { Heading } from "@/areas/site/assistant/api";
import NavPanel from "@/components/shell/NavPanel.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";

import { agentChats } from "./useAgent";

/** The conversations, the last one first. */
const store = agentChats();
const route = useRoute();
const router = useRouter();
onMounted(() => void store.load());

const words = ref("");
const DAY = 86_400_000;
const groups = computed(() => {
  const today = new Date().setHours(0, 0, 0, 0);
  const found = store.chats.list.filter((h) => h.title.toLowerCase().includes(words.value.trim().toLowerCase()));
  const all: [string, (h: Heading) => boolean][] = [["Today", (h) => h.changed >= today], ["Yesterday", (h) => h.changed < today && h.changed >= today - DAY], ["Last week", (h) => h.changed < today - DAY && h.changed >= today - 7 * DAY], ["Before", (h) => h.changed < today - 7 * DAY]];
  return all.map(([name, is]) => ({ name, chats: found.filter(is) })).filter((g) => g.chats.length);
});
const stateOf = (id: string): string => store.chats.open[id]?.state ?? "idle";
const DOTS: Record<string, string> = { working: "bg-live animate-pulse", waiting: "bg-warning", failed: "bg-destructive" };
const SAYS: Record<string, string> = { working: "It is working", waiting: "It waits for your answer", failed: "It stopped" };

const going = ref<Heading | null>(null);
async function remove(): Promise<void> {
  const id = going.value?.id;
  if (!id) return;
  await store.remove(id);
  if (route.params.chat === id) await router.push("/agent?new=1");
}
</script>

<template>
  <NavPanel title="AI Agent">
    <template #header-end><RouterLink to="/agent?new=1" class="grid size-7 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="New conversation" title="New conversation" data-testid="agent-new"><MessageSquarePlus class="size-4" /></RouterLink></template>
    <template v-if="store.chats.list.length > 8" #search><NavSearch v-model="words" placeholder="Find a conversation" label="Find a conversation" /></template>
    <p v-if="!store.chats.list.length" class="px-5 pt-4 text-[13px] leading-relaxed text-muted-foreground">Your conversations are kept here, on this computer.</p>
    <template v-for="g in groups" :key="g.name">
      <p class="eyebrow px-5 pb-1.5 pt-5 first:pt-4">{{ g.name }}</p>
      <ul>
        <li v-for="h in g.chats" :key="h.id" class="group flex h-9 items-center border-l-[3px] border-transparent pr-2 text-[13.5px] hover:bg-accent/60" :class="store.chats.active === h.id ? '!border-live bg-selected font-medium' : 'text-muted-foreground'" data-testid="agent-chat">
          <RouterLink :to="`/agent/${h.id}`" class="flex h-full min-w-0 flex-1 items-center gap-2 pl-[17px]" :title="`${h.title}\n${AGENTS[h.agent].name}`" :aria-current="store.chats.active === h.id ? 'page' : undefined"><span class="min-w-0 flex-1 truncate">{{ h.title }}</span><span v-if="DOTS[stateOf(h.id)]" class="size-2 shrink-0" :class="DOTS[stateOf(h.id)]" :title="SAYS[stateOf(h.id)]" /></RouterLink>
          <button type="button" class="ml-1 grid size-6 shrink-0 place-items-center text-faint opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100" :aria-label="`Delete ${h.title}`" title="Delete" @click="going = h"><Trash2 class="size-3.5" /></button>
        </li>
      </ul>
    </template>
    <ConfirmDialog :open="going !== null" title="Delete the conversation?" confirm-label="Delete" tone="danger" :icon="Trash2" @update:open="!$event && (going = null)" @confirm="remove">What it changed in your projects stays as it is.</ConfirmDialog>
  </NavPanel>
</template>
