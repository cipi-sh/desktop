<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { Check, Download, FolderOpen, Globe, TriangleAlert } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";
import { useToast } from "@/composables/useToast";
import { link, pickDirectory, suggestSiteName } from "@/ipc/client";

import { gitCancel, gitClone, type Repository } from "../api";
import { completeAddress, nameOf } from "../lib/address";
import { problemOf, type Problem } from "../lib/problem";
import { percentIn, tidyPath } from "../lib/words";
import { useRepositories } from "../store";
import { followTask, newTask } from "../useRepo";
import Field from "./Field.vue";

/** Clones a repository, then offers to serve it as a local site. It can be
 *  closed while git works: the clone goes on and says when it is done. */
const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ "update:open": [boolean]; done: [Repository] }>();

const PARENT_KEY = "cipi.git.cloneInto";
const { repositories, include, refresh } = useRepositories();
const toast = useToast();

const url = ref("");
const name = ref("");
const named = ref(false);
const parent = ref(localStorage.getItem(PARENT_KEY) ?? "");
const progress = ref("");
const task = ref<string | null>(null);
const problem = ref<Problem | null>(null);
const cloned = ref<Repository | null>(null);
const site = ref("");
const linking = ref(false);
const linkProblem = ref<string | null>(null);

const address = computed(() => completeAddress(url.value));
const percent = computed(() => percentIn(progress.value));
const ready = computed(() => address.value !== "" && name.value.trim() !== "" && parent.value !== "");

watch(url, () => {
  if (!named.value) name.value = nameOf(url.value);
  problem.value = null;
});
watch(
  () => props.open,
  (now) => {
    if (!now || task.value) return;
    url.value = "";
    name.value = "";
    named.value = false;
    problem.value = null;
    cloned.value = null;
    site.value = "";
    linkProblem.value = null;
    if (!parent.value) parent.value = usualFolder();
  },
);

/** Where most repositories are already. */
function usualFolder(): string {
  const folders = (repositories.value ?? []).map((r) => r.root.slice(0, r.root.lastIndexOf("/")));
  const counts = new Map<string, number>();
  for (const folder of folders) counts.set(folder, (counts.get(folder) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

async function browse(): Promise<void> {
  const folder = await pickDirectory(parent.value || undefined).catch(() => null);
  if (folder !== null) parent.value = folder;
}

async function clone(): Promise<void> {
  if (!ready.value || task.value) return;
  problem.value = null;
  progress.value = "";
  const mine = newTask();
  task.value = mine;
  localStorage.setItem(PARENT_KEY, parent.value);
  const stop = followTask(mine, progress);
  try {
    const repository = await gitClone(address.value, parent.value, name.value.trim(), mine);
    include(repository);
    cloned.value = repository;
    site.value = (await suggestSiteName(repository.name).catch(() => null)) ?? repository.name;
    if (!props.open) {
      toast.success(`${repository.name} is cloned`, undefined, 10_000, { label: "Open it", run: () => emit("done", repository) });
    }
  } catch (e) {
    const found = problemOf(e);
    if (found.code !== "cancelled") {
      problem.value = found;
      if (!props.open) toast.error(`The clone of ${name.value} failed`, found.message);
    }
  } finally {
    stop();
    task.value = null;
  }
}

function openIt(): void {
  const repository = cloned.value;
  emit("update:open", false);
  if (repository) emit("done", repository);
}

async function addSite(): Promise<void> {
  const repository = cloned.value;
  if (!repository || !site.value.trim() || linking.value) return;
  linking.value = true;
  linkProblem.value = null;
  try {
    await link(site.value.trim(), repository.root);
    toast.success(`${repository.name} is a local site now`);
    void refresh();
    openIt();
  } catch (e) {
    linkProblem.value = problemOf(e).message;
  } finally {
    linking.value = false;
  }
}

const first = ref<InstanceType<typeof Input> | null>(null);
watch(
  () => props.open,
  (now) => now && void nextTick(() => first.value?.focus?.()),
);
</script>

<template>
  <DialogFrame :open="open" :title="cloned ? `${cloned.name} is cloned` : 'Clone a repository'" width="lg" @update:open="emit('update:open', $event)">
    <form v-if="cloned" id="git-site" class="space-y-4" @submit.prevent="addSite">
      <p class="flex items-start gap-2.5 text-[13px]">
        <Check class="mt-0.5 size-4 shrink-0 text-success" />
        <span>It is in <span class="font-mono text-[12px]">{{ tidyPath(cloned.root) }}</span>.</span>
      </p>
      <div class="border bg-muted/60 p-4">
        <p class="flex items-center gap-2 text-[13px] font-semibold"><Globe class="size-4 text-brand" /> Serve it as a local site?</p>
        <p class="mt-1 text-[12.5px] text-muted-foreground">Cipi gives it an address on this computer, with PHP and https.</p>
        <Field label="Name" class="mt-3"><Input v-model="site" class="bg-card font-mono" placeholder="shop" /></Field>
        <p v-if="linkProblem" class="mt-2 text-[12.5px] text-destructive" role="alert">{{ linkProblem }}</p>
      </div>
    </form>

    <form v-else id="git-clone" class="space-y-4" @submit.prevent="clone">
      <Field label="Address">
        <Input
          ref="first"
          v-model="url"
          class="font-mono text-[12.5px]"
          placeholder="git@github.com:acme/shop.git"
          :disabled="task !== null"
          data-testid="clone-url"
        />
        <template #hint>
          <template v-if="address && address !== url.trim()">From <span class="font-mono">{{ address }}</span></template>
          <template v-else>Any address git takes, or just acme/shop for GitHub.</template>
        </template>
      </Field>
      <div class="grid grid-cols-[minmax(0,1fr)_180px] gap-3">
        <div class="min-w-0">
          <p class="mb-1.5 text-[13px] font-medium">Into the folder</p>
          <button
            type="button"
            class="flex h-9 w-full items-center gap-2 border border-input bg-background px-3 text-left disabled:opacity-50"
            :disabled="task !== null"
            data-testid="clone-parent"
            @click="browse"
          >
            <FolderOpen class="size-4 shrink-0 text-muted-foreground" />
            <span class="min-w-0 truncate font-mono text-[12.5px] font-normal" :class="!parent && 'text-faint'">{{ parent ? tidyPath(parent) : "Choose a folder" }}</span>
          </button>
        </div>
        <Field label="As">
          <Input v-model="name" class="font-mono text-[12.5px]" :disabled="task !== null" @input="named = true" />
        </Field>
      </div>
      <div v-if="task" class="space-y-2" role="status">
        <div class="h-1.5 bg-muted">
          <div class="h-full bg-live transition-[width]" :class="percent === null && 'animate-pulse'" :style="{ width: `${percent ?? 100}%` }" />
        </div>
        <p class="truncate font-mono text-[11.5px] text-muted-foreground">{{ progress || "Asking the server…" }}</p>
      </div>
      <div v-else-if="problem" class="border border-destructive/40 bg-destructive/10 p-3 text-[13px]" role="alert">
        <p class="flex gap-2"><TriangleAlert class="mt-0.5 size-4 shrink-0 text-destructive" /> {{ problem.message }}</p>
        <pre v-if="problem.detail" class="selectable mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap font-mono text-[11.5px] text-muted-foreground">{{ problem.detail }}</pre>
      </div>
    </form>

    <template #footer-start><span v-if="task">You can close this window. The clone goes on.</span></template>
    <template #footer>
      <template v-if="cloned">
        <Button variant="outline" @click="openIt">Not now</Button>
        <Button type="submit" form="git-site" :disabled="!site.trim() || linking"><Globe /> Add as local site</Button>
      </template>
      <template v-else>
        <Button v-if="task" variant="outline" @click="gitCancel(task)">Stop</Button>
        <Button v-else variant="outline" @click="emit('update:open', false)">Cancel</Button>
        <Button type="submit" form="git-clone" :disabled="!ready || task !== null"><Download /> {{ problem ? "Try again" : "Clone" }}</Button>
      </template>
    </template>
  </DialogFrame>
</template>
