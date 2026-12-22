<script setup lang="ts">
import { ClipboardPaste, Eye, EyeOff, FolderOpen } from "lucide-vue-next";
import { computed, ref, useId, type VNode } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";
import Switch from "@/components/ui/Switch.vue";
import { pickOpenFile } from "@/ipc/client";
import { cn } from "@/lib/utils";

import type { DatabaseData, Engine } from "../api";
import { useVault } from "../useVault";
import { readConnections, type ReadConnection } from "./connectionText";
import EngineMark from "./EngineMark.vue";
import { ENGINE_ORDER, ENGINES, ENVIRONMENTS, TLS_OPTIONS } from "./engines";

/**
 * The fields of a database connection. The engine decides which ones there are.
 * A URL or a Laravel `.env` can be pasted instead of typing, also straight into
 * the host. `name` is emitted when what was pasted has a name for it.
 */
const props = defineProps<{ modelValue: DatabaseData; disabled?: boolean }>();
const emit = defineEmits<{ "update:modelValue": [DatabaseData]; name: [string] }>();

const id = useId();
const { items, projects } = useVault();

const file = computed(() => props.modelValue.engine === "sqlite");
const redis = computed(() => props.modelValue.engine === "redis");

function set(patch: Partial<DatabaseData>): void {
  emit("update:modelValue", { ...props.modelValue, ...patch });
}

/** Another engine takes its usual port along, unless the port was chosen. */
function chooseEngine(engine: Engine): void {
  const now = props.modelValue;
  const usual = now.port === 0 || now.port === ENGINES[now.engine].port;
  const database = redis.value || engine === "redis" ? "" : now.database;
  set({ engine, port: usual ? ENGINES[engine].port : now.port, database });
}

const port = computed({
  get: () => (props.modelValue.port ? String(props.modelValue.port) : ""),
  set: (text: string) => {
    const digits = Number(text.replace(/\D/g, ""));
    if (digits <= 65_535) set({ port: digits });
  },
});

const servers = computed(() => {
  const name = (project: string | null): string => projects.value.find((p) => p.id === project)?.name ?? "";
  return items.value
    .filter((i) => i.kind === "ssh")
    .map((i) => ({ value: i.id, label: [name(i.project_id), i.name].filter(Boolean).join(" / ") }))
    .sort((a, b) => a.label.localeCompare(b.label));
});
const tunnels = computed(() => {
  const missing = props.modelValue.ssh_id && !servers.value.some((s) => s.value === props.modelValue.ssh_id);
  return [
    { value: "", label: "Straight to the server" },
    ...servers.value.map((s) => ({ value: s.value, label: `Through ${s.label}` })),
    ...(missing ? [{ value: props.modelValue.ssh_id!, label: "An SSH connection that was deleted" }] : []),
  ];
});
const tls = computed(() => TLS_OPTIONS.find((o) => o.value === props.modelValue.tls)!);

const visible = ref(false);
async function browse(): Promise<void> {
  const path = await pickOpenFile();
  if (path) set({ path });
}

// Pasting

const pasting = ref(false);
const pasted = ref("");
const found = ref<ReadConnection[]>([]);
const notes = ref<string[]>([]);
const nothing = computed(() => pasted.value.trim() !== "" && !found.value.length);

function take(read: ReadConnection): void {
  const { ssh_id, environment } = props.modelValue;
  const base = { ...props.modelValue, path: "", host: "", username: "", password: "", database: "", tls: "prefer" as const };
  emit("update:modelValue", { ...base, ssh_id, environment, ...read.data });
  if (read.name) emit("name", read.name);
  notes.value = read.notes;
  pasting.value = false;
  pasted.value = "";
  found.value = [];
}
function read(text: string): void {
  pasted.value = text;
  found.value = readConnections(text);
  if (found.value.length === 1) take(found.value[0]!);
}
/** A URL pasted into the host fills the whole form. */
function onHostPaste(event: ClipboardEvent): void {
  const text = event.clipboardData?.getData("text/plain") ?? "";
  if (!/^\s*[a-z][a-z0-9+]*:\/\//i.test(text)) return;
  const [connection] = readConnections(text);
  if (!connection) return;
  event.preventDefault();
  take(connection);
}

const LABEL = "mb-1.5 block text-[13px] font-medium";
const HINT = "mt-1.5 text-xs leading-relaxed text-muted-foreground";
</script>

<template>
  <fieldset :disabled="disabled" class="min-w-0 space-y-5" data-testid="database-form">
    <div>
      <div class="mb-1.5 flex items-center justify-between gap-3">
        <span :id="`${id}-engine`" class="text-[13px] font-medium">Engine</span>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 text-[13px] font-medium text-brand hover:underline"
          :aria-expanded="pasting"
          @click="pasting = !pasting"
        >
          <ClipboardPaste class="size-3.5" /> Paste a URL or a .env
        </button>
      </div>
      <div v-if="pasting" class="mb-3 border bg-background p-3">
        <textarea
          :value="pasted"
          rows="4"
          @vue:mounted="(node: VNode) => (node.el as HTMLTextAreaElement).focus()"
          spellcheck="false"
          class="block w-full resize-y border border-input bg-card px-2.5 py-2 font-mono text-xs leading-relaxed outline-none placeholder:text-faint focus-visible:ring-1 focus-visible:ring-ring"
          placeholder="mysql://user:password@db.example.com:3306/shop"
          aria-label="Connection URL or .env"
          @input="read(($event.target as HTMLTextAreaElement).value)"
        />
        <div v-if="found.length > 1" class="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
          There is more than one. Take
          <Button v-for="(f, i) in found" :key="i" variant="outline" size="sm" @click="take(f)">
            {{ ENGINES[f.data.engine].label }} <span class="font-mono text-faint">{{ f.data.host || f.data.path }}</span>
          </Button>
        </div>
        <p v-else-if="nothing" class="mt-2 text-xs text-destructive">
          No database in there. A URL starts with mysql://, postgres:// or redis://. A .env has DB_HOST or DATABASE_URL.
        </p>
        <p v-else :class="HINT">Also the DB_ and REDIS_ lines of a Laravel project. It is read here and not kept.</p>
      </div>
      <div class="grid grid-cols-5 border" role="radiogroup" :aria-labelledby="`${id}-engine`">
        <button
          v-for="e in ENGINE_ORDER"
          :key="e"
          type="button"
          role="radio"
          :aria-checked="modelValue.engine === e"
          :class="
            cn(
              'flex min-w-0 flex-col items-center gap-1.5 border-r py-2.5 text-xs transition-colors last:border-r-0',
              modelValue.engine === e ? 'bg-selected font-semibold' : 'text-muted-foreground hover:bg-muted',
            )
          "
          @click="chooseEngine(e)"
        >
          <EngineMark :engine="e" :class="cn('size-7 text-[11px]', modelValue.engine === e && 'border-brand/60 bg-card')" />
          {{ ENGINES[e].label }}
        </button>
      </div>
    </div>

    <p v-for="note in notes" :key="note" class="border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">{{ note }}</p>

    <div v-if="file">
      <label :class="LABEL" :for="`${id}-path`">File</label>
      <div class="flex gap-2">
        <Input
          :id="`${id}-path`"
          :model-value="modelValue.path"
          class="font-mono text-[13px]"
          placeholder="~/Sites/shop/database/database.sqlite"
          spellcheck="false"
          @update:model-value="set({ path: $event })"
        />
        <Button variant="outline" @click="browse"><FolderOpen /> Browse</Button>
      </div>
    </div>

    <template v-else>
      <div class="grid grid-cols-[minmax(0,1fr)_96px] gap-3">
        <div>
          <label :class="LABEL" :for="`${id}-host`">Host</label>
          <Input
            :id="`${id}-host`"
            :model-value="modelValue.host"
            class="font-mono text-[13px]"
            :placeholder="modelValue.ssh_id ? '127.0.0.1' : 'db.example.com'"
            spellcheck="false"
            autocomplete="off"
            @paste="onHostPaste"
            @update:model-value="set({ host: $event.trim() })"
          />
        </div>
        <div>
          <label :class="LABEL" :for="`${id}-port`">Port</label>
          <Input
            :id="`${id}-port`"
            v-model="port"
            class="font-mono text-[13px]"
            inputmode="numeric"
            :placeholder="String(ENGINES[modelValue.engine].port)"
          />
        </div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label :class="LABEL" :for="`${id}-user`">Username <span v-if="redis" class="font-normal text-faint">optional</span></label>
          <Input
            :id="`${id}-user`"
            :model-value="modelValue.username"
            class="font-mono text-[13px]"
            :placeholder="ENGINES[modelValue.engine].user"
            spellcheck="false"
            autocomplete="off"
            @update:model-value="set({ username: $event })"
          />
        </div>
        <div>
          <label :class="LABEL" :for="`${id}-password`">Password</label>
          <div class="relative">
            <Input
              :id="`${id}-password`"
              :model-value="modelValue.password"
              :type="visible ? 'text' : 'password'"
              class="pr-9 font-mono text-[13px]"
              autocomplete="off"
              spellcheck="false"
              @update:model-value="set({ password: $event })"
            />
            <button
              type="button"
              class="absolute right-0 top-0 grid size-9 place-items-center text-muted-foreground hover:text-foreground"
              :aria-label="visible ? 'Hide the password' : 'Show the password'"
              :aria-pressed="visible"
              @click="visible = !visible"
            >
              <component :is="visible ? EyeOff : Eye" class="size-4" />
            </button>
          </div>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label :class="LABEL" :for="`${id}-database`">
            {{ redis ? "Database number" : "Database" }} <span class="font-normal text-faint">optional</span>
          </label>
          <Input
            :id="`${id}-database`"
            :model-value="modelValue.database"
            class="font-mono text-[13px]"
            :placeholder="redis ? '0' : 'Choose after connecting'"
            spellcheck="false"
            autocomplete="off"
            @update:model-value="set({ database: redis ? $event.replace(/\D/g, '') : $event })"
          />
        </div>
        <div>
          <label :class="LABEL" :for="`${id}-tls`">Encryption (TLS)</label>
          <Select
            :id="`${id}-tls`"
            :model-value="modelValue.tls"
            :options="TLS_OPTIONS"
            class="h-9 w-full"
            @update:model-value="set({ tls: $event })"
          />
        </div>
        <p :class="cn(HINT, 'col-span-2 !-mt-1.5')">{{ tls.hint }}</p>
      </div>
      <div>
        <label :class="LABEL" :for="`${id}-ssh`">Way there</label>
        <Select
          :id="`${id}-ssh`"
          :model-value="modelValue.ssh_id ?? ''"
          :options="tunnels"
          class="h-9 w-full"
          @update:model-value="set({ ssh_id: $event || null })"
        />
        <p :class="HINT">
          {{
            modelValue.ssh_id
              ? "The host is the one the SSH server sees, so usually 127.0.0.1."
              : servers.length
                ? "A database that is not open to the internet is reached through one of your SSH connections."
                : "To go through SSH, add an SSH connection to the vault first."
          }}
        </p>
      </div>
    </template>

    <div class="border-t pt-5">
      <span :class="LABEL">Environment</span>
      <SegmentedControl
        :model-value="modelValue.environment"
        :options="ENVIRONMENTS"
        variant="plain"
        size="md"
        aria-label="Environment"
        @update:model-value="set({ environment: $event as DatabaseData['environment'] })"
      />
      <p v-if="modelValue.environment === 'production'" :class="HINT">Cipi asks before anything that writes to it.</p>
    </div>
    <div class="flex items-start gap-3">
      <Switch
        :model-value="modelValue.read_only"
        aria-label="Read-only"
        class="mt-0.5"
        @update:model-value="set({ read_only: $event })"
      />
      <div>
        <p class="text-[13px] font-medium">Read-only</p>
        <p class="mt-0.5 text-xs leading-relaxed text-muted-foreground">Look, search and export. Whatever would change something is refused.</p>
      </div>
    </div>
  </fieldset>
</template>
