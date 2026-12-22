<script setup lang="ts">
import { ArrowDownToLine, ArrowUpFromLine, ChevronDown, ChevronRight, FolderOpen, Trash2, X } from "lucide-vue-next";
import { computed, ref } from "vue";

import { cn, humaniseBytes } from "@/lib/utils";

import { joinPath, timeLeft } from "../lib";
import type { Session } from "../sessions";
import { fraction, outcome, unit, useTransfers, type Transfer } from "../transfers";

/** What is being copied, and what was: it stays until it is put away. */
const props = defineProps<{ session: Session }>();

const { transfers, cancel, clear } = useTransfers();
const mine = computed(() => transfers.value.filter((t) => t.session === props.session.key));
const running = computed(() => mine.value.filter((t) => t.progress.state === "running").length);
const shown = ref(true);
const detailed = ref<string | null>(null);

const ICONS = { upload: ArrowUpFromLine, download: ArrowDownToLine, delete: Trash2 };

function line(t: Transfer): string {
  const p = t.progress;
  if (p.state !== "running") return outcome(t);
  if (!p.files) return `Counting ${unit(t.kind)}s`;
  const files = p.files > 1 ? `${p.files_done} of ${p.files} ${unit(t.kind)}s` : "";
  if (t.kind === "delete") return files;
  const bytes = `${humaniseBytes(p.bytes_done)} of ${humaniseBytes(p.bytes)}`;
  const speed = t.speed > 0 ? `${humaniseBytes(Math.round(t.speed))}/s` : "";
  return [files, bytes, speed, timeLeft(p.bytes - p.bytes_done, t.speed)].filter(Boolean).join(", ");
}
const bad = (t: Transfer): boolean => t.progress.state === "failed" || t.progress.failed > 0;

async function reveal(t: Transfer): Promise<void> {
  const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
  const show = (path: string) => revealItemInDir(path);
  await (t.items === 1 ? show(joinPath(t.folder, t.label)).catch(() => show(t.folder)) : show(t.folder)).catch(() => {});
}
</script>

<template>
  <section v-if="mine.length" class="shrink-0 border-t bg-card" aria-label="Transfers" data-testid="ssh-transfers">
    <div class="flex h-9 items-center gap-2 pl-3 pr-2 text-[13px]">
      <button type="button" class="flex flex-1 items-center gap-2 text-left" :aria-expanded="shown" @click="shown = !shown">
        <component :is="shown ? ChevronDown : ChevronRight" class="size-4 text-muted-foreground" aria-hidden="true" />
        <span class="font-semibold">Transfers</span>
        <span class="text-xs text-muted-foreground">{{ running ? `${running} running` : "all done" }}</span>
      </button>
      <button
        v-if="running < mine.length"
        type="button"
        class="px-2 text-xs text-muted-foreground hover:text-foreground"
        @click="clear(session.key)"
      >
        Clear finished
      </button>
    </div>
    <ul v-if="shown" class="max-h-[168px] overflow-y-auto border-t">
      <li v-for="t in mine" :key="t.key" class="border-b px-3 py-2 last:border-b-0">
        <div class="flex items-center gap-3">
          <component :is="ICONS[t.kind]" class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div class="min-w-0 flex-1">
            <p class="flex items-baseline gap-2 text-[13px]">
              <span class="truncate font-medium">{{ t.label }}</span>
              <span
                v-if="t.progress.state === 'running' && t.progress.files > 1"
                class="min-w-0 truncate font-mono text-xs text-faint"
                >{{ t.progress.current }}</span
              >
            </p>
            <div
              v-if="t.progress.state === 'running'"
              class="my-1.5 h-1 bg-muted"
              role="progressbar"
              :aria-label="t.label"
              :aria-valuenow="Math.round(fraction(t.progress) * 100)"
              aria-valuemin="0"
              aria-valuemax="100"
            >
              <div class="h-full bg-live transition-[width]" :style="{ width: `${fraction(t.progress) * 100}%` }" />
            </div>
            <p :class="cn('tnum truncate text-xs text-muted-foreground', bad(t) && 'text-destructive')">
              {{ line(t) }}
              <button
                v-if="t.progress.failures.length"
                type="button"
                class="ml-1 underline"
                @click="detailed = detailed === t.key ? null : t.key"
              >
                {{ detailed === t.key ? "Hide" : "See why" }}
              </button>
            </p>
          </div>
          <button
            v-if="t.progress.state === 'running'"
            type="button"
            class="grid size-7 shrink-0 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground"
            :aria-label="`Stop ${t.label}`"
            title="Stop"
            @click="cancel(t)"
          >
            <X class="size-4" />
          </button>
          <button
            v-else-if="t.kind === 'download' && t.progress.state === 'done'"
            type="button"
            class="grid size-7 shrink-0 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label="Show in its folder"
            title="Show in its folder"
            @click="reveal(t)"
          >
            <FolderOpen class="size-4" />
          </button>
        </div>
        <ul v-if="detailed === t.key" class="mt-2 space-y-1 border bg-background px-3 py-2 text-xs">
          <li v-for="f in t.progress.failures" :key="f.name" class="selectable">
            <span class="break-all font-mono">{{ f.name }}</span
            >: <span class="text-muted-foreground">{{ f.reason }}</span>
          </li>
        </ul>
      </li>
    </ul>
  </section>
</template>
