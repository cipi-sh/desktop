<script setup lang="ts">
import { ChevronDown, ChevronRight, Eye, EyeOff, FileKey, FolderOpen, Plug, Plus, X } from "lucide-vue-next";
import { computed, onMounted, ref, useId, watch } from "vue";

import type { SshAuth, SshData } from "@/areas/vault/api";
import Button from "@/components/ui/Button.vue";
import Combobox from "@/components/ui/Combobox.vue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import { pickOpenFile } from "@/ipc/client";

import { sshTest, sshWaysIn, type SshMethod, type WaysIn } from "../api";
import { useAttempt } from "../attempt";
import { address, algorithmLabel, ENVIRONMENTS, METHOD_LABELS, parseAddress, plural, sshProblems } from "../lib";
import { baseName } from "../transfers";
import { useSsh, type Connection } from "../useSsh";
import ConnectProgress from "./ConnectProgress.vue";
import GenerateKeyDialog from "./GenerateKeyDialog.vue";
import ImportKeyDialog from "./ImportKeyDialog.vue";

/**
 * How to connect over SSH: the fields of a vault item of kind `ssh`, with a
 * test. It keeps nothing: every change is an `update:modelValue`.
 */
const props = defineProps<{
  modelValue: SshData;
  /** The item being edited, so it is not offered as its own way in. */
  itemId?: string | null;
  /** For the keys made here. */
  itemName?: string;
  projectId?: string | null;
  /** Points out what is missing, after trying to save. */
  strict?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [SshData] }>();

const id = useId();
const ssh = useSsh();

function patch(changes: Partial<SshData>): void {
  emit("update:modelValue", { ...props.modelValue, ...changes });
}

// ── address ──
const touched = ref(new Set<string>());
const problems = computed(() => sshProblems(props.modelValue));
const shown = (field: "host" | "port" | "key"): string | undefined =>
  props.strict || touched.value.has(field) ? problems.value[field] : undefined;

const port = ref(String(props.modelValue.port));
watch(
  () => props.modelValue.port,
  (value) => {
    if (Number(port.value) !== value) port.value = Number.isNaN(value) ? "" : String(value);
  },
);
function setPort(text: string): void {
  port.value = text.replace(/\D/g, "");
  patch({ port: port.value === "" ? Number.NaN : Number(port.value) });
}

/** Spreads `ssh -p 2222 deploy@host`, or `deploy@host:2222`, over the fields. */
function spread(text: string): boolean {
  const found = parseAddress(text);
  if (!found) return false;
  patch({
    host: found.host,
    ...(found.port ? { port: found.port } : {}),
    ...(found.username ? { username: found.username } : {}),
    ...(found.key_file ? { auth: { method: "key_file", path: found.key_file, passphrase: "" } as SshAuth } : {}),
  });
  if (found.port) port.value = String(found.port);
  return true;
}
function onPaste(event: ClipboardEvent): void {
  if (spread(event.clipboardData?.getData("text/plain") ?? "")) event.preventDefault();
}
function leaveHost(): void {
  touched.value = new Set(touched.value).add("host");
  spread(props.modelValue.host);
}

// ── signing in ──
const METHODS = (Object.keys(METHOD_LABELS) as SshMethod[]).map((value) => ({ value, label: METHOD_LABELS[value] }));
/** What was typed for the other methods, so looking at them loses nothing. */
const kept = new Map<string, SshAuth>();
const EMPTY: Record<SshMethod, SshAuth> = {
  agent: { method: "agent" },
  password: { method: "password", password: "" },
  key: { method: "key", key_id: "" },
  key_file: { method: "key_file", path: "", passphrase: "" },
};
function setMethod(method: string): void {
  kept.set(props.modelValue.auth.method, props.modelValue.auth);
  patch({ auth: kept.get(method) ?? EMPTY[method as SshMethod] });
}
const auth = computed(() => props.modelValue.auth);
const reveal = ref(false);

const ways = ref<WaysIn | null>(null);
onMounted(async () => {
  ways.value = await sshWaysIn().catch(() => null);
});
const agentLine = computed(() => {
  if (!ways.value) return "";
  const { agent, files } = ways.value;
  const inAgent = agent === null ? "No agent is running" : `${plural(agent.length, "key")} in the agent`;
  return `${inAgent}, ${plural(files.length, "key")} in ~/.ssh`;
});

const keyOptions = computed(() =>
  ssh.keys.value.map((k) => ({ value: k.id, label: k.name, sublabel: algorithmLabel(k.algorithm) })),
);
const generating = ref(false);
const importing = ref(false);
const useKey = (keyId: string): void => patch({ auth: { method: "key", key_id: keyId } });
async function browseKey(): Promise<void> {
  const path = await pickOpenFile();
  if (path && auth.value.method === "key_file") patch({ auth: { ...auth.value, path } });
}

// ── through another server ──
/** Whether going through `c` comes back to the item being edited. */
function circles(c: Connection): boolean {
  let at: Connection | undefined = c;
  for (let steps = 0; at && steps < 16; steps++) {
    if (at.id === props.itemId) return true;
    at = ssh.connection(at.jump_id);
  }
  return false;
}
const jumpOptions = computed(() =>
  ssh.connections.value
    .filter((c) => !circles(c))
    .map((c) => ({ value: c.id, label: c.name, sublabel: address(c) })),
);

const more = ref(Boolean(props.modelValue.directory || props.modelValue.startup_command));

// ── test ──
const { attempt, start, answer, trust, cancel, forget } = useAttempt((attemptId, onEvent) =>
  sshTest({ kind: "draft", data: props.modelValue }, attemptId, onEvent),
);
const testing = computed(() => attempt.state === "running");
const testable = computed(() => Object.keys(problems.value).length === 0);
watch(
  () => JSON.stringify(props.modelValue),
  forget,
);
</script>

<template>
  <div class="space-y-6" data-testid="ssh-form">
    <div class="grid grid-cols-[minmax(0,1fr)_96px] gap-x-3 gap-y-4">
      <div>
        <label class="mb-1.5 block text-[13px] font-medium" :for="`${id}-host`">Host</label>
        <Input
          :id="`${id}-host`"
          :model-value="modelValue.host"
          class="font-mono"
          placeholder="web.example.com"
          :aria-invalid="shown('host') ? true : undefined"
          @update:model-value="patch({ host: $event })"
          @paste="onPaste"
          @blur="leaveHost"
        />
      </div>
      <div>
        <label class="mb-1.5 block text-[13px] font-medium" :for="`${id}-port`">Port</label>
        <Input
          :id="`${id}-port`"
          :model-value="port"
          class="font-mono"
          inputmode="numeric"
          :aria-invalid="shown('port') ? true : undefined"
          @update:model-value="setPort"
          @blur="touched = new Set(touched).add('port')"
        />
      </div>
      <p
        v-if="shown('host') || shown('port')"
        class="col-span-2 -mt-2 text-xs text-destructive"
        role="alert"
        data-testid="ssh-address-problem"
      >
        {{ shown("host") ?? shown("port") }}
      </p>
      <p v-else class="col-span-2 -mt-2 text-xs text-muted-foreground">
        You can paste a whole <span class="font-mono">ssh</span> command here.
      </p>
      <div class="col-span-2">
        <label class="mb-1.5 block text-[13px] font-medium" :for="`${id}-user`">User</label>
        <Input
          :id="`${id}-user`"
          :model-value="modelValue.username"
          class="font-mono"
          :placeholder="ssh.book.value?.local_user || 'cipi'"
          autocomplete="off"
          @update:model-value="patch({ username: $event })"
        />
      </div>
    </div>

    <div>
      <p class="mb-1.5 text-[13px] font-medium">Sign in with</p>
      <SegmentedControl
        :model-value="auth.method"
        :options="METHODS"
        variant="plain"
        size="md"
        aria-label="Sign in with"
        class="max-w-full"
        @update:model-value="setMethod"
      />
      <div class="mt-3">
        <p v-if="auth.method === 'agent'" class="text-xs leading-relaxed text-muted-foreground">
          Your agent's keys first, then the ones in ~/.ssh. If the server takes neither, it asks for a password when you
          connect.
          <span v-if="agentLine" class="mt-0.5 block text-foreground">{{ agentLine }}.</span>
        </p>

        <template v-else-if="auth.method === 'password'">
          <div class="relative">
            <Input
              :model-value="auth.password"
              :type="reveal ? 'text' : 'password'"
              class="pr-10 font-mono"
              autocomplete="off"
              aria-label="Password"
              @update:model-value="patch({ auth: { method: 'password', password: $event } })"
            />
            <button
              type="button"
              class="absolute inset-y-0 right-0 grid w-9 place-items-center text-muted-foreground hover:text-foreground"
              :aria-label="reveal ? 'Hide the password' : 'Show the password'"
              :title="reveal ? 'Hide' : 'Show'"
              @click="reveal = !reveal"
            >
              <component :is="reveal ? EyeOff : Eye" class="size-4" />
            </button>
          </div>
          <p class="mt-1.5 text-xs text-muted-foreground">Leave it empty to be asked each time.</p>
        </template>

        <div v-else-if="auth.method === 'key'" class="flex items-start gap-2">
          <div class="min-w-0 flex-1">
            <Combobox
              :model-value="auth.key_id || null"
              :options="keyOptions"
              placeholder="Choose a key"
              search-placeholder="Search keys"
              empty-text="No key in the vault yet"
              aria-label="Key"
              @update:model-value="useKey($event ?? '')"
            />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <Button variant="outline"><Plus /> New key <ChevronDown class="!size-3.5 opacity-60" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem @select="generating = true"><Plus class="size-4" /> Generate a key</DropdownMenuItem>
              <DropdownMenuItem @select="importing = true"><FileKey class="size-4" /> Import a key</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div v-else class="space-y-3">
          <div class="flex gap-2">
            <Input
              :model-value="auth.path"
              class="font-mono"
              placeholder="~/.ssh/id_ed25519"
              aria-label="Key file"
              @update:model-value="patch({ auth: { ...auth, path: $event } as SshAuth })"
            />
            <Button variant="outline" @click="browseKey"><FolderOpen /> Browse</Button>
          </div>
          <div v-if="ways?.files.length" class="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              v-for="file in ways.files"
              :key="file.path"
              type="button"
              class="border px-2 py-0.5 font-mono text-muted-foreground hover:bg-accent hover:text-foreground"
              :title="file.path"
              @click="patch({ auth: { ...auth, path: file.path } as SshAuth })"
            >
              {{ baseName(file.path) }}
            </button>
          </div>
          <Input
            :model-value="auth.passphrase"
            type="password"
            placeholder="Passphrase, if it has one"
            aria-label="Passphrase"
            autocomplete="off"
            @update:model-value="patch({ auth: { ...auth, passphrase: $event } as SshAuth })"
          />
        </div>
        <p v-if="shown('key')" class="mt-1.5 text-xs text-destructive" role="alert">{{ shown("key") }}</p>
      </div>
    </div>

    <div v-if="jumpOptions.length || modelValue.jump_id">
      <p class="mb-1.5 text-[13px] font-medium">
        Go through <span class="font-normal text-muted-foreground">(jump host, optional)</span>
      </p>
      <div class="flex gap-2">
        <div class="min-w-0 flex-1">
          <Combobox
            :model-value="modelValue.jump_id"
            :options="jumpOptions"
            placeholder="Straight to the server"
            search-placeholder="Search connections"
            empty-text="No connection by that name"
            aria-label="Go through"
            @update:model-value="patch({ jump_id: $event })"
          />
        </div>
        <Button
          v-if="modelValue.jump_id"
          variant="outline"
          size="icon"
          aria-label="Go straight to the server"
          title="Go straight to the server"
          @click="patch({ jump_id: null })"
        >
          <X />
        </Button>
      </div>
    </div>

    <div>
      <p class="mb-1.5 text-[13px] font-medium">Environment</p>
      <SegmentedControl
        :model-value="modelValue.environment"
        :options="ENVIRONMENTS"
        variant="plain"
        size="md"
        aria-label="Environment"
        @update:model-value="patch({ environment: $event as SshData['environment'] })"
      />
      <p v-if="modelValue.environment === 'production'" class="mt-1.5 text-xs text-muted-foreground">
        Its tabs are marked in red, and pasting several lines asks first.
      </p>
    </div>

    <div>
      <button
        type="button"
        class="flex items-center gap-1.5 text-[13px] font-medium"
        :aria-expanded="more"
        @click="more = !more"
      >
        <component :is="more ? ChevronDown : ChevronRight" class="size-4 text-muted-foreground" aria-hidden="true" />
        When it opens
      </button>
      <div v-if="more" class="mt-3 space-y-4">
        <label class="block text-[13px] font-medium">
          Start folder
          <Input
            :model-value="modelValue.directory"
            class="mt-1.5 font-mono"
            placeholder="/home/app/current"
            @update:model-value="patch({ directory: $event })"
          />
        </label>
        <label class="block text-[13px] font-medium">
          Command to run
          <Input
            :model-value="modelValue.startup_command"
            class="mt-1.5 font-mono"
            placeholder="tmux new -A -s main"
            @update:model-value="patch({ startup_command: $event })"
          />
        </label>
      </div>
    </div>

    <div class="border bg-card p-4">
      <div class="flex items-center gap-3">
        <Button v-if="!testing" variant="outline" size="sm" :disabled="!testable" @click="start">
          <Plug /> {{ attempt.state === "idle" ? "Test connection" : "Test again" }}
        </Button>
        <Button v-else variant="outline" size="sm" @click="cancel"><X /> Stop</Button>
        <p v-if="attempt.state === 'done'" class="flex items-center gap-2 text-[13px] font-medium" role="status">
          <span class="size-2 bg-live" aria-hidden="true" /> It works
        </p>
        <p v-else-if="attempt.state === 'idle'" class="text-xs text-muted-foreground">
          Signs in and leaves, without saving.
        </p>
      </div>
      <ConnectProgress
        v-if="attempt.state !== 'idle'"
        class="mt-4"
        :attempt="attempt"
        @answer="answer"
        @trust="trust"
      />
    </div>

    <GenerateKeyDialog
      v-model:open="generating"
      :name="`${itemName || modelValue.host || 'SSH'} key`"
      :project-id="projectId"
      @created="useKey"
    />
    <ImportKeyDialog v-model:open="importing" :project-id="projectId" @created="useKey" />
  </div>
</template>
