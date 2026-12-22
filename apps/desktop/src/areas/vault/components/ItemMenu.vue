<script setup lang="ts">
import { AtSign, Copy, Ellipsis, FolderInput, FolderOpen, KeyRound, Timer, Trash2 } from "lucide-vue-next";
import { computed, type Component } from "vue";
import { useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import type { Chord } from "@/lib/shortcuts/chord";
import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";

import { copyCode, copyField, mainField } from "../actions";
import { vaultDuplicateItem, type ItemSummary } from "../api";
import { codeName } from "../codes";
import { CODE, SECRET, USERNAME } from "../itemKeys";
import { useVault } from "../useVault";

/** What else can be done with an item, with the keys that do the same. */
const props = defineProps<{ item: ItemSummary }>();
const emit = defineEmits<{ move: []; trash: [] }>();

const router = useRouter();
const { refresh } = useVault();
const keys = (chord: Chord): string => formatChord(chord, isMac());

const copies = computed(() => {
  const { id, kind, detail, codes } = props.item;
  const main = mainField(kind);
  const out: { label: string; icon: Component; keys: string; run: () => void }[] = [];
  if (kind === "login" && detail) {
    out.push({ label: "Copy username", icon: AtSign, keys: keys(USERNAME), run: () => void copyField(id, "username") });
  }
  if (main) {
    out.push({
      label: `Copy ${main.label.toLowerCase()}`,
      icon: KeyRound,
      keys: keys(SECRET),
      run: () => void copyField(id, main.key, main.label),
    });
  }
  codes.forEach((label, at) => {
    const name = codeName(codes, at);
    out.push({
      label: label ? `Copy code: ${label}` : `Copy ${name.toLowerCase()}`,
      icon: Timer,
      keys: at === 0 ? keys(CODE) : "",
      run: () => void copyCode(id, at, name),
    });
  });
  return out;
});

async function duplicate(): Promise<void> {
  try {
    const id = await vaultDuplicateItem(props.item.id);
    await refresh();
    await router.push({ path: "/vault", query: { item: id, edit: "1" } });
  } catch (e) {
    useToast().error("Couldn't duplicate the item", (e as IpcError).message);
  }
}
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button variant="outline" size="icon" class="size-8" aria-label="More actions"><Ellipsis /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="w-64">
      <template v-if="copies.length">
        <DropdownMenuItem v-for="copy in copies" :key="copy.label" @select="copy.run">
          <component :is="copy.icon" class="size-4 text-muted-foreground" /> {{ copy.label }}
          <kbd class="ml-auto font-sans text-xs text-faint">{{ copy.keys }}</kbd>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
      </template>
      <DropdownMenuItem @select="emit('move')">
        <FolderInput class="size-4 text-muted-foreground" /> Move to…
        <kbd class="ml-auto font-sans text-xs text-faint">M</kbd>
      </DropdownMenuItem>
      <DropdownMenuItem @select="duplicate">
        <Copy class="size-4 text-muted-foreground" /> Duplicate
      </DropdownMenuItem>
      <DropdownMenuItem v-if="item.project_id" @select="router.push(`/vault/projects/${item.project_id}`)">
        <FolderOpen class="size-4 text-muted-foreground" /> Show its project
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem class="text-destructive focus:text-destructive" @select="emit('trash')">
        <Trash2 class="size-4" /> Move to the trash
        <kbd class="ml-auto font-sans text-xs text-faint">⌫</kbd>
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
