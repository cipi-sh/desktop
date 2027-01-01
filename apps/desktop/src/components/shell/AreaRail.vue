<script setup lang="ts">
import { Settings } from "lucide-vue-next";
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import { AREAS } from "@/areas";
import type { Area, AreaId, AreaSignal } from "@/areas/types";
import CipiMark from "@/components/CipiMark.vue";
import TitleBar from "@/components/TitleBar.vue";
import { useDaemon } from "@/composables/useDaemon";
import { cachedUpdateStatus } from "@/ipc/client";
import { formatChord } from "@/lib/shortcuts/format";
import { isMac } from "@/lib/shortcuts/platform";

/**
 * The app's first column: one cell per area, drawn as the cells of Cipi's mark.
 * The area you are in is the lime one, with Ink on it. A cell goes back to the
 * page you left in its area, so switching areas never loses your place.
 */
const route = useRoute();
const router = useRouter();
const mac = isMac();
const { unreachable } = useDaemon();

const current = computed<AreaId>(() => route.meta.area ?? "local");
const lastPath = new Map<AreaId, string>();
router.afterEach((to) => {
  lastPath.set(to.meta.area ?? "local", to.fullPath);
});

const signals = new Map(AREAS.map((area) => [area.id, area.useSignal?.()]));

function signalOf(area: Area): AreaSignal | null {
  if (area.id === "local" && unreachable.value) {
    return { tone: "danger", title: "The local environment is not running" };
  }
  return signals.get(area.id)?.value ?? null;
}

/** The current area's cell goes to its home, any other to where you left it. */
function open(id: AreaId, home: string): void {
  void router.push(current.value === id ? home : (lastPath.get(id) ?? home));
}

/** The first ten have a digit. */
function hintOf(area: Area, index: number): string {
  return index < 10 ? `${area.hint} (${formatChord({ mod: true, alt: true, code: `Digit${(index + 1) % 10}` }, mac)})` : area.hint;
}

const update = ref(false);
onMounted(() => {
  cachedUpdateStatus()
    .then((s) => (update.value = s.available))
    .catch(() => {});
});

const CELL =
  "group relative flex w-full flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium short:gap-[3px] short:py-[5px] tiny:gap-0.5 tiny:py-[3px] leading-none transition-colors focus-visible:outline-offset-[-2px]";
const ACTIVE = "bg-live text-[#14201A]";
const IDLE = "text-rail-foreground hover:bg-white/[0.07] hover:text-[#E6EDE7]";
</script>

<template>
  <div class="flex h-full w-[76px] shrink-0 flex-col bg-rail text-[#F2F4F1] dark:border-r">
    <TitleBar variant="sidebar">
      <div class="flex justify-center pb-4 pt-1 short:pb-2.5">
        <CipiMark :size="30" class="text-[#F2F4F1]" />
      </div>
    </TitleBar>

    <ul class="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1.5 [scrollbar-width:none] short:gap-0.5" data-testid="area-rail">
      <li v-for="(area, i) in AREAS" :key="area.id" :class="area.apart && 'mt-1 border-t border-white/10 pt-1.5 short:mt-0.5 short:pt-1'">
        <button
          type="button"
          :class="[CELL, current === area.id ? ACTIVE : IDLE]"
          :aria-current="current === area.id ? 'page' : undefined"
          :title="hintOf(area, i)"
          :data-testid="`area-${area.id}`"
          @click="open(area.id, area.home)"
        >
          <component :is="area.icon" class="size-[19px] tiny:size-[17px]" aria-hidden="true" />
          {{ area.label }}
          <span
            v-if="signalOf(area)"
            class="absolute right-1.5 top-1.5 grid min-w-2 place-items-center text-[10px] font-bold leading-none"
            :class="{
              'size-2 bg-[#F97066]': signalOf(area)?.tone === 'danger',
              'size-2 bg-[#FBBF24]': signalOf(area)?.tone === 'warning',
              'h-3.5 bg-[#F2F4F1] px-1 text-[#14201A]': signalOf(area)?.tone === 'count',
            }"
            :title="signalOf(area)?.title"
          >
            <template v-if="signalOf(area)?.tone === 'count'">{{ signalOf(area)?.count }}</template>
            <span v-else class="sr-only">{{ signalOf(area)?.title }}</span>
          </span>
        </button>
      </li>
    </ul>

    <div class="px-1.5 pb-2">
      <button
        type="button"
        :class="[CELL, current === 'settings' ? ACTIVE : IDLE]"
        :aria-current="current === 'settings' ? 'page' : undefined"
        data-testid="area-settings"
        @click="open('settings', '/general')"
      >
        <Settings class="size-[19px]" aria-hidden="true" />
        {{ $t("nav.settings") }}
        <span
          v-if="update"
          class="absolute right-1.5 top-1.5 size-2 bg-live"
          :title="$t('sideNav.updateAvailable')"
          data-testid="settings-update"
        >
          <span class="sr-only">{{ $t("sideNav.updateAvailable") }}</span>
        </span>
      </button>
    </div>
  </div>
</template>
