<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import { pickOpenFile } from "@/ipc/client";

import type { Environment, SshAuth } from "../api";
import type { LinkItem, LinkPreview } from "../cipiLink";
import EngineMark from "../db/EngineMark.vue";
import { onDay } from "../lists";
import { sshWaysIn, type WaysIn } from "../ssh/api";
import { ENVIRONMENTS } from "../ssh/lib";
import { useVault } from "../useVault";
import EditorField from "./EditorField.vue";
import KindTile from "./KindTile.vue";

/** What is in a Cipi link and what it does to the vault, before it does it. */
const props = defineProps<{ preview: LinkPreview; signIn: Record<string, SshAuth> }>();
const emit = defineEmits<{ choose: [string, boolean]; signIn: [string, SshAuth] }>();
const project = defineModel<string | null>("project", { required: true });
const environment = defineModel<Environment>("environment", { required: true });

const { items, projects } = useVault();

const adds = computed(() => props.preview.items.some((i) => i.action === "add"));
const projectOptions = computed(() => [{ value: "", label: "No project" }, ...projects.value.map((p) => ({ value: p.id, label: p.name }))]);

const CHANGES = { password: "new password", sign_in: "signs in with a password", port: "new port" } as const;
function verdict(item: LinkItem): { text: string; tone: string } {
  if (item.needs) return { text: `Needs ${item.needs}`, tone: "text-muted-foreground" };
  if (item.action === "nothing") return { text: "Already here", tone: "text-muted-foreground" };
  if (item.older) return { text: "Yours is newer than this link", tone: "text-warning" };
  if (item.action === "add") return { text: "New", tone: "text-success" };
  const text = item.changes.map((change) => CHANGES[change]).join(", ");
  return { text: `Yours gets: ${text}`, tone: "text-info" };
}

// ── whose key ──
const ways = ref<WaysIn | null>(null);
onMounted(async () => {
  if (props.preview.items.some((i) => i.asks_key)) ways.value = await sshWaysIn().catch(() => null);
});
const OTHER = "other";
const keys = computed(() => items.value.filter((i) => i.kind === "ssh_key"));
const keyOptions = computed(() => [
  { value: "agent", label: "The keys of this computer: the agent, then ~/.ssh" },
  ...keys.value.map((key) => ({ value: `key:${key.id}`, label: `${key.name}, in the vault` })),
  ...(ways.value?.files ?? []).map((file) => ({ value: `file:${file.path}`, label: file.path })),
  { value: OTHER, label: "Another file…" },
]);
const auth = (id: string): SshAuth => props.signIn[id] ?? { method: "agent" };
function keyOf(id: string): string {
  const now = auth(id);
  if (now.method === "key") return `key:${now.key_id}`;
  if (now.method !== "key_file") return "agent";
  return ways.value?.files.some((file) => file.path === now.path) ? `file:${now.path}` : OTHER;
}
const asksPassphrase = (id: string): boolean =>
  keyOf(id) === OTHER || Boolean(ways.value?.files.some((file) => file.locked && keyOf(id) === `file:${file.path}`));
async function chooseKey(id: string, value: string): Promise<void> {
  if (value === "agent") emit("signIn", id, { method: "agent" });
  else if (value.startsWith("key:")) emit("signIn", id, { method: "key", key_id: value.slice(4) });
  else if (value.startsWith("file:")) emit("signIn", id, { method: "key_file", path: value.slice(5), passphrase: "" });
  else {
    emit("signIn", id, { method: "key_file", path: "", passphrase: "" });
    const path = await pickOpenFile();
    if (path) emit("signIn", id, { method: "key_file", path, passphrase: "" });
  }
}
</script>

<template>
  <div class="space-y-5" data-testid="cipi-link-preview">
    <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1 text-[13px]">
      <template v-if="preview.domain">
        <dt class="text-muted-foreground">Domain</dt>
        <dd class="truncate font-mono">{{ preview.domain }}</dd>
      </template>
      <dt class="text-muted-foreground">Server</dt>
      <dd class="truncate font-mono">{{ [preview.server, preview.host].filter(Boolean).join(", ") }}</dd>
      <template v-if="preview.made_at">
        <dt class="text-muted-foreground">Made on</dt>
        <dd>{{ onDay(preview.made_at) }}. A password changed on the server since then is not in it.</dd>
      </template>
    </dl>

    <ul class="border bg-card" aria-label="What is in the link">
      <li v-for="item in preview.items" :key="item.id" class="border-b last:border-b-0" :data-testid="`link-${item.id}`">
        <label class="flex min-h-[54px] items-center gap-3 px-3.5 py-2" :class="item.action === 'nothing' || item.needs ? 'text-muted-foreground' : 'cursor-pointer hover:bg-accent/50'">
          <input
            type="checkbox"
            class="size-4 shrink-0 accent-brand disabled:opacity-40"
            :checked="item.taken"
            :disabled="item.action === 'nothing' || !!item.needs"
            :aria-label="item.name"
            @change="emit('choose', item.id, !item.taken)"
          />
          <EngineMark v-if="item.engine" :engine="item.engine" />
          <KindTile v-else :kind="item.kind" />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[13.5px] font-medium">{{ item.name }}</span>
            <span class="block truncate text-xs text-muted-foreground">
              <span class="selectable font-mono">{{ item.detail }}</span>
              <template v-if="item.database"><span v-if="item.detail">, </span>database <span class="font-mono">{{ item.database }}</span></template>
              <template v-if="item.through">, through {{ item.through }}</template>
            </span>
          </span>
          <span class="max-w-[220px] shrink-0 text-right text-xs font-medium" :class="verdict(item).tone">{{ verdict(item).text }}</span>
        </label>
        <div v-if="item.asks_key && item.taken" class="border-t border-dashed bg-muted/40 py-3 pl-[46px] pr-3.5">
          <EditorField label="Sign in with" :for="`key-${item.id}`" hint="The server takes a key here. A private key is never in a link, so choose yours.">
            <Select :id="`key-${item.id}`" class="h-9 w-full" :model-value="keyOf(item.id)" :options="keyOptions" @update:model-value="chooseKey(item.id, $event)" />
          </EditorField>
          <div v-if="asksPassphrase(item.id)" class="mt-2 grid gap-2" :class="keyOf(item.id) === OTHER && 'sm:grid-cols-2'">
            <Input
              v-if="keyOf(item.id) === OTHER"
              :model-value="(auth(item.id) as { path: string }).path"
              class="font-mono text-[13px]"
              placeholder="~/keys/web1"
              aria-label="File of the key"
              @update:model-value="emit('signIn', item.id, { ...(auth(item.id) as Extract<SshAuth, { method: 'key_file' }>), path: $event })"
            />
            <Input
              :model-value="(auth(item.id) as { passphrase: string }).passphrase"
              type="password"
              placeholder="Passphrase, if it has one"
              aria-label="Passphrase"
              autocomplete="off"
              @update:model-value="emit('signIn', item.id, { ...(auth(item.id) as Extract<SshAuth, { method: 'key_file' }>), passphrase: $event })"
            />
          </div>
        </div>
      </li>
    </ul>

    <div v-if="adds" class="grid gap-4 sm:grid-cols-2">
      <EditorField label="Mark the connections as" for="link-environment">
        <Select id="link-environment" v-model="environment" class="h-9 w-full" :options="ENVIRONMENTS" />
      </EditorField>
      <EditorField v-if="projects.length" label="Project" for="link-project">
        <Select id="link-project" class="h-9 w-full" :model-value="project ?? ''" :options="projectOptions" @update:model-value="project = $event || null" />
      </EditorField>
    </div>

    <section v-if="preview.left_out.length" aria-label="Not in the link">
      <h4 class="text-[13px] font-semibold">Not in the link</h4>
      <ul class="mt-1.5 space-y-1 text-[13px] text-muted-foreground">
        <li v-for="(left, n) in preview.left_out" :key="n"><span class="font-medium text-foreground">{{ left.name }}</span>: {{ left.reason }}</li>
      </ul>
    </section>
    <p v-if="preview.api" class="text-[13px] text-muted-foreground">
      The link also has a token for the API of the server. It is not touched now: Cipi asks about it once this is saved.
    </p>
  </div>
</template>
