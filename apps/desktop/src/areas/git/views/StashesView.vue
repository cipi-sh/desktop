<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { Archive, ArchiveRestore, Trash2 } from "lucide-vue-next";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import { humaniseAgo } from "@/lib/utils";

import { gitStashes, gitStashFiles, type CommitFile, type Stash } from "../api";
import FilesChanged from "../components/FilesChanged.vue";
import { problemOf } from "../lib/problem";
import { many } from "../lib/words";
import type { Repo } from "../useRepo";

/** Changes put aside: what is in each, and the way back. */
const props = defineProps<{ repo: Repo }>();

const stashes = shallowRef<Stash[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);
const chosen = ref<string | null>(null);
const files = shallowRef<CommitFile[] | null>(null);
const filesError = ref<string | null>(null);
const message = ref("");
const dropping = ref(false);

const stash = computed(() => stashes.value.find((s) => s.hash === chosen.value) ?? null);
const changes = computed(() => props.repo.snapshot.value?.status.files.length ?? 0);
const busy = computed(() => props.repo.busy.value !== null);
const title = (s: Stash): string => s.message || "Changes without a name";

let latest = 0;
async function load(): Promise<void> {
  const mine = ++latest;
  try {
    const found = await gitStashes(props.repo.id);
    if (mine !== latest) return;
    stashes.value = found;
    if (!found.some((s) => s.hash === chosen.value)) chosen.value = found[0]?.hash ?? null;
    error.value = null;
  } catch (e) {
    if (mine === latest) error.value = problemOf(e).message;
  } finally {
    if (mine === latest) loading.value = false;
  }
}
watch(props.repo.snapshot, () => void load(), { immediate: true });

async function read(): Promise<void> {
  const hash = chosen.value;
  files.value = null;
  filesError.value = null;
  if (!hash) return;
  try {
    const found = await gitStashFiles(props.repo.id, hash);
    if (hash === chosen.value) files.value = found;
  } catch (e) {
    if (hash === chosen.value) filesError.value = problemOf(e).message;
  }
}
watch(chosen, () => void read());

async function save(): Promise<void> {
  if (await props.repo.act({ do: "stash", message: message.value.trim() })) message.value = "";
}
</script>

<template>
  <AsyncState :loading="loading" :error="error" pad="flex-1" @retry="load">
    <EmptyState
      v-if="!stashes.length"
      page
      :icon="Archive"
      title="Nothing put aside"
      description="A stash keeps changes for later and gives you a clean folder, for example to look at another branch."
    >
      <form v-if="changes" class="flex w-[380px] max-w-full gap-2" @submit.prevent="save">
        <input
          v-model="message"
          class="h-9 min-w-0 flex-1 border bg-card px-3 text-[13px] placeholder:text-faint"
          placeholder="What it is, for example: half of the cart"
          aria-label="Name of the stash"
        />
        <Button type="submit" :disabled="busy"><Archive /> Stash {{ many(changes, "file") }}</Button>
      </form>
      <p v-else class="text-[13px] text-muted-foreground">There are no changes to stash now.</p>
    </EmptyState>

    <div v-else class="flex min-h-0 flex-1">
      <div class="flex w-[280px] shrink-0 flex-col border-r bg-card lg:w-[340px]">
        <ul class="scrollbar-slim min-h-0 flex-1 overflow-y-auto py-2" aria-label="Stashes">
          <li v-for="s in stashes" :key="s.hash">
            <button
              type="button"
              class="block w-full border-l-[3px] py-2 pl-[13px] pr-3 text-left focus-visible:outline-offset-[-2px]"
              :class="s.hash === chosen ? 'border-live bg-selected' : 'border-transparent hover:bg-secondary'"
              :aria-current="s.hash === chosen"
              @click="chosen = s.hash"
            >
              <span class="block truncate text-[13px] font-medium" :title="title(s)">{{ title(s) }}</span>
              <span class="mt-0.5 block truncate text-[11.5px] text-muted-foreground">
                {{ humaniseAgo(s.date) }}<template v-if="s.branch"> on <span class="font-mono text-[11px]">{{ s.branch }}</span></template>
              </span>
            </button>
          </li>
        </ul>
        <form v-if="changes" class="shrink-0 border-t p-3" @submit.prevent="save">
          <input
            v-model="message"
            class="h-8 w-full border bg-background px-2.5 text-[12.5px] placeholder:text-faint"
            placeholder="Name for a new stash"
            aria-label="Name of the stash"
          />
          <Button type="submit" variant="outline" size="sm" class="mt-2 w-full" :disabled="busy">
            <Archive /> Stash {{ many(changes, "changed file") }}
          </Button>
        </form>
      </div>

      <section v-if="stash" class="min-h-0 min-w-0 flex-1 overflow-y-auto bg-card" :aria-label="title(stash)">
        <header class="flex flex-wrap items-start gap-3 border-b px-6 py-5">
          <div class="min-w-0 flex-1 basis-[240px]">
            <h3 class="font-display text-[18px] font-bold leading-snug tracking-tight [overflow-wrap:anywhere]">{{ title(stash) }}</h3>
            <p class="mt-1 text-[12.5px] text-muted-foreground">
              Put aside {{ humaniseAgo(stash.date) }}<template v-if="stash.branch"> on <span class="font-mono text-[12px]">{{ stash.branch }}</span></template>
            </p>
          </div>
          <Button variant="outline" size="sm" :disabled="busy" @click="dropping = true"><Trash2 /> Delete</Button>
          <Button variant="outline" size="sm" :disabled="busy" title="The stash stays in the list" @click="repo.act({ do: 'stash_apply', hash: stash.hash })">
            Bring back a copy
          </Button>
          <Button size="sm" :disabled="busy" @click="repo.act({ do: 'stash_apply', hash: stash.hash, drop: true })">
            <ArchiveRestore /> Bring back
          </Button>
        </header>
        <AsyncState :loading="!files && !filesError" :error="filesError" @retry="read">
          <FilesChanged v-if="files" :repo="repo.id" :target="{ of: 'stash', hash: stash.hash }" :files="files" />
        </AsyncState>
      </section>
    </div>
  </AsyncState>

  <ConfirmDialog
    v-model:open="dropping"
    :title="`Delete “${stash ? title(stash) : ''}”?`"
    confirm-label="Delete the stash"
    tone="danger"
    :icon="Trash2"
    @confirm="stash && repo.act({ do: 'stash_drop', hash: stash.hash })"
  >
    The {{ many(files?.length ?? 0, "changed file") }} in it are lost. This cannot be undone.
  </ConfirmDialog>
</template>
