<script setup lang="ts">
import { ArrowRight, BookOpenText, Sparkles } from "lucide-vue-next";
import { computed, ref } from "vue";

import { FLOWS } from "@/areas/brief/lib/guide";
import Button from "@/components/ui/Button.vue";
import type { SiteEntry } from "@/ipc/types";

import { useDocsStore } from "../store";

/** The first page of a project without docs. */
const props = defineProps<{ site: SiteEntry; busy?: boolean }>();
defineEmits<{ start: [byAssistant: boolean, say: boolean] }>();
const { docs, beside } = useDocsStore();
/** A folder that is served whole is often put online whole. */
const served = !props.site.web_subpath;
const say = ref(!served);
const flow = computed(() => docs[props.site.name]?.flow ?? null);
const others = computed(() => (beside[props.site.name] ?? []).filter((p) => /^docs?\//.test(p.path)).length);
const WHY = [
  ["For who comes after", "How to set it up, how the parts fit, why it was done this way. Pages in a tree, as in a wiki."],
  ["For the assistants too", "They read the same pages before they touch the code, and correct them in the same commit."],
  ["Never old without saying it", "When the code a page talks about changes, the page tells you."],
];
</script>

<template>
  <div class="scrollbar-slim h-full overflow-y-auto" data-testid="docs-start">
    <div class="mx-auto max-w-[640px] px-6 py-10">
      <BookOpenText class="size-8 text-brand" aria-hidden="true" />
      <h2 class="mt-4 text-[22px] font-bold leading-tight">Write down how {{ site.name }} works</h2>
      <dl class="mt-5 space-y-3 text-[14px] leading-relaxed"><div v-for="[name, hint] in WHY" :key="name"><dt class="inline font-semibold">{{ name }}.</dt> <dd class="inline text-muted-foreground">{{ hint }}</dd></div></dl>
      <div class="mt-8 border bg-card p-5">
        <label class="flex gap-2.5 text-[13.5px]"><input v-model="say" type="checkbox" class="mt-0.5 size-4 accent-[hsl(var(--brand))]" /><span>Tell every assistant about them<span class="block text-[12.5px] text-muted-foreground">Adds three lines to <code>AGENTS.md</code> and <code>CLAUDE.md</code>. Cipi's own assistant knows already.</span></span></label>
        <p v-if="served" class="mt-4 border-l-2 border-l-warning bg-warning/10 px-3 py-2 text-[13px] leading-relaxed">This folder is served whole. Where it goes online, keep <code>.docs</code> out of reach or out of the upload.</p>
        <p v-if="flow" class="mt-4 border-l-2 border-l-live bg-muted px-3 py-2 text-[13px] leading-relaxed">{{ FLOWS[flow].name }} leads the work here and keeps its own documents. They are shown beside these, only to read, and it gets told to read these before it plans.</p>
        <p v-if="others" class="mt-4 text-[13px] leading-relaxed text-muted-foreground">The {{ others === 1 ? "page" : `${others} pages` }} in <code>docs/</code> stay where they are, and are shown beside these.</p>
        <div class="mt-5 flex flex-wrap gap-2"><Button :disabled="busy" data-testid="docs-write" @click="$emit('start', true, say)"><Sparkles />Let the assistant write them</Button><Button variant="outline" :disabled="busy" data-testid="docs-begin" @click="$emit('start', false, say)">Start from an empty page<ArrowRight /></Button></div>
      </div>
      <p class="mt-4 text-[13px] text-muted-foreground">It is plain Markdown in <code>.docs</code>, committed with the code. GitHub and GitLab show it too.</p>
    </div>
  </div>
</template>
