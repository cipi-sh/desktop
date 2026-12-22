<script setup lang="ts">
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";

import Check from "../../../../ui/Check.vue";
import Field from "../../../../ui/Field.vue";
import Section from "../../../../ui/Section.vue";
import TagInput from "../../../../ui/TagInput.vue";
import { useActions } from "../../../../useServer";
import { useApp } from "../../useApp";
import type { Performance, Source } from "./rules";

/** What a browser is told so that a page shows sooner. */
const props = defineProps<{ source: Source }>();
const emit = defineEmits<{ edit: [(source: Source) => void] }>();
const { name, path, data } = useApp();
const { run, isBusy } = useActions();

const now = computed<Performance>(() => props.source.performance ?? {});
const images = computed(() => now.value.images ?? []);
const set = (patch: Performance): void => emit("edit", (source) => void (source.performance = { ...source.performance, ...patch }));
const format = (which: string, on: boolean): void => set({ images: on ? [...images.value, which] : images.value.filter((f) => f !== which) });
const key = data("optimizer/images");
const make = (): Promise<boolean> => run(key, (api) => api.post(path("optimizer", "images"), { formats: images.value.join(",") }), { label: `Make smaller images for ${name}`, done: "The smaller images are made" });
</script>

<template>
  <Section title="Performance" description="Written into the pages as they leave, without touching the app.">
    <div class="space-y-5">
      <div>
        <Check :model-value="!!now.lazy_images" label="Load images when they come into view" @update:model-value="set({ lazy_images: $event })" />
        <label v-if="now.lazy_images" class="ml-[26px] mt-2 flex items-center gap-2 text-[13px] text-muted-foreground">
          but the first
          <Input :model-value="String(now.eager_images ?? 1)" class="h-8 w-14 text-right text-foreground" inputmode="numeric" aria-label="Images loaded at once" @update:model-value="set({ eager_images: Math.min(20, Math.max(0, Math.floor(Number($event) || 0))) })" />
          of a page at once
        </label>
      </div>
      <div>
        <Check :model-value="!!now.defer_scripts" label="Run scripts after the page is read" hint="They no longer hold up what a visitor sees." @update:model-value="set({ defer_scripts: $event })" />
        <div v-if="now.defer_scripts" class="ml-[26px] mt-2 max-w-lg">
          <p class="mb-1.5 text-[13px] text-muted-foreground">Leave these as they are, by a part of their address:</p>
          <TagInput :model-value="now.defer_keep ?? []" label="Scripts left as they are" placeholder="jquery, /js/critical.js" @update:model-value="set({ defer_keep: $event })" />
        </div>
      </div>
      <Check :model-value="!!now.preconnect" label="Connect early to the other hosts a page uses" hint="Fonts, a CDN, analytics." @update:model-value="set({ preconnect: $event })" />
      <div>
        <p class="text-[13px] font-medium">Smaller images for the browsers that take them</p>
        <p class="mt-0.5 text-xs leading-relaxed text-muted-foreground">The .jpg and .png stay, and nginx serves the copy beside them when there is one.</p>
        <div class="mt-2.5 flex flex-wrap items-center gap-x-6 gap-y-2">
          <Check v-for="which in ['webp', 'avif']" :key="which" :model-value="images.includes(which)" :label="`.${which}`" @update:model-value="format(which, $event)" />
          <Button v-if="images.length" variant="outline" size="sm" :disabled="isBusy(key)" @click="make"><Spinner v-if="isBusy(key)" class="size-4" />Make the copies now</Button>
        </div>
      </div>
      <Field v-slot="{ id }" label="Critical CSS" optional hint="A file of the app, from its current release: what the first screen needs, written into the page.">
        <Input :id="id" :model-value="now.critical_css ?? ''" class="max-w-lg font-mono text-[12.5px]" placeholder="resources/css/critical.css" spellcheck="false" @update:model-value="set({ critical_css: $event.trim() })" />
      </Field>
    </div>
  </Section>
</template>
