<script setup lang="ts">
import { FolderTree, Plus, X } from "lucide-vue-next";
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";

import { cn } from "@/lib/utils";

import { focusSearch } from "../listState";
import { sessionPath } from "../open";
import { condition, tabNames, useSessions, type Session } from "../sessions";

/** A tab for each open server, under its whole name. There is no strip until
 *  there is something to switch between. */
const route = useRoute();
const router = useRouter();
const { sessions, close } = useSessions();

const current = computed(() => (route.name === "ssh-session" ? String(route.params.key) : null));
const names = computed(() => tabNames(sessions.value));
const strip = ref<HTMLElement | null>(null);

/** The tab in use is always in sight, also when it was opened from elsewhere. */
watch(
  [current, () => sessions.value.length, names],
  async () => {
    await nextTick();
    strip.value?.querySelector('[data-current="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  },
  { immediate: true },
);
function onWheel(event: WheelEvent): void {
  if (!strip.value || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
  strip.value.scrollLeft += event.deltaY;
}

function neighbour(session: Session): string {
  const at = sessions.value.findIndex((s) => s.key === session.key);
  const next = sessions.value[at + 1] ?? sessions.value[at - 1];
  return next ? sessionPath(next.key) : "/ssh";
}
function shut(session: Session): void {
  const next = neighbour(session);
  const here = current.value === session.key;
  close(session);
  if (here) void router.replace(next);
}

/** A tab can also close by itself, when its shell ends. */
watch(
  () => sessions.value.map((s) => s.key),
  (keys, before) => {
    if (!current.value || keys.includes(current.value)) return;
    const at = before.indexOf(current.value);
    const next = keys[Math.min(at, keys.length - 1)];
    void router.replace(next ? sessionPath(next) : "/ssh");
  },
);

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== "Tab" || !event.ctrlKey || event.metaKey || event.altKey || sessions.value.length === 0) return;
  event.preventDefault();
  event.stopPropagation();
  const keys = sessions.value.map((s) => s.key);
  const at = keys.indexOf(current.value ?? "");
  const step = event.shiftKey ? -1 : 1;
  const next = at < 0 ? (step > 0 ? 0 : keys.length - 1) : (at + step + keys.length) % keys.length;
  void router.push(sessionPath(keys[next]));
}
onMounted(() => globalThis.addEventListener("keydown", onKeydown, { capture: true }));
onUnmounted(() => globalThis.removeEventListener("keydown", onKeydown, { capture: true }));

function another(): void {
  void router.push("/ssh");
  focusSearch();
}
</script>

<template>
  <div v-if="sessions.length" class="flex h-10 shrink-0 items-stretch border-b bg-card" data-testid="ssh-tabs">
    <div
      ref="strip"
      class="flex min-w-0 items-stretch overflow-x-auto [scrollbar-width:none]"
      role="tablist"
      aria-label="Open servers"
      @wheel.passive="onWheel"
    >
      <div
        v-for="s in sessions"
        :key="s.key"
        :data-session="s.key"
        :data-current="current === s.key"
        :class="
          cn(
            'group/tab relative flex max-w-[280px] shrink-0 items-center border-r',
            current === s.key ? 'bg-background' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
          )
        "
        @mousedown.middle.prevent="shut(s)"
      >
        <span
          v-if="current === s.key"
          :class="cn('absolute inset-x-0 top-0 h-0.5', s.environment === 'production' ? 'bg-destructive' : 'bg-live')"
          aria-hidden="true"
        />
        <RouterLink
          :to="sessionPath(s.key)"
          role="tab"
          :aria-selected="current === s.key"
          :title="`${s.name}\n${s.address}\n${condition(s).word}`"
          class="flex h-full min-w-0 flex-1 items-center gap-2 pl-3.5 text-[13px]"
        >
          <span :class="cn('size-2 shrink-0', condition(s).square)" aria-hidden="true" />
          <FolderTree v-if="s.view === 'files'" class="size-3.5 shrink-0" aria-label="Files" />
          <span :class="cn('truncate', current === s.key && 'font-semibold')">{{ names.get(s.key) }}</span>
          <span v-if="s.environment === 'production'" class="sr-only">Production</span>
        </RouterLink>
        <button
          type="button"
          :class="
            cn(
              'mx-1 grid size-6 shrink-0 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:opacity-100',
              current === s.key ? '' : 'opacity-0 group-hover/tab:opacity-100',
            )
          "
          :aria-label="`Disconnect from ${s.name}`"
          title="Disconnect"
          @click="shut(s)"
        >
          <X class="size-3.5" />
        </button>
      </div>
    </div>
    <button
      type="button"
      class="grid w-10 shrink-0 place-items-center text-muted-foreground hover:bg-accent/50 hover:text-foreground"
      aria-label="Open another server"
      title="Open another server"
      @click="another"
    >
      <Plus class="size-4" />
    </button>
  </div>
</template>
