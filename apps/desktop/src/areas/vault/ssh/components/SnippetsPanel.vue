<script setup lang="ts">
import { CornerDownLeft, Pencil, Plus, Search, TextCursorInput, Trash2, X } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import { toastOnError } from "@/lib/toastActions";

import { sshDeleteSnippet, type Snippet } from "../api";
import { focusedPane, type Session } from "../sessions";
import { useSsh } from "../useSsh";
import SnippetEditor from "./SnippetEditor.vue";

/** Saved commands beside a terminal, to type into it or to run. */
const props = defineProps<{ session: Session }>();
const emit = defineEmits<{ close: [] }>();

const ssh = useSsh();
const query = ref("");
const editing = ref<string | null>(null);
/** A second click runs it on a production server. */
const sure = ref<string | null>(null);
const deleting = ref<string | null>(null);

const ready = computed(() => focusedPane(props.session)?.state.state === "open");
const connection = computed(() => ssh.connection(props.session.itemId) ?? null);
const groups = computed(() => {
  const words = query.value.trim().toLowerCase();
  const found = ssh.snippets.value.filter((s) => `${s.name} ${s.command}`.toLowerCase().includes(words));
  return [
    { label: "This server", items: found.filter((s) => s.connection_id !== null && s.connection_id === props.session.itemId) },
    { label: "Every server", items: found.filter((s) => s.connection_id === null) },
  ].filter((g) => g.items.length > 0);
});
const blank = computed<Snippet>(() => ({
  id: "",
  connection_id: props.session.itemId,
  name: "",
  command: "",
  updated_at: 0,
}));

function insert(s: Snippet): void {
  const pane = focusedPane(props.session);
  pane?.paste(s.command);
  pane?.focus();
}
function run(s: Snippet): void {
  if (props.session.environment === "production" && sure.value !== s.id) {
    sure.value = s.id;
    return;
  }
  sure.value = null;
  const pane = focusedPane(props.session);
  pane?.paste(s.command, true);
  pane?.type("", true);
  pane?.focus();
}
async function remove(s: Snippet): Promise<void> {
  if (deleting.value !== s.id) {
    deleting.value = s.id;
    return;
  }
  deleting.value = null;
  await toastOnError("Couldn't delete the snippet", async () => {
    await sshDeleteSnippet(s.id);
    await ssh.refresh();
  });
}
</script>

<template>
  <aside class="flex w-[300px] shrink-0 flex-col border-l bg-background" aria-label="Snippets" data-testid="ssh-snippets">
    <div class="flex h-11 shrink-0 items-center gap-1 border-b pl-4 pr-2">
      <h3 class="flex-1 text-[13px] font-semibold">Snippets</h3>
      <Button variant="ghost" size="icon" class="size-7" aria-label="New snippet" title="New snippet" @click="editing = ''">
        <Plus />
      </Button>
      <Button variant="ghost" size="icon" class="size-7" aria-label="Close" title="Close" @click="emit('close')"><X /></Button>
    </div>
    <div v-if="ssh.snippets.value.length > 5" class="relative shrink-0 border-b">
      <Search class="pointer-events-none absolute left-4 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
      <input
        v-model="query"
        class="h-9 w-full bg-transparent pl-9 pr-3 text-[13px] outline-none placeholder:text-faint"
        placeholder="Search snippets"
        aria-label="Search snippets"
      />
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
      <SnippetEditor
        v-if="editing === ''"
        class="mt-3"
        :snippet="blank"
        :connection="connection"
        @done="editing = null"
      />
      <p v-else-if="!ssh.snippets.value.length" class="px-1 pt-4 text-[13px] leading-relaxed text-muted-foreground">
        Save the commands you type again and again. Insert one to change it before it runs, or run it at once.
      </p>
      <p v-else-if="!groups.length" class="px-1 pt-4 text-[13px] text-muted-foreground">No snippet matches.</p>
      <section v-for="group in groups" :key="group.label">
        <h4 class="eyebrow px-1 pb-1.5 pt-4">{{ group.label }}</h4>
        <ul class="border bg-card">
          <li v-for="s in group.items" :key="s.id" class="group/snippet border-b last:border-b-0">
            <SnippetEditor v-if="editing === s.id" :snippet="s" :connection="connection" @done="editing = null" />
            <div v-else class="px-3 py-2.5" @mouseleave="((sure = null), (deleting = null))">
              <div class="flex h-5 items-center gap-1">
                <p class="min-w-0 flex-1 truncate text-[13px] font-medium">{{ s.name }}</p>
                <span class="flex items-center opacity-0 focus-within:opacity-100 group-hover/snippet:opacity-100">
                  <button
                    type="button"
                    class="grid size-6 place-items-center text-muted-foreground hover:text-foreground"
                    :aria-label="`Edit ${s.name}`"
                    title="Edit"
                    @click="editing = s.id"
                  >
                    <Pencil class="size-3.5" />
                  </button>
                  <button
                    type="button"
                    :class="[
                      'flex h-6 items-center gap-1 px-1 text-xs font-medium',
                      deleting === s.id ? 'text-destructive' : 'text-muted-foreground hover:text-destructive',
                    ]"
                    :aria-label="deleting === s.id ? `Delete ${s.name} for good` : `Delete ${s.name}`"
                    title="Delete"
                    @click="remove(s)"
                  >
                    <Trash2 class="size-3.5" /> <template v-if="deleting === s.id">Delete</template>
                  </button>
                </span>
              </div>
              <p class="selectable mt-1 line-clamp-3 whitespace-pre-wrap break-all font-mono text-xs text-muted-foreground">{{ s.command }}</p>
              <div class="mt-2 flex items-center gap-1.5">
                <Button variant="outline" size="sm" class="h-7 px-2.5" :disabled="!ready" @click="insert(s)">
                  <TextCursorInput class="!size-3.5" /> Insert
                </Button>
                <Button
                  :variant="sure === s.id ? 'destructive' : 'outline'"
                  size="sm"
                  class="h-7 px-2.5"
                  :disabled="!ready"
                  @click="run(s)"
                >
                  <CornerDownLeft class="!size-3.5" /> {{ sure === s.id ? "Run on production" : "Run" }}
                </Button>
              </div>
            </div>
          </li>
        </ul>
      </section>
    </div>
  </aside>
</template>
