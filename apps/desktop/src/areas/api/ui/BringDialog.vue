<script setup lang="ts">
import { FileUp } from "lucide-vue-next";
import { computed, ref, shallowRef, watch } from "vue";
import { useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { pickOpenFile } from "@/ipc/client";

import { readFile } from "../backend";
import { read, type Brought } from "../lib/bring";
import { discover, type Found } from "../lib/discover";
import { countRequests } from "../lib/model";
import { unfold } from "../state";
import { reachOf, useApi } from "../store";
import FoundRow from "./FoundRow.vue";

/** One place to put anything: what it is gets understood from what it says. */
const props = defineProps<{ start: string }>();
const emit = defineEmits<{ close: [] }>();
const api = useApi();
const router = useRouter();

const text = ref(props.start);
const from = ref("");
const got = shallowRef<Brought | null>(null);
const found = shallowRef<Found[] | null>(null);
const problem = ref("");
const looking = ref(false);
let turn = 0;
watch(
  text,
  (now) => {
    const mine = ++turn;
    got.value = found.value = null;
    problem.value = "";
    if (!now.trim()) return;
    window.setTimeout(async () => {
      if (mine !== turn) return;
      try {
        const read_ = await read(now, from.value);
        if (mine === turn) got.value = read_;
      } catch (e) {
        if (mine === turn) problem.value = (e as Error).message;
      }
    }, 250);
  },
  { immediate: true },
);

async function choose(): Promise<void> {
  const path = await pickOpenFile();
  if (!path) return;
  try {
    from.value = path;
    text.value = await readFile(path);
  } catch (e) {
    problem.value = (e as { message: string }).message;
  }
}
async function go(): Promise<void> {
  const what = got.value;
  if (!what) return;
  if (what.kind === "address") {
    looking.value = true;
    found.value = await discover(what.url, reachOf(null)).catch(() => []);
    looking.value = false;
    return;
  }
  if (what.kind === "environment") {
    const made = api.addEnvironment(what.environment.name, what.environment.variables);
    useToast().success(`${made.name} is the environment in use`);
  } else if (what.kind === "request") void router.push(`/api/r/${api.addRequest(null, what.request).id}`);
  else {
    const made = api.addCollection(what.collection, what.found?.spec ?? null);
    unfold(made.id, true);
    void router.push(`/api/c/${made.id}`);
  }
  emit("close");
}
const says = computed(() => {
  const g = got.value;
  if (!g) return "";
  if (g.kind === "address") return "An address: Cipi looks for the description of its API there.";
  if (g.kind === "environment") return `An environment of Postman, ${g.environment.name}, with ${g.environment.variables.length} variables.`;
  if (g.kind === "request") return `One request: ${g.request.method} ${g.request.url}`;
  return `${g.format}: ${g.collection.name}, ${countRequests(g.collection.items)} requests.`;
});
const left = computed(() => (got.value && "left" in got.value ? got.value.left : []));
</script>

<template>
  <DialogFrame open title="Import" @update:open="emit('close')">
    <p class="mb-3 text-[13.5px] text-muted-foreground">Paste an OpenAPI or Swagger file, a collection or environment of Postman, a curl command, or the address of a site.</p>
    <textarea v-model="text" class="h-44 w-full resize-none border border-input bg-background p-3 font-mono text-[12.5px] placeholder:text-faint focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" placeholder="https://api.example.com" aria-label="What to import" spellcheck="false" data-testid="bring-text" />
    <p v-if="problem" class="mt-2 text-[13px] text-destructive" role="alert">{{ problem }}</p>
    <p v-else-if="says && !found" class="mt-2 text-[13px] font-medium" data-testid="bring-says">{{ says }}</p>
    <p v-if="left.length" class="mt-1 text-[13px] text-warning">Left out: {{ left.join(", ") }}.</p>
    <p v-if="looking" class="mt-3 flex items-center gap-2 text-[13px] text-muted-foreground"><Spinner class="size-3.5" />Looking for its description…</p>
    <template v-if="found">
      <div v-if="found.length" class="mt-3 divide-y border"><FoundRow v-for="f in found" :key="f.from" :found="f" @click="emit('close')" /></div>
      <p v-else class="mt-2 text-[13px] text-muted-foreground">No description of an API was found at this address. If you know where it is, paste the whole address of the file or of its documentation.</p>
    </template>
    <template #footer-start><Button variant="ghost" size="sm" @click="choose"><FileUp />Open a file</Button></template>
    <template #footer>
      <Button variant="outline" @click="emit('close')">Cancel</Button>
      <Button :disabled="!got || looking" data-testid="bring-go" @click="go">{{ got?.kind === "address" ? "Look there" : "Import" }}</Button>
    </template>
  </DialogFrame>
</template>
