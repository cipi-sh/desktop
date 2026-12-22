<script setup lang="ts">
import { Download, FolderInput, RotateCcw, Star, Tag, Trash2, X } from "lucide-vue-next";
import { computed, ref } from "vue";
import { useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";

import { vaultRestoreItems, vaultSetFavorite, vaultTagItems, type ItemSummary } from "../api";
import { plural, tagsOf } from "../lists";
import { chooseForExport } from "../transfer";
import { useVault } from "../useVault";
import KindTile from "./KindTile.vue";
import { PANE_BAR, PANE_BODY } from "./pane";
import SuggestInput from "./SuggestInput.vue";

/** Several items at once, in place of the detail of one. */
const props = defineProps<{ items: readonly ItemSummary[]; trashed: boolean }>();
const emit = defineEmits<{ clear: []; move: []; trash: []; purge: [] }>();

const router = useRouter();
const toast = useToast();
const { items: all, refresh } = useVault();
const ids = computed(() => props.items.map((i) => i.id));
const tag = ref("");
const tags = computed(() => tagsOf(all.value));
const allFavourites = computed(() => props.items.every((i) => i.favorite));

async function run(failure: string, action: () => Promise<unknown>, success: string): Promise<void> {
  try {
    await action();
    await refresh();
    toast.success(success);
  } catch (e) {
    toast.error(failure, (e as IpcError).message);
  }
}

async function addTag(): Promise<void> {
  const added = tag.value.trim();
  if (!added) return;
  tag.value = "";
  await run("Couldn't add the tag", () => vaultTagItems(ids.value, added), `${plural(ids.value.length, "item")} tagged ${added}`);
}

const favourite = (): Promise<void> => {
  const to = !allFavourites.value;
  return run(
    "Couldn't change the favourites",
    async () => {
      for (const item of props.items) if (item.favorite !== to) await vaultSetFavorite(item.id, to);
    },
    to ? "Added to favourites" : "Removed from favourites",
  );
};

async function restore(): Promise<void> {
  const count = ids.value.length;
  await run("Couldn't put them back", () => vaultRestoreItems(ids.value), `${plural(count, "item")} put back`);
  emit("clear");
}

function exportThem(): void {
  chooseForExport(ids.value);
  void router.push("/vault/transfer");
}

const SHOWN = 8;
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="bulk-panel">
    <div :class="PANE_BAR">
      <p class="min-w-0 flex-1 text-[13px] font-semibold">{{ plural(items.length, "item") }} selected</p>
      <Button variant="ghost" size="sm" title="Esc" @click="emit('clear')"><X /> Clear</Button>
    </div>
    <div class="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
      <div :class="PANE_BODY" class="space-y-6">
        <ul class="border bg-card">
          <li v-for="item in items.slice(0, SHOWN)" :key="item.id" class="flex h-11 items-center gap-3 border-b px-2.5 last:border-b-0">
            <KindTile :kind="item.kind" size="sm" />
            <span class="min-w-0 truncate text-[13.5px] font-medium">{{ item.name }}</span>
            <span class="ml-auto min-w-0 truncate font-mono text-xs text-muted-foreground">{{ item.detail }}</span>
          </li>
          <li v-if="items.length > SHOWN" class="flex h-9 items-center px-3.5 text-xs text-muted-foreground">
            and {{ items.length - SHOWN }} more
          </li>
        </ul>

        <div v-if="trashed" class="flex flex-wrap gap-2">
          <Button variant="outline" @click="restore"><RotateCcw /> Put back</Button>
          <Button variant="outline" class="text-destructive hover:bg-destructive/10 hover:text-destructive" @click="emit('purge')"
            ><Trash2 /> Delete for good</Button
          >
        </div>
        <template v-else>
          <div class="flex flex-wrap gap-2">
            <Button variant="outline" data-testid="bulk-move" @click="emit('move')"><FolderInput /> Move to…</Button>
            <Button variant="outline" @click="favourite"
              ><Star /> {{ allFavourites ? "Remove from favourites" : "Add to favourites" }}</Button
            >
            <Button variant="outline" @click="exportThem"><Download /> Export…</Button>
            <Button
              variant="outline"
              class="text-destructive hover:bg-destructive/10 hover:text-destructive"
              data-testid="bulk-trash"
              @click="emit('trash')"
              ><Trash2 /> Move to the trash</Button
            >
          </div>
          <form class="flex max-w-[360px] gap-2" @submit.prevent="addTag">
            <SuggestInput v-model="tag" class="min-w-0" :options="tags" placeholder="Add a tag to all of them" @pick="addTag" />
            <Button type="submit" variant="outline" :disabled="!tag.trim()"><Tag /> Tag</Button>
          </form>
        </template>
      </div>
    </div>
  </div>
</template>
