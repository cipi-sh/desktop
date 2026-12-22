<script setup lang="ts">
import { CornerDownLeft, History, Search } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";

import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";
import { commandTitle, groupLabel, type Command } from "@/lib/shortcuts/registry";
import { noteRecent, paletteGroups, readRecent } from "@/lib/shortcuts/search";

/**
 * One search for the whole app. What it lists and in which order is
 * `lib/shortcuts/search.ts`; this is the dialog: typing filters, the arrows
 * move, Return runs, Escape closes.
 */
const props = defineProps<{
  open: boolean;
  commands: Command[];
  run: (cmd: Command) => void;
}>();
const emit = defineEmits<{ "update:open": [boolean] }>();

const query = ref("");
const selected = ref(0);
const recent = ref<string[]>([]);
const input = ref<HTMLInputElement | null>(null);
const list = ref<HTMLElement | null>(null);
const mac = isMac();

const groups = computed(() => paletteGroups(props.commands, query.value, recent.value));
const flat = computed(() => groups.value.flatMap((g) => g.items));

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return;
    query.value = "";
    selected.value = 0;
    recent.value = readRecent();
    void nextTick(() => input.value?.focus());
  },
  { immediate: true },
);

watch(flat, () => {
  selected.value = 0;
});

watch(selected, async () => {
  await nextTick();
  list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
});

function close(): void {
  emit("update:open", false);
}

function choose(cmd: Command | undefined): void {
  if (!cmd) return;
  noteRecent(cmd.id);
  close();
  props.run(cmd);
}

function move(delta: number): void {
  const n = flat.value.length;
  if (n === 0) return;
  selected.value = (selected.value + delta + n) % n;
}

const KEYS: Record<string, () => void> = {
  Escape: close,
  ArrowDown: () => move(1),
  ArrowUp: () => move(-1),
  Enter: () => choose(flat.value[selected.value]),
};

function onKey(e: KeyboardEvent): void {
  const act = KEYS[e.key];
  if (!act || e.isComposing) return;
  e.preventDefault();
  act();
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[12vh]">
      <div class="absolute inset-0 animate-fade-in rounded-window bg-black/50" @click="close" />
      <div
        role="dialog"
        aria-modal="true"
        :aria-label="$t('palette.label')"
        class="relative z-10 flex max-h-[66vh] w-full max-w-[620px] animate-fade-in flex-col overflow-hidden border border-foreground/25 bg-popover"
      >
        <div class="flex shrink-0 items-center gap-3 border-b px-4">
          <Search class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            ref="input"
            v-model="query"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            :aria-activedescendant="flat.length ? `palette-${selected}` : undefined"
            :placeholder="$t('palette.placeholder')"
            spellcheck="false"
            autocomplete="off"
            class="h-12 w-full bg-transparent text-[15px] outline-none placeholder:text-faint"
            @keydown="onKey"
          />
        </div>
        <div id="palette-list" ref="list" role="listbox" class="scrollbar-slim min-h-0 flex-1 overflow-auto pb-2">
          <template v-for="group in groups" :key="group.title">
            <p class="eyebrow px-4 pb-1.5 pt-3">{{ groupLabel(group.title) }}</p>
            <ul>
              <li
                v-for="cmd in group.items"
                :id="`palette-${flat.indexOf(cmd)}`"
                :key="cmd.id"
                role="option"
                :aria-selected="cmd === flat[selected]"
                class="flex h-9 cursor-pointer items-center gap-3 border-l-[3px] pl-[13px] pr-4 text-[13.5px]"
                :class="cmd === flat[selected] ? 'border-live bg-selected' : 'border-transparent'"
                @click="choose(cmd)"
                @mousemove="selected = flat.indexOf(cmd)"
              >
                <component
                  :is="cmd.icon ?? (group.title === 'Recent' ? History : CornerDownLeft)"
                  class="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span class="truncate font-medium">{{ commandTitle(cmd) }}</span>
                <span v-if="cmd.detail" class="min-w-0 flex-1 truncate text-[12.5px] text-muted-foreground">
                  {{ cmd.detail }}
                </span>
                <kbd v-if="cmd.chord" class="ml-auto shrink-0 font-sans text-xs text-muted-foreground">
                  {{ formatChord(cmd.chord, mac) }}
                </kbd>
              </li>
            </ul>
          </template>
          <p v-if="flat.length === 0" class="px-4 py-6 text-center text-sm text-muted-foreground">
            {{ $t("palette.empty", { query }) }}
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-4 border-t bg-muted px-4 py-2 text-[11.5px] text-muted-foreground">
          <span><kbd class="font-sans">↑↓</kbd> {{ $t("palette.hintMove") }}</span>
          <span><kbd class="font-sans">↵</kbd> {{ $t("palette.hintOpen") }}</span>
          <span><kbd class="font-sans">esc</kbd> {{ $t("palette.hintClose") }}</span>
        </div>
      </div>
    </div>
  </Teleport>
</template>
