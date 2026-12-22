<script setup lang="ts">
import { Languages as Icon, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import Input from "@/components/ui/Input.vue";

import { count } from "../../../../lib/format";
import Check from "../../../../ui/Check.vue";
import Field from "../../../../ui/Field.vue";
import Section from "../../../../ui/Section.vue";
import TagInput from "../../../../ui/TagInput.vue";
import { globProblem, languageProblem, type Optimizer, type Source, type Translations } from "./rules";
import Texts from "./Texts.vue";

/** The site in other languages, a folder each, from texts that are filled in here. */
const props = defineProps<{ source: Source; live: Optimizer; busy: boolean }>();
const emit = defineEmits<{ edit: [(source: Source) => void]; apply: [] }>();

const used = computed(() => props.source.translations ?? null);
/** Only a language that was applied has texts on the server. */
const applied = computed(() => props.live.source?.translations?.languages ?? []);
const chosen = ref<string | null>(applied.value[0] ?? null);
const open = computed(() => (chosen.value && used.value?.languages?.includes(chosen.value) ? chosen.value : null));
const set = (patch: Partial<Translations>): void => emit("edit", (source) => void (source.translations = { source: "en", languages: [], ...source.translations, ...patch }));
</script>

<template>
  <Section v-if="!used" title="Languages" flush>
    <EmptyState :icon="Icon" title="The site has the one language it is written in" description="Other languages can be served as /en/, /de/ and so on: the same pages, with their texts replaced from a list you fill. The app does not have to know.">
      <template #action><Button variant="outline" size="sm" @click="set({})">Serve other languages</Button></template>
    </EmptyState>
  </Section>
  <template v-else>
    <Section title="Languages" description="The same pages under a folder for each language. A text that is not translated stays as the app wrote it.">
      <template #actions><Button variant="ghost" size="sm" class="text-destructive hover:text-destructive" @click="emit('edit', (source) => delete source.translations)"><Trash2 /> Stop translating</Button></template>
      <div class="space-y-5">
        <div class="grid gap-4 md:grid-cols-[9rem_minmax(0,1fr)]">
          <Field v-slot="{ id, invalid }" label="Written in" :error="used.source && languageProblem(used.source) ? 'Like en or pt-br.' : null">
            <Input :id="id" :model-value="used.source ?? ''" class="font-mono text-[12.5px]" placeholder="it" :aria-invalid="invalid" @update:model-value="set({ source: $event.trim().toLowerCase() })" />
          </Field>
          <Field v-slot="{ id }" label="Also served in">
            <TagInput :id="id" :model-value="used.languages ?? []" label="Also served in" placeholder="en, de, pt-br" :check="languageProblem" @update:model-value="set({ languages: $event })" />
          </Field>
        </div>
        <Field v-slot="{ id }" label="Pages that are not translated" optional>
          <TagInput :id="id" :model-value="used.skip ?? []" label="Pages that are not translated" placeholder="/admin/*, /api/*" :check="globProblem" @update:model-value="set({ skip: $event })" />
        </Field>
        <div class="space-y-2.5">
          <Check :model-value="used.alternates !== false" label="Tell search engines about each language" @update:model-value="set({ alternates: $event ? undefined : false })" />
          <Check :model-value="used.collect === true" label="Collect texts that are not translated yet" hint="As visitors meet them. They are listed below, ready to be filled in." @update:model-value="set({ collect: $event ? true : undefined })" />
        </div>
      </div>
    </Section>

    <Section v-if="used.languages?.length" title="Texts" flush>
      <template #actions>
        <div class="flex border" role="tablist" aria-label="Language">
          <button v-for="code in used.languages" :key="code" type="button" role="tab" :aria-selected="code === open" class="flex h-8 items-center gap-1.5 border-r px-3 text-[13px] last:border-r-0" :class="code === open ? 'bg-selected font-medium' : 'bg-card text-muted-foreground hover:text-foreground'" @click="chosen = code">
            <span class="font-mono text-[12.5px]">{{ code }}</span>
            <span v-if="live.summary?.translations?.[code] !== undefined" class="text-xs text-muted-foreground">{{ count(live.summary.translations[code], "text") }}</span>
          </button>
        </div>
      </template>
      <Texts v-if="open" :key="open" :language="open" :from="used.source ?? ''" :collects="!!live.enabled && !!live.source?.translations?.collect" :busy="busy" @apply="emit('apply')" />
      <p v-else class="px-5 py-8 text-center text-[13px] text-muted-foreground">Choose a language to see its texts.</p>
    </Section>
  </template>
</template>
