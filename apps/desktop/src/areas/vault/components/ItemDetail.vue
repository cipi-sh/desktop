<script setup lang="ts">
import { CalendarClock, Pencil, Plug, RotateCcw, Star, Trash2, TriangleAlert, X } from "lucide-vue-next";
import { computed, onUnmounted, ref, watch } from "vue";
import { RouterLink, useRouter } from "vue-router";

import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import type { IpcError } from "@/ipc/client";
import { humaniseAgo } from "@/lib/utils";

import { fieldLabel, openItemUrl, toggleFavourite } from "../actions";
import { vaultView, type ItemField, type ItemSummary, type ItemView } from "../api";
import { codeName } from "../codes";
import { canConnect, connectTo } from "../connect";
import { ENGINES } from "../kinds";
import { expiry, onDay } from "../lists";
import { useItemLink } from "../useItemRoute";
import { useVault } from "../useVault";
import CodeRow from "./CodeRow.vue";
import EnvironmentMark from "./EnvironmentMark.vue";
import FieldRow from "./FieldRow.vue";
import ItemMenu from "./ItemMenu.vue";
import KindTile from "./KindTile.vue";
import OldPasswords from "./OldPasswords.vue";
import { PANE_BAR, PANE_BODY } from "./pane";
import ReferenceList from "./ReferenceList.vue";
import StrengthMark from "./StrengthMark.vue";

/**
 * An open item. Everything it says comes without secrets: hidden values stay
 * in Rust until they are asked for, one at a time.
 */
const props = defineProps<{
  item: ItemSummary;
  /** Beside a page rather than a list: it can be put away. */
  closable?: boolean;
}>();
const emit = defineEmits<{ edit: []; move: []; trash: []; restore: []; purge: []; close: [] }>();

const router = useRouter();
const { projects } = useVault();
const linkTo = useItemLink();

const view = ref<ItemView | null>(null);
const problem = ref<string | null>(null);
let turn = 0;

async function load(): Promise<void> {
  const mine = ++turn;
  try {
    const next = await vaultView(props.item.id);
    if (mine !== turn) return;
    view.value = next;
    problem.value = null;
  } catch (e) {
    if (mine !== turn) return;
    view.value = null;
    problem.value = (e as IpcError).message;
  }
}

watch(
  () => [props.item.id, props.item.updated_at],
  ([id], before) => {
    if (id !== before?.[0]) view.value = null;
    void load();
  },
  { immediate: true },
);
onUnmounted(() => (turn += 1));

const project = computed(() => projects.value.find((p) => p.id === props.item.project_id) ?? null);
const connects = computed(() => props.item.trashed_at === null && canConnect(props.item.kind));
const trashed = computed(() => props.item.trashed_at !== null);
const token = computed(() => (props.item.expires_on ? expiry(props.item.expires_on) : null));

const MONO = new Set([
  "username",
  "url",
  "host",
  "port",
  "command",
  "directory",
  "startup_command",
  "key_path",
  "public_key",
  "fingerprint",
  "database",
  "path",
]);
const mono = (field: ItemField): boolean => MONO.has(field.key.split(":")[0]);

const fields = computed(() =>
  (view.value?.fields ?? []).filter((f) => f.key !== "notes" && f.key !== "expires_on" && f.value !== ""),
);
/** The codes go right after the password, where the eye already is. */
const codeAfter = computed(() => {
  if (!props.item.codes.length) return null;
  const keys = fields.value.map((f) => f.key);
  return keys.includes("password") ? "password" : keys.includes("username") ? "username" : (keys[0] ?? "");
});
const dates = computed(() => {
  const said = [`Created ${onDay(props.item.created_at)}`];
  if (props.item.updated_at > props.item.created_at) said.push(`Changed ${onDay(props.item.updated_at)}`);
  if (props.item.last_used_at) said.push(`Used ${humaniseAgo(props.item.last_used_at)}`);
  return said;
});
</script>

<template>
  <div class="flex h-full min-h-0 flex-col" data-testid="item-detail">
    <div :class="PANE_BAR">
      <p class="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] text-muted-foreground">
        <RouterLink
          v-if="project"
          :to="`/vault/projects/${project.id}`"
          class="min-w-0 truncate hover:text-foreground hover:underline"
          >{{ project.name }}</RouterLink
        >
        <span v-else>No project</span>
        <template v-if="item.folder">
          <span class="text-faint" aria-hidden="true">/</span>
          <span class="min-w-0 truncate">{{ item.folder }}</span>
        </template>
      </p>
      <template v-if="trashed">
        <Button variant="outline" size="sm" @click="emit('restore')"><RotateCcw /> Put back</Button>
        <Button
          variant="outline"
          size="sm"
          class="text-destructive hover:bg-destructive/10 hover:text-destructive"
          @click="emit('purge')"
          ><Trash2 /> Delete for good</Button
        >
      </template>
      <template v-else>
        <Button
          variant="ghost"
          size="icon"
          class="size-8"
          :aria-pressed="item.favorite"
          :aria-label="item.favorite ? 'Remove from favourites' : 'Add to favourites'"
          :title="item.favorite ? 'Remove from favourites' : 'Add to favourites'"
          @click="toggleFavourite(item)"
        >
          <Star :class="item.favorite ? 'fill-current text-brand' : 'text-muted-foreground'" />
        </Button>
        <Button variant="outline" size="sm" data-testid="edit-item" title="Edit (E)" @click="emit('edit')"
          ><Pencil /> Edit</Button
        >
        <ItemMenu :item="item" @move="emit('move')" @trash="emit('trash')" />
        <Button
          v-if="closable"
          variant="ghost"
          size="icon"
          class="-mr-2 size-8 text-muted-foreground"
          aria-label="Close"
          title="Close (Esc)"
          @click="emit('close')"
          ><X
        /></Button>
      </template>
    </div>

    <div class="scrollbar-slim min-h-0 flex-1 overflow-y-auto">
      <div :class="PANE_BODY" class="space-y-6">
        <header class="flex items-center gap-3.5">
          <KindTile :kind="item.kind" size="lg" />
          <div class="min-w-0 flex-1">
            <h3 class="selectable break-words font-display text-xl font-bold leading-tight tracking-tight">
              {{ item.name }}
            </h3>
            <p
              v-if="item.engine || item.environment !== 'none'"
              class="mt-1 flex items-center gap-3 text-[13px] text-muted-foreground"
            >
              <span v-if="item.engine">{{ ENGINES[item.engine] }}</span>
              <EnvironmentMark :environment="item.environment" />
            </p>
          </div>
          <Button v-if="connects" data-testid="connect" @click="connectTo(item, router)"><Plug /> Connect</Button>
        </header>

        <InfoBanner v-if="token?.soon && !trashed" :variant="token.past ? 'destructive' : 'warning'" :icon="CalendarClock">
          {{ token.past ? `${token.text}. Whatever uses this token has stopped working.` : `${token.text}. Make a new one before then.` }}
        </InfoBanner>
        <InfoBanner v-if="view?.same_password.length && !trashed" variant="warning" :icon="TriangleAlert">
          The same password opens
          <template v-for="(other, n) in view.same_password" :key="other.id"
            ><template v-if="n">{{ n === view.same_password.length - 1 ? " and " : ", " }}</template
            ><RouterLink
              :to="linkTo(other.id)"
              class="font-medium underline underline-offset-2"
              >{{ other.name }}</RouterLink
            ></template
          >. If one leaks, so do the others.
        </InfoBanner>

        <AsyncState :loading="!view && !problem" :error="problem" pad="py-10" @retry="load">
          <template v-if="view">
            <p
              v-if="item.kind === 'note' && view.notes"
              class="selectable whitespace-pre-wrap break-words border bg-card px-4 py-3.5 text-[13.5px] leading-relaxed"
              data-testid="note-body"
            >{{ view.notes }}</p>
            <p v-else-if="item.kind === 'note'" class="text-[13.5px] text-muted-foreground">This note is empty.</p>

            <div v-if="fields.length || item.codes.length || token" class="border bg-card" :key="item.id">
              <template v-if="codeAfter === ''">
                <CodeRow v-for="(_, at) in item.codes" :key="at" :item-id="item.id" :at="at" :name="codeName(item.codes, at)" />
              </template>
              <template v-for="field in fields" :key="field.key">
                <FieldRow
                  :item-id="item.id"
                  :field="field.key"
                  :label="field.label"
                  :value="field.value"
                  :mono="mono(field)"
                  :link="field.key.startsWith('url')"
                  @open="openItemUrl(item.id, field.value ?? '')"
                >
                  <StrengthMark v-if="field.key === 'password' && view.strength" :strength="view.strength" class="mr-1" />
                </FieldRow>
                <template v-if="codeAfter === field.key">
                  <CodeRow v-for="(_, at) in item.codes" :key="at" :item-id="item.id" :at="at" :name="codeName(item.codes, at)" />
                </template>
              </template>
              <div v-if="token && item.expires_on" class="px-4 py-2" data-testid="field-expires_on">
                <p class="text-xs text-muted-foreground">{{ fieldLabel("expires_on") }}</p>
                <p class="mt-0.5 text-[13.5px] leading-5">
                  {{ onDay(new Date(`${item.expires_on}T12:00:00`).getTime() / 1000) }}
                  <span class="text-muted-foreground">({{ token.text.toLowerCase() }})</span>
                </p>
              </div>
            </div>

            <ul v-if="item.tags.length" class="flex flex-wrap gap-1.5" aria-label="Tags">
              <li v-for="tag in item.tags" :key="tag" class="flex h-6 items-center border px-2 text-xs text-muted-foreground">
                {{ tag }}
              </li>
            </ul>

            <section v-if="item.kind !== 'note' && view.notes">
              <h4 class="mb-2 text-[13px] font-semibold">Notes</h4>
              <p class="selectable whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-muted-foreground">{{ view.notes }}</p>
            </section>

            <ReferenceList v-if="view.uses.length" title="Uses" :items="view.uses" />
            <ReferenceList v-if="view.used_by.length" title="Used by" :items="view.used_by" />
            <OldPasswords v-if="view.history.length" :key="`old-${item.id}`" :item-id="item.id" :history="view.history" />

            <p class="border-t pt-4 text-xs text-faint">{{ dates.join(" · ") }}</p>
          </template>
        </AsyncState>
      </div>
    </div>
  </div>
</template>
