<script setup lang="ts">
import {
  ArrowDown,
  Copy,
  CopyPlus,
  Ellipsis,
  FolderTree,
  KeyRound,
  Monitor,
  Pencil,
  Plus,
  Server,
  SquareTerminal,
  Star,
  Trash2,
  Waypoints,
  X,
} from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import { vaultDuplicateItem, vaultSetFavorite, vaultTrashItems } from "@/areas/vault/api";
import { useVault } from "@/areas/vault/useVault";
import Button from "@/components/ui/Button.vue";
import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CARD, INSPECTOR_TOOL } from "@/components/ui/styles";
import { copyWithToast, toastOnError } from "@/lib/toastActions";
import { cn, humaniseAgo } from "@/lib/utils";

import type { Snippet } from "../api";
import { address, algorithmLabel, METHOD_LABELS, plural, sshCommand } from "../lib";
import { openSsh, sessionPath } from "../open";
import { condition, useSessions } from "../sessions";
import { useSsh, type Connection } from "../useSsh";
import EnvironmentMark from "./EnvironmentMark.vue";
import SnippetEditor from "./SnippetEditor.vue";

/** A saved connection: what to do with it, how it gets there, its snippets. */
const props = defineProps<{ connection: Connection; closable?: boolean }>();
const emit = defineEmits<{ close: []; edit: []; select: [string] }>();

const ssh = useSsh();
const vault = useVault();
const { sessions } = useSessions();

const open = computed(() => sessions.value.filter((s) => s.itemId === props.connection.id));

/** The servers on the way, the first one first. */
const way = computed(() => {
  const hops: Connection[] = [];
  let at = ssh.connection(props.connection.jump_id);
  while (at && hops.length < 8 && !hops.some((h) => h.id === at?.id)) {
    hops.unshift(at);
    at = ssh.connection(at.jump_id);
  }
  return hops;
});
const missingJump = computed(() => props.connection.jump_id !== null && way.value.length === 0);
const command = computed(() => sshCommand(props.connection, way.value));
const user = computed(() => props.connection.username || ssh.book.value?.local_user || "");
const key = computed(() => ssh.keys.value.find((k) => k.id === props.connection.key_id));
const hostKeys = computed(() =>
  ssh.knownHosts.value.filter((h) => h.host === props.connection.host && h.port === props.connection.port),
);
const snippets = computed(() => ssh.snippets.value.filter((s) => s.connection_id === props.connection.id));
const editing = ref<string | null>(null);
const trashing = ref(false);
watch(
  () => props.connection.id,
  () => (editing.value = null),
);
const blank = computed<Snippet>(() => ({
  id: "",
  connection_id: props.connection.id,
  name: "",
  command: "",
  updated_at: 0,
}));

async function duplicate(): Promise<void> {
  await toastOnError("Couldn't duplicate the connection", async () => {
    const id = await vaultDuplicateItem(props.connection.id);
    await vault.refresh();
    emit("select", id);
  });
}
const favourite = (): Promise<boolean> =>
  toastOnError("Couldn't change the favourite", async () => {
    await vaultSetFavorite(props.connection.id, !props.connection.favorite);
    await vault.refresh();
  });
async function trash(): Promise<void> {
  await toastOnError("Couldn't move it to the trash", async () => {
    await vaultTrashItems([props.connection.id]);
    await vault.refresh();
    emit("close");
  });
}
</script>

<template>
  <div class="flex flex-1 flex-col px-7 pb-8 pt-7" data-testid="ssh-detail">
    <div class="flex items-start gap-3">
      <div class="min-w-0 flex-1">
        <h2 class="truncate font-display text-[22px] font-bold leading-tight tracking-[-0.3px]">
          {{ connection.name }}
        </h2>
        <p class="mt-1.5 flex min-w-0 items-center gap-2 text-xs">
          <span class="selectable truncate font-mono text-muted-foreground">{{ address(connection) }}</span>
        </p>
      </div>
      <EnvironmentMark :environment="connection.environment" class="mt-1.5" />
      <Button v-if="closable" variant="outline" size="icon" class="size-8 shrink-0" aria-label="Close" @click="emit('close')">
        <X />
      </Button>
    </div>

    <div class="mt-5 flex flex-wrap items-center gap-2">
      <Button :class="INSPECTOR_TOOL" @click="openSsh({ itemId: connection.id })">
        <SquareTerminal /> Open terminal
      </Button>
      <Button variant="outline" :class="INSPECTOR_TOOL" @click="openSsh({ itemId: connection.id, view: 'files' })">
        <FolderTree /> Browse files
      </Button>
      <Button variant="outline" :class="INSPECTOR_TOOL" @click="emit('edit')"><Pencil /> Edit</Button>
      <Button
        variant="outline"
        size="icon"
        :class="cn('size-[34px]', connection.favorite && 'border-brand/50 bg-selected text-brand hover:bg-selected hover:text-brand')"
        :aria-pressed="connection.favorite"
        :aria-label="connection.favorite ? 'Remove from favourites' : 'Add to favourites'"
        :title="connection.favorite ? 'Remove from favourites' : 'Add to favourites'"
        @click="favourite"
      >
        <Star :class="connection.favorite ? 'fill-current' : ''" />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <Button variant="outline" size="icon" class="size-[34px]" aria-label="More" title="More"><Ellipsis /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-56">
          <DropdownMenuItem v-if="open.length" @select="openSsh({ itemId: connection.id, another: true })">
            <Plus class="size-4" /> Open another tab
          </DropdownMenuItem>
          <DropdownMenuItem @select="copyWithToast(command, { title: 'Copied the ssh command', detail: command })">
            <Copy class="size-4" /> Copy ssh command
          </DropdownMenuItem>
          <DropdownMenuItem @select="duplicate"><CopyPlus class="size-4" /> Duplicate</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem class="text-destructive" @select="trashing = true">
            <Trash2 class="size-4" /> Move to the trash
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>

    <ul v-if="open.length" class="mt-4 border bg-card" aria-label="Open tabs">
      <li v-for="s in open" :key="s.key" class="border-b last:border-b-0">
        <RouterLink
          :to="sessionPath(s.key)"
          class="flex items-center gap-2.5 px-3.5 py-2.5 text-[13px] hover:bg-accent/60"
        >
          <span
            :class="cn('size-2', condition(s).square)"
            aria-hidden="true"
          />
          <span class="font-medium">
            {{ condition(s).word }}
          </span>
          <span class="text-muted-foreground">
            {{ s.view === "files" ? "files" : plural(Math.max(1, s.columns.flat().length), "terminal") }}
          </span>
          <span class="ml-auto text-xs font-medium text-brand">Go to the tab</span>
        </RouterLink>
      </li>
    </ul>

    <section class="mt-6">
      <h3 class="eyebrow">How it gets there</h3>
      <ol :class="cn(CARD, 'mt-2 px-4 py-3 text-[13px]')">
        <li class="flex items-center gap-3 py-1">
          <Monitor class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>This computer</span>
        </li>
        <li v-if="missingJump" class="py-1">
          <ArrowDown class="mb-2 size-4 text-faint" aria-hidden="true" />
          <span class="flex items-center gap-3 text-destructive">
            <Waypoints class="size-4 shrink-0" aria-hidden="true" />
            The server to go through is not in the vault any more. Edit the connection to choose another.
          </span>
        </li>
        <li v-for="hop in way" :key="hop.id" class="py-1">
          <ArrowDown class="mb-2 size-4 text-faint" aria-hidden="true" />
          <span class="flex items-center gap-3">
            <Waypoints class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <button type="button" class="truncate hover:text-brand hover:underline" @click="emit('select', hop.id)">
              {{ hop.name }}
            </button>
            <span class="truncate font-mono text-xs text-muted-foreground">{{ address(hop) }}</span>
          </span>
        </li>
        <li class="py-1">
          <ArrowDown class="mb-2 size-4 text-faint" aria-hidden="true" />
          <span class="flex items-center gap-3">
            <Server class="size-4 shrink-0 text-brand" aria-hidden="true" />
            <span class="truncate font-mono font-medium">
              {{ connection.host }}<span class="font-normal text-muted-foreground">:{{ connection.port }}</span>
            </span>
          </span>
        </li>
      </ol>
    </section>

    <section class="mt-6">
      <h3 class="eyebrow">Details</h3>
      <dl :class="cn(CARD, 'mt-2 divide-y text-[13px]')">
        <div class="flex gap-4 px-4 py-2.5">
          <dt class="w-32 shrink-0 text-muted-foreground">User</dt>
          <dd class="selectable min-w-0 truncate font-mono">
            {{ user }}<span v-if="!connection.username" class="font-sans text-muted-foreground"> (yours)</span>
          </dd>
        </div>
        <div class="flex gap-4 px-4 py-2.5">
          <dt class="w-32 shrink-0 text-muted-foreground">Signs in with</dt>
          <dd class="min-w-0">
            <RouterLink v-if="key" :to="`/vault/ssh/keys/${key.id}`" class="flex items-center gap-1.5 hover:text-brand">
              <KeyRound class="size-3.5 text-muted-foreground" aria-hidden="true" /> {{ key.name }}
            </RouterLink>
            <span v-else-if="connection.method === 'key'" class="text-destructive">
              A key that is not in the vault any more
            </span>
            <span v-else-if="connection.method === 'key_file'" class="selectable font-mono">{{ connection.key_path }}</span>
            <template v-else>{{ METHOD_LABELS[connection.method] }}</template>
          </dd>
        </div>
        <div class="flex gap-4 px-4 py-2.5">
          <dt class="w-32 shrink-0 text-muted-foreground">Host key</dt>
          <dd class="min-w-0">
            <p v-for="h in hostKeys" :key="h.fingerprint" class="min-w-0">
              {{ algorithmLabel(h.algorithm) }}
              <span class="selectable block break-all font-mono text-xs text-muted-foreground">{{ h.fingerprint }}</span>
            </p>
            <span v-if="!hostKeys.length" class="text-muted-foreground">Checked the first time you connect</span>
          </dd>
        </div>
        <div v-if="connection.directory" class="flex gap-4 px-4 py-2.5">
          <dt class="w-32 shrink-0 text-muted-foreground">Start folder</dt>
          <dd class="selectable min-w-0 break-all font-mono">{{ connection.directory }}</dd>
        </div>
        <div v-if="connection.startup_command" class="flex gap-4 px-4 py-2.5">
          <dt class="w-32 shrink-0 text-muted-foreground">Runs first</dt>
          <dd class="selectable min-w-0 break-all font-mono">{{ connection.startup_command }}</dd>
        </div>
        <div class="flex gap-4 px-4 py-2.5">
          <dt class="w-32 shrink-0 text-muted-foreground">Last used</dt>
          <dd>{{ connection.last_used_at ? humaniseAgo(connection.last_used_at) : "Never" }}</dd>
        </div>
      </dl>
    </section>

    <section class="mt-6">
      <div class="flex items-center gap-2">
        <h3 class="eyebrow flex-1">Snippets for this server</h3>
        <Button variant="ghost" size="sm" class="h-6 px-2" @click="editing = ''"><Plus class="!size-3.5" /> Add</Button>
      </div>
      <div class="mt-2 space-y-2">
        <SnippetEditor v-if="editing === ''" :snippet="blank" :connection="connection" @done="editing = null" />
        <p
          v-if="!snippets.length && editing === null"
          class="border border-dashed px-4 py-3 text-[13px] text-muted-foreground"
        >
          Commands you run often on this server, one click away in its terminal.
        </p>
        <ul v-if="snippets.length" :class="CARD">
          <li v-for="s in snippets" :key="s.id" class="border-b last:border-b-0">
            <SnippetEditor v-if="editing === s.id" :snippet="s" :connection="connection" @done="editing = null" />
            <button
              v-else
              type="button"
              class="block w-full px-4 py-2.5 text-left hover:bg-accent/60"
              title="Edit"
              @click="editing = s.id"
            >
              <span class="block truncate text-[13px] font-medium">{{ s.name }}</span>
              <span class="block truncate font-mono text-xs text-muted-foreground">{{ s.command }}</span>
            </button>
          </li>
        </ul>
      </div>
    </section>

    <ConfirmDialog
      v-model:open="trashing"
      :title="`Move ${connection.name} to the trash?`"
      confirm-label="Move to the trash"
      tone="danger"
      :icon="Trash2"
      @confirm="trash"
    >
      You can take it back from the vault's trash. Its open tabs stay open.
    </ConfirmDialog>
  </div>
</template>
