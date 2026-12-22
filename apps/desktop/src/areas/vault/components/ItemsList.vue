<script setup lang="ts">
import { CalendarClock, Check, Star } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";

import type { ItemSummary, Project } from "../api";
import { ENVIRONMENTS } from "../kinds";
import { expiry, shortDetail } from "../lists";
import KindTile from "./KindTile.vue";

/**
 * The items as a list box: one is open beside it, some may be ticked. The
 * arrows are handled by the page, so they work from the search field too.
 */
const props = defineProps<{
  items: readonly ItemSummary[];
  current: string | null;
  ticked: ReadonlySet<string>;
  projects: ReadonlyMap<string, Project>;
  /** Whether to say which project each item is in. */
  withProject: boolean;
  label: string;
}>();
const emit = defineEmits<{
  open: [string];
  /** The box of a row. */
  tick: [string];
  /** Cmd-click: this row as well as the open one. */
  tickToo: [string];
  /** Shift-click: every row up to this one. */
  tickTo: [string];
  act: [ItemSummary];
}>();

const list = ref<HTMLElement | null>(null);

function secondLine(item: ItemSummary): string {
  const project = props.withProject && item.project_id ? props.projects.get(item.project_id)?.name : "";
  return [shortDetail(item), project].filter(Boolean).join(" · ");
}

const expiring = computed(() => {
  const out = new Map<string, { text: string; past: boolean }>();
  for (const item of props.items) {
    if (!item.expires_on) continue;
    const said = expiry(item.expires_on);
    if (said.soon) out.set(item.id, said);
  }
  return out;
});

function onClick(event: MouseEvent, item: ItemSummary): void {
  if (event.shiftKey) emit("tickTo", item.id);
  else if (event.metaKey || event.ctrlKey) emit("tickToo", item.id);
  else if (props.ticked.size) emit("tick", item.id);
  else emit("open", item.id);
}

function reveal(): void {
  if (!props.current) return;
  list.value?.querySelector(`#item-${CSS.escape(props.current)}`)?.scrollIntoView?.({ block: "nearest" });
}
watch(
  () => props.current,
  () => void nextTick(reveal),
  { immediate: true },
);

defineExpose({ focus: () => list.value?.focus(), reveal });
</script>

<template>
  <ul
    ref="list"
    role="listbox"
    tabindex="0"
    aria-multiselectable="true"
    class="group/list space-y-px p-2 outline-none"
    :aria-label="label"
    :aria-activedescendant="current ? `item-${current}` : undefined"
    data-testid="items-list"
  >
    <li
      v-for="item in items"
      :id="`item-${item.id}`"
      :key="item.id"
      role="option"
      :aria-selected="ticked.size ? ticked.has(item.id) : item.id === current"
      class="group flex h-[54px] scroll-my-2 cursor-default items-center gap-3 border px-2 [contain-intrinsic-size:auto_54px] [content-visibility:auto]"
      :class="
        (ticked.size ? ticked.has(item.id) : item.id === current)
          ? 'border-brand/45 bg-selected group-focus-visible/list:border-brand'
          : 'border-transparent hover:bg-accent/60'
      "
      @click="onClick($event, item)"
      @dblclick="emit('act', item)"
    >
      <span class="relative shrink-0">
        <KindTile :kind="item.kind" :active="!ticked.size && item.id === current" />
        <button
          type="button"
          tabindex="-1"
          class="absolute inset-0 grid place-items-center border opacity-0 group-hover:opacity-100"
          :class="[
            ticked.has(item.id) ? 'border-brand bg-brand text-brand-foreground' : 'border-input bg-card text-transparent',
            ticked.size && '!opacity-100',
          ]"
          :aria-label="`Select ${item.name}`"
          @click.stop="emit('tick', item.id)"
          @dblclick.stop
        >
          <Check class="size-4" aria-hidden="true" />
        </button>
      </span>
      <span class="min-w-0 flex-1">
        <span class="block truncate text-[13.5px] font-medium leading-5">{{ item.name }}</span>
        <span class="block truncate text-xs leading-[18px] text-muted-foreground">{{ secondLine(item) }}</span>
      </span>
      <CalendarClock
        v-if="expiring.has(item.id)"
        class="size-4 shrink-0"
        :class="expiring.get(item.id)?.past ? 'text-destructive' : 'text-warning'"
        :aria-label="expiring.get(item.id)?.text"
      />
      <Star v-if="item.favorite" class="size-3.5 shrink-0 fill-current text-faint" aria-label="Favourite" />
      <span
        v-if="item.environment === 'production'"
        class="size-2 shrink-0 bg-destructive"
        :title="ENVIRONMENTS.production"
        role="img"
        aria-label="Production"
      />
    </li>
  </ul>
</template>
