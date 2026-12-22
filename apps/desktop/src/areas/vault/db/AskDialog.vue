<script setup lang="ts">
import { CircleHelp, TriangleAlert } from "lucide-vue-next";
import {
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from "reka-ui";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import { cn } from "@/lib/utils";

import { useAsked } from "./ask";

/** Shows the question of `ask()`. One of these is on each page that asks. */
const asked = useAsked();
const typed = ref("");
watch(asked, () => (typed.value = ""));

/** What the dialog shows while it closes, too. */
const shown = ref(asked.value);
watch(asked, (now) => {
  if (now) shown.value = now;
});
const ready = computed(() => !shown.value?.typeName || typed.value.trim() === shown.value.typeName);
const danger = computed(() => shown.value?.tone !== "primary");

function submit(): void {
  if (ready.value) asked.value?.answer(true);
}
</script>

<template>
  <AlertDialogRoot :open="!!asked" @update:open="!$event && asked?.answer(false)">
    <AlertDialogPortal>
      <AlertDialogOverlay class="fixed inset-0 z-[70] rounded-window bg-black/50 animate-fade-in" />
      <AlertDialogContent
        v-if="shown"
        class="fixed left-1/2 top-1/2 z-[70] w-[calc(100%-2rem)] max-w-[480px] -translate-x-1/2 -translate-y-1/2 border bg-card text-card-foreground animate-fade-in focus:outline-none"
        data-testid="ask"
      >
        <form @submit.prevent="submit">
          <div class="flex items-start gap-4 px-5 py-5">
            <span
              :class="
                cn(
                  'grid size-10 shrink-0 place-items-center ring-1',
                  danger ? 'bg-destructive/10 text-destructive ring-destructive/30' : 'bg-selected text-brand ring-brand/30',
                )
              "
            >
              <component :is="danger ? TriangleAlert : CircleHelp" class="size-4" aria-hidden="true" />
            </span>
            <div class="min-w-0 flex-1 pt-0.5">
              <AlertDialogTitle class="text-[17px] font-semibold leading-snug">{{ shown.title }}</AlertDialogTitle>
              <AlertDialogDescription class="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                {{ shown.body }}
              </AlertDialogDescription>
              <ul v-if="shown.lines?.length" class="mt-3 max-h-40 overflow-y-auto border bg-background">
                <li
                  v-for="(line, i) in shown.lines"
                  :key="i"
                  :class="cn('selectable line-clamp-3 border-b px-3 py-2 last:border-b-0', shown.code ? 'break-words font-mono text-[12px]' : 'text-[12.5px]')"
                >
                  {{ line }}
                </li>
              </ul>
              <label v-if="shown.typeName" class="mt-4 block text-[13px]">
                Type <code class="font-mono font-semibold">{{ shown.typeName }}</code> to go on
                <Input v-model="typed" class="mt-1.5 font-mono" autofocus autocomplete="off" spellcheck="false" />
              </label>
            </div>
          </div>
          <div class="flex items-center justify-end gap-2 border-t bg-background px-5 py-4">
            <AlertDialogCancel as-child><Button variant="outline">Cancel</Button></AlertDialogCancel>
            <Button type="submit" :variant="danger ? 'destructive' : 'default'" :disabled="!ready">
              {{ shown.confirmLabel }}
            </Button>
          </div>
        </form>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
