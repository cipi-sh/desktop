<script setup lang="ts">
import { Copy, Ellipsis, Files, Pencil, Star, Trash2, X } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/composables/useToast";
import type { IpcError } from "@/ipc/client";
import { copyWithToast, toastOnError } from "@/lib/toastActions";
import { cn, humaniseAgo } from "@/lib/utils";

import { vaultDuplicateItem, vaultRestoreItems, vaultSetFavorite, vaultTrashItems, type ItemSummary } from "../api";
import { useVault } from "../useVault";
import { dbCopyLink, dbLink, dbSsh, dbTestSaved, type Report } from "./api";
import { ask } from "./ask";
import EngineMark from "./EngineMark.vue";
import { ENGINES } from "./engines";
import EnvironmentMark from "./EnvironmentMark.vue";
import { openDatabase } from "./open";
import TestReport from "./TestReport.vue";
import { disconnect, openWorkspaces } from "./workspace";

/** A saved connection: open it, try it, and what is known of it. */
const props = defineProps<{ item: ItemSummary }>();
const emit = defineEmits<{ edit: []; select: [id: string] }>();
const router = useRouter();
const toast = useToast();
const { items, projects } = useVault();

const isOpen = computed(() => openWorkspaces.value.some((w) => w.id === props.item.id && w.state === "open"));
const report = ref<Report | null>(null);
const testing = ref(false);
const sshId = ref<string | null>(null);
let run = 0;
watch(
  () => [props.item.id, props.item.updated_at],
  () => {
    run += 1;
    report.value = null;
    testing.value = false;
  },
);
async function test(item: ItemSummary): Promise<void> {
  run += 1;
  const mine = run;
  testing.value = true;
  report.value = null;
  try {
    const [found, ssh] = await Promise.all([dbTestSaved(item.id), dbSsh(item.id)]);
    if (mine !== run) return;
    sshId.value = ssh;
    report.value = found;
  } catch (e) {
    if (mine === run) toast.error("Couldn't test the connection", (e as IpcError).message);
  } finally {
    if (mine === run) testing.value = false;
  }
}
async function copyLink(item: ItemSummary, withPassword: boolean): Promise<void> {
  try {
    if (!withPassword) {
      await copyWithToast(await dbLink(item.id), { title: "Copied the link", detail: "Without the password." });
      return;
    }
    const seconds = await dbCopyLink(item.id);
    toast.success("Copied the link with the password", seconds ? `It leaves the clipboard in ${seconds} seconds.` : undefined);
  } catch (e) {
    toast.error("Couldn't copy the link", (e as IpcError).message);
  }
}
async function duplicate(item: ItemSummary): Promise<void> {
  await toastOnError("Couldn't duplicate the connection", async () => {
    emit("select", await vaultDuplicateItem(item.id));
  });
}
async function remove(item: ItemSummary): Promise<void> {
  const yes = await ask({
    title: `Move ${item.name} to the trash?`,
    body: "Only the connection goes, not the database. It can be restored from the vault's trash.",
    confirmLabel: "Move to the trash",
    tone: "danger",
  });
  if (!yes) return;
  await toastOnError("Couldn't move it to the trash", async () => {
    const ws = openWorkspaces.value.find((w) => w.id === item.id);
    if (ws) await disconnect(ws);
    await vaultTrashItems([item.id]);
    emit("select", "");
    toast.success(`Moved ${item.name} to the trash`, undefined, 6000, { label: "Undo", run: () => void vaultRestoreItems([item.id]) });
  });
}
const facts = computed(() => {
  const i = props.item;
  return [
    ["Engine", i.engine ? ENGINES[i.engine].label : ""],
    [i.engine === "sqlite" ? "File" : "Address", i.detail],
    ["Through", i.via ? (items.value.find((other) => other.id === i.via)?.name ?? "An SSH server that is gone") : ""],
    ["Project", projects.value.find((p) => p.id === i.project_id)?.name ?? ""],
    ["Folder", i.folder],
    ["Tags", i.tags.join(", ")],
    ["Last opened", i.last_used_at ? humaniseAgo(i.last_used_at) : "Never"],
  ].filter(([, v]) => v) as [string, string][];
});
const TOOL = "h-[34px] gap-1.5 px-3 text-[13px] font-semibold";
</script>

<template>
  <div class="mx-auto max-w-[720px] px-8 py-8">
    <div class="flex items-start gap-4">
      <EngineMark :engine="item.engine ?? 'mysql'" class="size-11 text-[15px]" />
      <div class="min-w-0 flex-1">
        <h2 class="selectable break-words font-display text-[22px] font-bold leading-tight tracking-tight">{{ item.name }}</h2>
        <div class="mt-1.5 flex items-center gap-2.5 text-[13px] text-muted-foreground">
          <EnvironmentMark :environment="item.environment" />
          <span>{{ item.engine ? ENGINES[item.engine].label : "" }}</span>
        </div>
      </div>
      <Button variant="ghost" class="size-8 p-0" :title="item.favorite ? 'Remove from favourites' : 'Add to favourites'" :aria-label="item.favorite ? 'Remove from favourites' : 'Add to favourites'" :aria-pressed="item.favorite" @click="vaultSetFavorite(item.id, !item.favorite)">
        <Star :class="item.favorite && 'fill-current text-brand'" />
      </Button>
      <Button variant="ghost" class="size-8 p-0" title="Close" aria-label="Close" @click="emit('select', '')"><X /></Button>
    </div>
    <div class="mt-5 flex flex-wrap items-center gap-2">
      <Button :class="TOOL" @click="openDatabase({ itemId: item.id })">{{ isOpen ? "Go to it" : "Open" }}</Button>
      <Button variant="outline" :class="TOOL" :disabled="testing" @click="test(item)">Test connection</Button>
      <Button variant="outline" :class="TOOL" @click="emit('edit')"><Pencil /> Edit</Button>
      <DropdownMenu>
        <DropdownMenuTrigger as-child><Button variant="outline" class="size-[34px] p-0" aria-label="More" title="More"><Ellipsis /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="min-w-[220px]">
          <DropdownMenuItem @select="copyLink(item, false)"><Copy class="size-3.5" /> Copy the link</DropdownMenuItem>
          <DropdownMenuItem v-if="item.engine !== 'sqlite'" @select="copyLink(item, true)"><Copy class="size-3.5" /> Copy it with the password</DropdownMenuItem>
          <DropdownMenuItem @select="duplicate(item)"><Files class="size-3.5" /> Duplicate</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem class="text-destructive" @select="remove(item)"><Trash2 class="size-3.5" /> Move to the trash</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <TestReport v-if="testing || report" class="mt-5" :report="report" :busy="testing" :sqlite="item.engine === 'sqlite'" :ssh-id="sshId" @go-to-ssh="router.push" />
    <dl class="mt-6 border">
      <div v-for="[label, value] in facts" :key="label" class="grid min-h-10 grid-cols-[130px_minmax(0,1fr)] items-center gap-3 border-b px-4 py-2 text-[13px] last:border-b-0">
        <dt class="text-muted-foreground">{{ label }}</dt>
        <dd :class="cn('selectable break-words', (label === 'Address' || label === 'File') && 'font-mono text-[12.5px]')">{{ value }}</dd>
      </div>
    </dl>
  </div>
</template>
