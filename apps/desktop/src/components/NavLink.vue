<script setup lang="ts">
import { computed } from "vue";
import { RouterLink, useRoute } from "vue-router";

import type { NavItem } from "@/components/shell/types";

/**
 * One sidebar row. The page you are on has a lime edge and the soft lime fill;
 * the others stay muted until hovered. Colour is kept for real status.
 *
 * The right-hand slot shows at most one of, in priority order:
 *
 * `badge`, a count. When `onBadgeClick` is set, clicking it runs that instead
 * of navigating the row (a mouse shortcut: keyboard users reach the same place
 * through the row), and `badgeTitle` gives it its tooltip.
 *
 * `state`, an "on"/"off" mark for a feature toggle.
 *
 * `warn`, an amber square on a row that needs attention (e.g. Doctor when an
 * OS privilege is unelevated), titled by `warnTitle`.
 *
 * `count`, how many things the page lists: plain figures, not news.
 */
const props = defineProps<NavItem>();

const route = useRoute();

const within = (path: string): boolean => route.path === path || route.path.startsWith(`${path}/`);
/** With `exact`, a prefix link does not light up on the pages below it. */
const active = computed(() =>
  props.exact ? route.path === props.to : within(props.to) && !props.except?.some(within),
);

function handleBadge(e: MouseEvent): void {
  if (!props.onBadgeClick) return;
  e.stopPropagation();
  e.preventDefault();
  props.onBadgeClick();
}
</script>

<template>
  <RouterLink v-slot="{ href, navigate }" :to="to" custom>
    <a
      :href="href"
      :aria-current="active ? 'page' : undefined"
      class="group flex h-[34px] items-center gap-2.5 border-l-[3px] pl-[17px] pr-4 text-[13.5px] transition-colors focus-visible:outline-offset-[-2px]"
      :class="
        active
          ? 'border-live bg-selected font-semibold text-foreground'
          : 'border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground'
      "
      @click="navigate"
    >
      <span
        v-if="dot"
        class="mx-1 size-2 shrink-0"
        :class="{ 'bg-live': dot === 'ok', 'bg-destructive': dot === 'bad', 'bg-faint/50': dot === 'idle' }"
        aria-hidden="true"
      />
      <component
        :is="icon"
        v-else-if="icon"
        class="size-4 shrink-0 transition-colors"
        :class="active ? 'text-brand' : 'text-muted-foreground group-hover:text-foreground'"
      />
      <span class="min-w-0 truncate">{{ label }}</span>
      <span
        v-if="badge && badge > 0"
        data-testid="nav-badge"
        class="ml-auto flex h-[18px] shrink-0 items-center bg-secondary px-1.5 font-mono text-[11px] font-medium text-foreground tabular-nums"
        :class="[onBadgeClick ? 'cursor-pointer hover:bg-border' : '', active ? 'bg-background' : '']"
        :title="onBadgeClick ? badgeTitle : undefined"
        @click="handleBadge"
      >
        {{ badge > 99 ? "99+" : badge }}
      </span>
      <span
        v-else-if="state"
        data-testid="nav-state"
        class="ml-auto flex h-[18px] shrink-0 items-center px-1.5 text-[11px] font-semibold"
        :class="state === 'on' ? 'bg-selected text-success' : 'bg-destructive/15 text-destructive'"
      >
        {{ state === "on" ? $t("common.on") : $t("common.off") }}
      </span>
      <span v-else-if="warn" data-testid="nav-warn" class="ml-auto size-2 shrink-0 bg-warning" :title="warnTitle">
        <span class="sr-only">{{ warnTitle ?? $t("navLink.needsAttention") }}</span>
      </span>
      <span v-else-if="count" data-testid="nav-count" class="ml-auto shrink-0 font-mono text-[11px] text-faint tabular-nums">
        {{ count }}
      </span>
    </a>
  </RouterLink>
</template>
