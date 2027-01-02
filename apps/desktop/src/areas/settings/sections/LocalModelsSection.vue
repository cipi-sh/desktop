<script setup lang="ts">
import { Cpu, Laptop, Trash2 } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";

import { gigabytes, lookFor, memoryOf, nameOf, useLocalAi, type Looked } from "@/areas/site/assistant/localAi";
import { useAssistants } from "@/areas/site/assistant/useAssistants";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import LocalModel from "./LocalModel.vue";

const toast = useToast();
const router = useRouter();
const { view, error, coming, busy, load, get, stop, remove, measure, free, removeRunner } = useLocalAi();
const { overview, load: loadAssistants } = useAssistants();
onMounted(() => void Promise.all([load(), loadAssistants()]));

const best = computed(() => view.value?.models.find((m) => m.id === view.value?.best));
/** Those that are here, the one to start with, and the others that run. */
const models = computed(() => {
  const all = view.value?.models.filter((m) => m.here || m.fit !== "no" || coming.value[m.id]) ?? [];
  const place = (m: (typeof all)[number]): number => (m.here ? 0 : m.id === view.value?.best ? 1 : 2);
  return [...all].sort((a, b) => place(a) - place(b));
});
const large = computed(() => view.value?.models.filter((m) => !models.value.includes(m)) ?? []);
const here = computed(() => [...models.value.filter((m) => m.here), ...(view.value?.others.filter((m) => m.tools) ?? [])]);
/** Claude Code and Codex do the work: the model only thinks. */
const workers = computed(() => overview.value?.assistants.filter((a) => a.agent !== "cursor" && a.installed) ?? []);

async function doing(title: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (e) {
    toast.error(title, (e as IpcError).message);
    void load();
  }
}
const measuring = ref("");
async function tryOut(id: string): Promise<void> {
  measuring.value = id;
  await doing(`Couldn't try ${nameOf(id)}`, () => measure(id));
  measuring.value = "";
}
const going = ref<string | null>(null);
const leaving = ref(false);

// ── one that is not in the list ──
const typed = ref("");
const looking = ref(false);
const looked = ref<Looked | null>(null);
const problem = ref("");
async function look(): Promise<void> {
  looking.value = true;
  looked.value = null;
  problem.value = "";
  try {
    looked.value = await lookFor(typed.value);
  } catch (e) {
    problem.value = (e as IpcError).message;
  } finally {
    looking.value = false;
  }
}
const verdict = computed(() => {
  const m = looked.value;
  if (!m || !view.value) return "";
  if (m.tools === false) return "It cannot use tools, so the assistants could not work with it.";
  if (m.fit === "no") return `It would take about ${gigabytes(m.needs)} of memory, and here a model can have ${gigabytes(view.value.computer.usable)}. It would be very slow, or not start.`;
  return `It should run here, and take about ${gigabytes(m.needs)} of memory while it works.`;
});
async function getIt(id: string): Promise<void> {
  looked.value = null;
  typed.value = "";
  await doing(`Couldn't get ${nameOf(id)}`, () => get(id));
}
</script>

<template>
  <div class="space-y-6" data-setting="local-models" data-testid="local-models">
    <p class="max-w-[62ch] text-[13.5px] leading-relaxed text-muted-foreground">A model that runs here thinks for Claude Code or Codex without sending your code anywhere. It costs nothing to use, has no limits and works without a connection.</p>

    <InfoBanner v-if="error" variant="destructive">{{ error }}</InfoBanner>
    <p v-if="!view && !error" class="flex items-center gap-2 text-[13px] text-muted-foreground"><Spinner class="size-4" /> Looking at this computer…</p>

    <template v-if="view">
      <section class="flex gap-4 border bg-card p-4" data-testid="this-computer">
        <component :is="view.computer.graphics === 'shared' ? Laptop : Cpu" class="mt-0.5 size-5 shrink-0 text-brand" />
        <div>
          <h3 class="text-[15px] font-semibold">{{ view.computer.chip }}, {{ memoryOf(view.computer.memory) }} of memory</h3>
          <p v-if="best" class="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-muted-foreground">
            It can run a coding model. A model can take {{ gigabytes(view.computer.usable) }} of {{ view.computer.graphics === "card" ? "the memory of the graphics card" : "its memory" }}<template v-if="view.computer.free !== null">, and {{ gigabytes(view.computer.free) }} of disk are free</template>.
          </p>
          <p v-else-if="view.computer.graphics === 'none'" class="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-muted-foreground">It has no graphics that a model can use, so each answer would take minutes. It takes a Mac with an Apple chip, or a graphics card with at least 12 GB. Here the assistants that run online are the better choice.</p>
          <p v-else-if="view.computer.graphics === 'card'" class="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-muted-foreground">Its graphics card has too little memory for a coding model that is worth your time: the smallest good one needs 12 GB. Here the assistants that run online are the better choice.</p>
          <p v-else class="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-muted-foreground">It has too little memory for a coding model that is worth your time: the smallest good one needs 16 GB. Here the assistants that run online are the better choice.</p>
        </div>
      </section>

      <section v-if="here.length && overview" class="flex items-center gap-4 border-l-2 border-l-live bg-muted/50 px-4 py-3" data-testid="how-to-use">
        <p v-if="workers.length" class="flex-1 text-[13px] leading-relaxed">To use it, open the menu with the name of the assistant in a conversation and choose <strong class="font-semibold">This computer</strong>.</p>
        <p v-else class="flex-1 text-[13px] leading-relaxed">The model thinks, and <strong class="font-semibold">Claude Code or Codex</strong> does the work. Install one of them: for this it needs no account.</p>
        <Button size="sm" variant="outline" @click="router.push(workers.length ? '/agent' : '/general/assistants')">{{ workers.length ? "Open AI Agent" : "Install one" }}</Button>
      </section>

      <section v-if="view.loaded" class="flex items-center gap-4 border px-4 py-3" data-testid="in-memory">
        <p class="flex-1 text-[13px] leading-relaxed"><strong class="font-semibold">{{ nameOf(view.loaded.id) }}</strong> has {{ gigabytes(view.loaded.size) }} of memory now. It gives them back 10 minutes after its last answer.<template v-if="view.computer.graphics !== 'none' && view.loaded.graphics < view.loaded.size * 0.95"> Part of it does not fit in the memory of the graphics, and that slows it down.</template></p>
        <Button size="sm" variant="outline" @click="doing('Couldn\'t free the memory', free)">Free it now</Button>
      </section>

      <section v-if="models.length || view.others.length">
        <h3 class="mb-2 text-[13.5px] font-semibold">Models for code</h3>
        <ul class="divide-y border bg-card">
          <LocalModel v-for="m in models" :key="m.id" :model="m" :best="m.id === view.best && !m.here" :first="!here.length" :usable="view.computer.usable" :step="coming[m.id]" :measuring="measuring === m.id" :busy="busy || measuring !== ''" @get="getIt(m.id)" @stop="stop(m.id)" @measure="tryOut(m.id)" @remove="going = m.id" />
          <LocalModel v-for="m in view.others" :key="m.id" :model="m" :usable="view.computer.usable" :measuring="measuring === m.id" :busy="busy || measuring !== ''" @measure="tryOut(m.id)" @remove="going = m.id" />
        </ul>
      </section>
      <section v-for="s in Object.values(coming).filter((c) => !view?.models.some((m) => m.id === c.id))" :key="s.id" class="flex items-center gap-3 border px-4 py-2.5 text-[13px]" data-testid="coming-other"><span class="flex-1"><strong class="font-semibold">{{ s.id }}</strong> <span class="text-muted-foreground">{{ s.total ? `${s.part === "program" ? "Ollama first: " : ""}${gigabytes(s.done)} of ${gigabytes(s.total)}` : "Getting ready" }}</span></span><Button size="sm" variant="outline" @click="stop(s.id)">Stop</Button></section>

      <section v-if="large.length" data-testid="too-large">
        <h3 class="text-[13.5px] font-semibold">Too large for this computer</h3>
        <ul class="mt-1.5 columns-1 gap-8 text-[13px] text-muted-foreground min-[900px]:columns-2">
          <li v-for="m in large" :key="m.id" class="flex justify-between gap-4 border-b py-1.5"><span>{{ m.name }} <span class="text-xs text-faint">{{ m.maker }}</span></span><span>takes {{ gigabytes(m.needs, true) }} of memory</span></li>
        </ul>
        <p class="mt-1.5 text-xs text-faint">Here a model can have {{ gigabytes(view.computer.usable, true) }}.</p>
      </section>

      <section class="grid gap-px border bg-border min-[900px]:grid-cols-3">
        <div class="bg-background p-4"><h4 class="text-[13px] font-semibold">What it does well</h4><p class="mt-1 text-[13px] leading-relaxed text-muted-foreground">Explaining code, small changes and tests. Also on a train, and with code that must not leave the computer.</p></div>
        <div class="bg-background p-4"><h4 class="text-[13px] font-semibold">Where it falls short</h4><p class="mt-1 text-[13px] leading-relaxed text-muted-foreground">The models that run online are far more able. For a feature across many files, or a bug that is hard to find, use one of those.</p></div>
        <div class="bg-background p-4"><h4 class="text-[13px] font-semibold">What it asks for</h4><p class="mt-1 text-[13px] leading-relaxed text-muted-foreground">The memory above while it works, and a good part of the battery. In a new conversation it reads its instructions first, so the first answer is the slowest.</p></div>
      </section>

      <section>
        <h3 class="text-[13.5px] font-semibold">Another model</h3>
        <p class="mt-0.5 text-[13px] text-muted-foreground">Any model of Ollama's library, by name. Cipi looks at it before anything is downloaded.</p>
        <form class="mt-2 flex max-w-[520px] gap-2" @submit.prevent="look">
          <input v-model="typed" class="h-9 w-full border border-input bg-card px-3 font-mono text-[13px] outline-none focus:border-brand" aria-label="Name of the model" placeholder="gemma4:12b" spellcheck="false" autocapitalize="off" autocomplete="off" data-testid="another-model" />
          <Button type="submit" variant="outline" class="h-9" :disabled="!typed.trim() || looking"><Spinner v-if="looking" class="size-3.5" />Look</Button>
        </form>
        <p v-if="problem" class="mt-2 text-[13px] text-destructive" role="alert">{{ problem }}</p>
        <div v-if="looked" class="mt-2 flex max-w-[620px] items-center gap-4 border px-4 py-3" data-testid="looked">
          <p class="flex-1 text-[13px] leading-relaxed"><strong class="font-semibold">{{ looked.id }}</strong>, {{ gigabytes(looked.size) }} to download. <span class="text-muted-foreground">{{ verdict }}</span></p>
          <Button v-if="looked.tools !== false" size="sm" :variant="looked.fit === 'no' ? 'outline' : 'default'" :disabled="busy" @click="getIt(looked.id)">{{ looked.fit === "no" ? "Get it anyway" : "Get it" }}</Button>
        </div>
      </section>

      <section class="flex items-center gap-4 border-t pt-4 text-[13px] text-muted-foreground" data-testid="runner">
        <p class="max-w-[70ch] flex-1 leading-relaxed">
          <template v-if="view.runner.version">The models run in Ollama {{ view.runner.version }}, {{ view.runner.own ? "which Cipi got from its makers" : "the one you installed" }}. It runs only while it is needed, and answers only to this computer. The models are in its usual folder, so Ollama on its own finds them too.</template>
          <template v-else-if="view.runner.size">The models run in Ollama, a free program. Cipi gets it from its makers with the first model, {{ gigabytes(view.runner.size) }} more, and checks that it is the one they published.</template>
          <template v-else>The models run in Ollama, and there is none for this kind of computer.</template>
        </p>
        <Button v-if="view.runner.own" size="sm" variant="ghost" @click="leaving = true">Remove Ollama</Button>
      </section>
    </template>

    <ConfirmDialog :open="going !== null" :title="`Remove ${nameOf(going ?? '')}?`" confirm-label="Remove" tone="danger" :icon="Trash2" @update:open="!$event && (going = null)" @confirm="going && doing(`Couldn't remove ${nameOf(going)}`, () => remove(going ?? ''))">
      Its files are deleted from the disk, also for Ollama if you use it on your own. You can download it again. The conversations stay.
    </ConfirmDialog>
    <ConfirmDialog :open="leaving" title="Remove Ollama?" confirm-label="Remove" tone="danger" :icon="Trash2" @update:open="leaving = $event" @confirm="doing('Couldn\'t remove Ollama', removeRunner)">
      The models stay on the disk. Cipi gets Ollama again when you download another one.
    </ConfirmDialog>
  </div>
</template>
