<script setup lang="ts">
import { ArrowRight, Lightbulb } from "lucide-vue-next";
import { onMounted, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import { toastOnError } from "@/lib/toastActions";

import { briefInGit, type Kept } from "../api";
import { FLOWS } from "../lib/guide";
import { useBriefs } from "../store";
import type { Project } from "../useProjects";

/** The first page of a project without a brief. */
const props = defineProps<{ project: Project }>();
const { begin } = useBriefs();

const title = ref("");
const git = ref<Kept>("nowhere");
/** A folder that is served whole is often put online whole. */
const served = !props.project.site.web_subpath;
const priv = ref(served);
const tell = ref(!served);
const busy = ref(false);
onMounted(() => void briefInGit(props.project.id).then((k) => (git.value = k)).catch(() => {}));

async function start(): Promise<void> {
  busy.value = true;
  await toastOnError("Couldn't start the brief", () => begin(props.project.id, { title: title.value || props.project.name, tell: tell.value, priv: priv.value && git.value !== "nowhere" }));
  busy.value = false;
}
const STEPS = [
  ["Put down what you know", "A page of questions, thoughts as they come, drawings, and the files you were given."],
  ["Let it become work", "An assistant reads it all and writes the tasks, in the order they have to be done."],
  ["Get it done", "By the assistant, one task at a time, or by you. Tasks shows how far it is."],
];
</script>

<template>
  <div class="scrollbar-slim h-full overflow-y-auto" data-testid="brief-start">
    <div class="mx-auto max-w-[620px] px-6 py-10">
      <Lightbulb class="size-8 text-brand" aria-hidden="true" />
      <h2 class="mt-4 text-[22px] font-bold leading-tight">What should {{ project.name }} become?</h2>
      <ol class="mt-5 space-y-3.5">
        <li v-for="([name, hint], i) in STEPS" :key="name" class="flex gap-3.5"><span class="grid size-6 shrink-0 place-items-center bg-selected text-xs font-bold text-brand">{{ i + 1 }}</span><p class="text-[14px] leading-relaxed"><b class="font-semibold">{{ name }}.</b> <span class="text-muted-foreground">{{ hint }}</span></p></li>
      </ol>
      <form class="mt-8 border bg-card p-5" @submit.prevent="start">
        <label class="text-[13px] font-semibold" for="brief-title">Title</label>
        <Input id="brief-title" v-model="title" autofocus class="mt-1.5 h-10 text-[15px]" :placeholder="project.name" />
        <label class="mt-4 flex gap-2.5 text-[13.5px]"><input v-model="tell" type="checkbox" class="mt-0.5 size-4 accent-[hsl(var(--brand))]" data-testid="brief-tell" /><span>Tell every assistant about it<span class="block text-[12.5px] text-muted-foreground">Adds three lines to <code>AGENTS.md</code> and <code>CLAUDE.md</code>. Cipi's own assistant knows already.</span></span></label>
        <label v-if="git !== 'nowhere'" class="mt-3 flex gap-2.5 text-[13.5px]"><input v-model="priv" type="checkbox" class="mt-0.5 size-4 accent-[hsl(var(--brand))]" data-testid="brief-private" /><span>Keep it out of Git<span class="block text-[12.5px] text-muted-foreground">{{ served ? "This folder is served whole: what is committed may end up online." : "Only this computer has it. Otherwise it is committed with the code, and who works on it reads the same." }}</span></span></label>
        <p v-if="project.brief?.flow" class="mt-3 border-l-2 border-l-live bg-muted px-3 py-2 text-[13px] leading-relaxed">{{ FLOWS[project.brief.flow.kind].name }} leads the work here. It gets told where the brief is, and keeps its own stories.</p>
        <Button type="submit" class="mt-5" :disabled="busy" data-testid="brief-begin">Start the brief<ArrowRight /></Button>
      </form>
      <p class="mt-4 text-[13px] text-muted-foreground">It is all plain files in <code>.brief</code>, in the folder of the project.</p>
    </div>
  </div>
</template>
