<script setup lang="ts">
import { ArrowRight, Lightbulb, Plus } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { countOf, saidCounts } from "@/areas/tasks/lib/task";
import PageHeader from "@/components/PageHeader.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Modal from "@/components/ui/Modal.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { toastOnError } from "@/lib/toastActions";
import { humaniseAgo } from "@/lib/utils";

import { newBrief } from "../api";
import { readPage } from "../lib/brief";
import { documentsOf, drawingsOf, gist, notesOf } from "../lib/files";
import { useBriefs } from "../store";
import WorkBar from "../ui/WorkBar.vue";
import { useProjects, type Project } from "../useProjects";

/** Every brief, and where one could start. */
const route = useRoute();
const router = useRouter();
const { projects, withBrief, ready } = useProjects();
const { begin, lookLoose } = useBriefs();
const others = computed(() => projects.value.filter((p) => !withBrief.value.includes(p)));

const about = (p: Project): string => {
  const page = readPage(p.brief?.pieces.find((f) => f.path === "BRIEF.md")?.text ?? "");
  return gist(page.parts[0]?.text || page.intro, 190);
};
const last = (p: Project): number => Math.max(0, ...(p.brief?.pieces ?? []).map((f) => f.changed));
const holds = (p: Project): string => {
  const pieces = p.brief?.pieces ?? [];
  const say = (n: number, one: string, many: string): string => (n ? `${n} ${n === 1 ? one : many}` : "");
  return [say(notesOf(pieces).length, "thought", "thoughts"), say(drawingsOf(pieces).length, "drawing", "drawings"), say(documentsOf(pieces).length, "document", "documents")].filter(Boolean).join(", ");
};
const mine = computed(() => [...withBrief.value].sort((a, b) => last(b) - last(a)));
const go = (p: Project): void => void router.push(`/brief/${encodeURIComponent(p.id)}`);

const asking = ref(false);
const title = ref("");
watch(() => route.query.new, (now) => {
  if (!now) return;
  title.value = "";
  asking.value = true;
  void router.replace("/brief");
}, { immediate: true });
async function make(): Promise<void> {
  const said = title.value.trim();
  if (!said) return;
  asking.value = false;
  await toastOnError("Couldn't start the brief", async () => {
    const { site } = await newBrief(said);
    await begin(site, { title: said, tell: false, priv: false });
    await lookLoose();
    await router.push(`/brief/${encodeURIComponent(site)}`);
  });
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader title="Brief" docs="/guide/brief"><template #actions><Button size="sm" data-testid="new-brief" @click="(title = ''), (asking = true)"><Plus />New brief</Button></template></PageHeader>
    <div class="scrollbar-slim min-h-0 flex-1 overflow-y-auto" data-testid="brief-home">
      <div class="mx-auto max-w-[1080px] px-7 pb-16 pt-6">
        <div v-if="!ready && !mine.length" class="flex justify-center py-24"><Spinner class="size-5 text-muted-foreground" /></div>
        <template v-else>
          <div v-if="!mine.length" class="mb-8 max-w-xl">
            <Lightbulb class="size-8 text-brand" aria-hidden="true" />
            <h2 class="mt-4 text-[22px] font-bold leading-tight">Write down what you want. Then have it made.</h2>
            <p class="mt-2.5 text-[14.5px] leading-relaxed text-muted-foreground">A brief holds what a project should become: a page of questions, your thoughts, drawings, the files you were given. Claude Code, Codex and Cursor read it, and turn it into tasks.</p>
            <Button class="mt-5" @click="(title = ''), (asking = true)"><Plus />New brief</Button>
          </div>
          <div v-else class="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
            <button v-for="p in mine" :key="p.id" type="button" class="flex min-h-[168px] flex-col border bg-card p-5 text-left hover:border-brand" data-testid="brief-card" @click="go(p)">
              <span class="flex w-full items-baseline gap-3"><span class="min-w-0 flex-1 truncate text-[16px] font-bold">{{ p.name }}</span><span v-if="p.loose" class="shrink-0 bg-selected px-1.5 py-0.5 text-[11px] font-medium">idea</span><span v-else-if="last(p)" class="shrink-0 text-xs text-faint">{{ humaniseAgo(last(p) / 1000) }}</span></span>
              <span class="mt-1.5 line-clamp-3 flex-1 text-[13.5px] leading-relaxed text-muted-foreground">{{ about(p) || "Nothing written yet." }}</span>
              <span class="mt-4 w-full"><WorkBar v-if="p.work.length" :work="p.work" /><span class="mt-2 block truncate text-xs text-muted-foreground">{{ p.work.length ? saidCounts(countOf(p.work)) : holds(p) || "No tasks yet" }}</span></span>
            </button>
          </div>
          <template v-if="others.length">
            <h2 class="mb-2.5 mt-10 text-[15px] font-semibold">Start one for a site</h2>
            <div class="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] border-l border-t">
              <button v-for="p in others" :key="p.id" type="button" class="group flex h-11 items-center gap-2 border-b border-r bg-card px-4 text-left text-[13.5px] hover:bg-accent/60" @click="go(p)"><span class="min-w-0 flex-1 truncate">{{ p.name }}</span><ArrowRight class="size-4 text-faint opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" /></button>
            </div>
          </template>
        </template>
      </div>
    </div>
    <Modal v-model:open="asking" title="New brief">
      <form id="new-brief" @submit.prevent="make">
        <label class="text-[13px] font-semibold" for="new-brief-title">What is it about?</label>
        <Input id="new-brief-title" v-model="title" autofocus class="mt-1.5 h-10 text-[15px]" placeholder="Bookings for gyms" data-testid="new-brief-title" />
        <p class="mt-3 text-[13px] leading-relaxed text-muted-foreground">It does not need a project: it is kept in <code>~/Briefs</code>, and moves into a site when there is one. For a site you have, choose it from the list.</p>
      </form>
      <template #footer><Button variant="ghost" size="sm" @click="asking = false">Cancel</Button><Button size="sm" type="submit" form="new-brief" :disabled="!title.trim()" data-testid="new-brief-go">Start</Button></template>
    </Modal>
  </div>
</template>
