<script setup lang="ts">
import { stopNativeZoomGesture, isInteractiveTarget, zoomWindow, guessPlatform } from "@/lib/windowZoom";

/**
 * The contextual sidebar's frame, shared by every area: a header the height of
 * the page toolbar (and, like it, a drag region), a scrolling body for the
 * links, and an optional pinned footer. `wide` is for lists of names and
 * addresses; `#search` stays above what scrolls.
 */
defineProps<{ title: string; wide?: boolean }>();

function onDoubleClick(event: MouseEvent): void {
  if (!isInteractiveTarget(event.target)) void zoomWindow(guessPlatform());
}
</script>

<template>
  <nav
    class="flex h-full shrink-0 flex-col border-r bg-sidebar"
    :class="wide ? 'w-[276px]' : 'w-[216px]'"
    :aria-label="title"
  >
    <div
      data-tauri-drag-region="deep"
      class="flex h-14 shrink-0 flex-col justify-center border-b px-5"
      @mousedown="stopNativeZoomGesture"
      @mouseup="stopNativeZoomGesture"
      @dblclick="onDoubleClick"
    >
      <div class="flex items-center gap-2">
        <p class="min-w-0 flex-1 truncate font-display text-[17px] font-bold leading-tight tracking-tight">
          {{ title }}
        </p>
        <slot name="header-end" />
      </div>
      <slot name="status" />
    </div>
    <div v-if="$slots.search" class="shrink-0 px-3 pt-3"><slot name="search" /></div>
    <div class="scrollbar-slim min-h-0 flex-1 overflow-y-auto pb-4" data-testid="nav-main">
      <slot />
    </div>
    <div v-if="$slots.footer" class="shrink-0 border-t py-2" data-testid="nav-pinned">
      <slot name="footer" />
    </div>
  </nav>
</template>
