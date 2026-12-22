<script setup lang="ts">
import { Star } from "lucide-vue-next";
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from "vue";
import { useRouter } from "vue-router";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import type { IpcError } from "@/ipc/client";
import { matchChord } from "@/lib/shortcuts/chord";
import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";

import { vaultItem, vaultSaveItem, type ItemData, type ItemDraft, type ItemKind } from "../api";
import { emptyData, emptyDraft, KIND_ORDER, KINDS } from "../kinds";
import { layerOpen } from "../itemKeys";
import { tagsOf } from "../lists";
import { filledCodes } from "../codes";
import { takeNext } from "../made";
import { useUnsaved } from "../unsaved";
import { useVault } from "../useVault";
import DiscardDialog from "./DiscardDialog.vue";
import EditorField from "./EditorField.vue";
import { CONNECTION_FORMS, connectionProps, saysProblems } from "./forms";
import KeyForm from "./KeyForm.vue";
import LoginForm from "./LoginForm.vue";
import { PANE_BAR, PANE_BODY } from "./pane";
import PlaceFields from "./PlaceFields.vue";
import TagsInput from "./TagsInput.vue";
import TokenForm from "./TokenForm.vue";

/**
 * Makes or changes an item, in place of its detail. An item being changed is
 * read with its secrets, which leave the page with this form. Leaving with
 * changes asks first, whatever leads away.
 */
const props = defineProps<{
  /** Null makes a new item of `kind`. */
  id: string | null;
  kind: ItemKind;
  place?: { project_id: string | null; folder: string };
}>();
const emit = defineEmits<{ saved: [string]; cancel: []; kind: [ItemKind] }>();

const router = useRouter();
const { items, refresh } = useVault();
const { dirty, mayLeave } = useUnsaved();
const uid = useId();

const empty = emptyDraft(props.kind, props.place);
const draft = ref<ItemDraft>(props.id === null ? takeNext(empty) : empty);
const loading = ref(props.id !== null);
const problem = ref<string | null>(null);
const failure = ref("");
const saving = ref(false);
const submitted = ref(false);
const touched = ref(new Set<string>());
/** Setup keys that were tried and gave no code. */
const deadKeys = ref(new Set<string>());
const keyRead = ref(false);
const nameInput = ref<InstanceType<typeof Input> | null>(null);
const tagsInput = ref<InstanceType<typeof TagsInput> | null>(null);
const body = ref<HTMLElement | null>(null);

let untouched = JSON.stringify(empty);
watch(draft, (now) => (dirty.value = JSON.stringify(now) !== untouched), { deep: true });

function begin(next: ItemDraft): void {
  untouched = JSON.stringify(next);
  draft.value = next;
  dirty.value = false;
}

async function load(): Promise<void> {
  if (props.id === null) return;
  loading.value = true;
  problem.value = null;
  try {
    const { project_id, folder, name, favorite, tags, notes, data } = await vaultItem(props.id);
    begin({ id: props.id, project_id, folder, name, favorite, tags, notes, data });
  } catch (e) {
    problem.value = (e as IpcError).message;
  } finally {
    loading.value = false;
  }
}

const data = computed(() => draft.value.data);
const setData = (next: ItemData): void => {
  draft.value.data = next;
};

/** The address says what the item is called more often than not. */
const suggestedName = computed(() => {
  const d = data.value;
  const from = d.kind === "login" ? d.urls[0] : d.kind === "token" ? d.url : "host" in d ? d.host : "";
  const host = from
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .replace(/[/:?#].*$/, "");
  return host.replace(/^www\./, "");
});

function pickKind(kind: ItemKind): void {
  if (kind === data.value.kind) return;
  const pristine = !dirty.value;
  draft.value.data = emptyData(kind);
  touched.value = new Set();
  submitted.value = false;
  failure.value = "";
  if (pristine) begin(draft.value);
  emit("kind", kind);
}
watch(
  () => props.kind,
  (kind) => props.id === null && pickKind(kind),
);

const problems = computed(() => {
  const out: Record<string, string> = {};
  const d = data.value;
  if (!draft.value.name.trim() && !suggestedName.value) out.name = "Give it a name, so you find it again.";
  if (d.kind === "login") {
    if (filledCodes(d.codes).some((code) => deadKeys.value.has(code.secret))) out.codes = "A setup key gives no code.";
    d.fields.forEach((field, n) => {
      if (!field.label.trim() && field.value) out[`field-${n}`] = "Give this field a label.";
    });
  }
  if (d.kind === "token" && !d.secret.trim()) out.secret = "Enter the token.";
  if (d.kind === "ssh_key" && !d.private_key.trim()) out.private_key = "Paste the private key, or choose its file.";
  else if (d.kind === "ssh_key" && !keyRead.value) out.private_key = "This is not a private key Cipi can read.";
  if (d.kind === "ssh") {
    if (d.auth.method === "key" && !d.auth.key_id) out.connection = "Choose the key to sign in with.";
    if (!(d.port >= 1 && d.port <= 65535)) out.connection = "Enter a port from 1 to 65535.";
    if (!d.host.trim()) out.connection = "Enter the host to connect to.";
  }
  if (d.kind === "database") {
    if (d.engine === "sqlite" && !d.path.trim()) out.connection = "Choose the database file.";
    if (d.engine !== "sqlite" && !d.host.trim()) out.connection = "Enter the host to connect to.";
  }
  return out;
});
/** What is wrong is said once a field was left, or a save was tried. */
const said = computed(() =>
  Object.fromEntries(Object.entries(problems.value).filter(([key]) => submitted.value || touched.value.has(key))),
);
const banner = computed(() => failure.value || (saysProblems(data.value.kind) ? "" : said.value.connection));
function checkedKey(secret: string, works: boolean): void {
  const next = new Set(deadKeys.value);
  if (works) next.delete(secret);
  else next.add(secret);
  deadKeys.value = next;
}
const touch = (key: string): void => {
  touched.value = new Set(touched.value).add(key);
};

function cleaned(): ItemDraft {
  const next = JSON.parse(JSON.stringify(draft.value)) as ItemDraft;
  next.name = next.name.trim() || suggestedName.value;
  const d = next.data;
  if (d.kind === "login") {
    d.urls = d.urls.map((url) => url.trim()).filter(Boolean);
    d.fields = d.fields.filter((field) => field.label.trim() || field.value);
    d.codes = filledCodes(d.codes);
  }
  if (d.kind === "token") d.secret = d.secret.trim();
  return next;
}

async function save(): Promise<void> {
  if (saving.value || loading.value || problem.value) return;
  tagsInput.value?.flush();
  submitted.value = true;
  failure.value = "";
  await nextTick();
  if (Object.keys(problems.value).length) {
    body.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    return;
  }
  saving.value = true;
  try {
    const id = await vaultSaveItem(cleaned());
    dirty.value = false;
    await refresh();
    emit("saved", id);
  } catch (e) {
    failure.value = (e as IpcError).message;
  } finally {
    saving.value = false;
  }
}

/** A key made on the spot is an item already: this form has nothing to add. */
async function made(id: string): Promise<void> {
  dirty.value = false;
  await refresh();
  emit("saved", id);
}

async function cancel(): Promise<void> {
  if (await mayLeave()) emit("cancel");
}

const SAVE = { mod: true, key: "s" };
const saveHint = formatChord(SAVE, isMac());
function onKeydown(event: KeyboardEvent): void {
  if (matchChord(event, SAVE, isMac())) {
    event.preventDefault();
    void save();
  } else if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing) {
    if (layerOpen()) return;
    event.preventDefault();
    void cancel();
  }
}

const unguard = router.beforeEach(async () => (await mayLeave()) || false);
onMounted(async () => {
  window.addEventListener("keydown", onKeydown);
  dirty.value = JSON.stringify(draft.value) !== untouched;
  await load();
  await nextTick();
  nameInput.value?.focus();
});
onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  unguard();
  dirty.value = false;
});

const tags = computed(() => tagsOf(items.value));
const title = computed(() => (props.id === null ? `New ${KINDS[data.value.kind].one}` : `Edit ${KINDS[data.value.kind].one}`));
</script>

<template>
  <form class="flex h-full min-h-0 flex-col" data-testid="item-editor" novalidate @submit.prevent="save">
    <div :class="PANE_BAR">
      <p class="min-w-0 flex-1 truncate text-[13px] font-semibold">{{ title }}</p>
      <Button variant="ghost" size="sm" data-testid="cancel-edit" @click="cancel">Cancel</Button>
      <Button type="submit" size="sm" :disabled="saving || loading || !!problem" :title="saveHint" data-testid="save-item">
        <Spinner v-if="saving" class="!size-3.5" /> Save
      </Button>
    </div>
    <div ref="body" class="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
      <div :class="PANE_BODY">
        <AsyncState :loading="loading" :error="problem" @retry="load">
          <div class="space-y-5">
            <div v-if="id === null" class="grid grid-cols-2 border-l border-t lg:grid-cols-3" role="radiogroup" aria-label="Kind">
              <button
                v-for="kind in KIND_ORDER"
                :key="kind"
                type="button"
                role="radio"
                :aria-checked="kind === data.kind"
                class="flex h-9 min-w-0 items-center gap-2 border-b border-r px-2.5 text-left text-[13px] focus-visible:outline-offset-[-2px]"
                :class="
                  kind === data.kind ? 'bg-selected font-semibold' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                "
                @click="pickKind(kind)"
              >
                <component
                  :is="KINDS[kind].icon"
                  class="size-4 shrink-0"
                  :class="kind === data.kind && 'text-brand'"
                  aria-hidden="true"
                />
                <span class="truncate first-letter:uppercase">{{ KINDS[kind].one }}</span>
              </button>
            </div>

            <InfoBanner v-if="banner" variant="destructive">{{ banner }}</InfoBanner>

            <EditorField label="Name" :for="`${uid}-name`" :error="said.name">
              <div class="flex gap-1">
                <Input
                  :id="`${uid}-name`"
                  ref="nameInput"
                  v-model="draft.name"
                  :placeholder="suggestedName || 'What you will look for'"
                  :aria-invalid="said.name ? true : undefined"
                  @blur="dirty && touch('name')"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  :aria-pressed="draft.favorite"
                  aria-label="Favourite"
                  title="Favourite"
                  @click="draft.favorite = !draft.favorite"
                >
                  <Star :class="draft.favorite ? 'fill-current text-brand' : 'text-muted-foreground'" />
                </Button>
              </div>
            </EditorField>

            <LoginForm
              v-if="data.kind === 'login'"
              :model-value="data"
              :name="draft.name"
              :problems="said"
              @update:model-value="setData"
              @blur="touch"
              @code="checkedKey"
            />
            <TokenForm v-else-if="data.kind === 'token'" :model-value="data" :problems="said" @update:model-value="setData" @blur="touch" />
            <KeyForm
              v-else-if="data.kind === 'ssh_key'"
              :model-value="data"
              :problems="said"
              :existing="id !== null"
              :name="draft.name"
              :project-id="draft.project_id"
              @update:model-value="setData"
              @blur="touch"
              @read="keyRead = $event"
              @file="draft.name = draft.name || $event"
              @made="made"
            />
            <component
              :is="CONNECTION_FORMS[data.kind]"
              v-else-if="data.kind !== 'note'"
              v-bind="connectionProps(data.kind, { id, name: draft.name, projectId: draft.project_id, strict: submitted })"
              :model-value="data"
              @update:model-value="setData"
              @name="draft.name = draft.name || $event"
            />

            <EditorField :label="data.kind === 'note' ? 'Note' : 'Notes'" :for="`${uid}-notes`">
              <textarea
                :id="`${uid}-notes`"
                v-model="draft.notes"
                :rows="data.kind === 'note' ? 12 : 3"
                class="block w-full resize-y border border-input bg-transparent px-3 py-2 text-[13.5px] leading-relaxed placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            </EditorField>

            <div class="space-y-5 border-t pt-5">
              <PlaceFields :id="uid" v-model:project-id="draft.project_id" v-model:folder="draft.folder" />
              <EditorField label="Tags" :for="`${uid}-tags`">
                <TagsInput :id="`${uid}-tags`" ref="tagsInput" v-model="draft.tags" :options="tags" />
              </EditorField>
            </div>
          </div>
        </AsyncState>
      </div>
    </div>
    <DiscardDialog :name="draft.name" />
  </form>
</template>
