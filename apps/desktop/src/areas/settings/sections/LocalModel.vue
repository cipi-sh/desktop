<script setup lang="ts">
import { Check, Download, Gauge, Trash2, X } from "lucide-vue-next";
import { computed } from "vue";

import { gigabytes, PACES, speedInWords, type Model, type Other, type Step } from "@/areas/site/assistant/localAi";
import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";

/** A model: what it is good at here, and what to do with it. */
const props = defineProps<{ model: Model | Other; best?: boolean; first?: boolean; usable: number; step?: Step; measuring: boolean; busy: boolean }>();
const emit = defineEmits<{ get: []; stop: []; measure: []; remove: [] }>();

const known = computed(() => ("name" in props.model ? props.model : null));
const here = computed(() => !known.value || known.value.here);
const name = computed(() => known.value?.name ?? props.model.id);
const no = computed(() => props.model.fit === "no");
const says = computed(() => {
  if (!known.value && "tools" in props.model && !props.model.tools) return "It cannot use tools, so the assistants cannot work with it.";
  if (here.value && props.model.speed) return speedInWords(props.model.speed);
  if (no.value) return `It takes ${gigabytes(props.model.needs, true)} of memory while it works, and here a model can have ${gigabytes(props.usable, true)}: it will be very slow.`;
  return known.value?.good ?? "You got it on your own.";
});
const percent = computed(() => (props.step?.total ? Math.floor((props.step.done / props.step.total) * 100) : null));
const going = computed(() => {
  const s = props.step;
  if (!s) return "";
  if (!s.total) return "Getting ready";
  return `${s.part === "program" ? "Ollama, which runs it: " : ""}${gigabytes(s.done)} of ${gigabytes(s.total)}`;
});
</script>

<template>
  <li class="flex items-start gap-4 px-4 py-3.5" :class="best && 'bg-selected/60'" :data-testid="`model-${model.id}`">
    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h4 class="text-[14px] font-semibold">{{ name }}</h4>
        <span v-if="known" class="text-xs text-faint">{{ known.maker }}</span>
        <span v-if="best" class="text-xs font-semibold text-brand">{{ first ? "Start with this one" : "The best for this computer" }}</span>
        <span v-if="here" class="flex items-center gap-1 text-xs text-success"><Check class="size-3" />On this computer</span>
      </div>
      <p class="mt-0.5 max-w-[60ch] text-[13px] leading-relaxed text-muted-foreground">{{ says }}</p>
      <div v-if="step" class="mt-2 max-w-[420px]">
        <div class="h-1.5 bg-muted" role="progressbar" :aria-label="`Download of ${name}`" :aria-valuenow="percent ?? undefined" aria-valuemin="0" aria-valuemax="100"><div class="h-full bg-live transition-[width] duration-300" :style="{ width: `${percent ?? 0}%` }" /></div>
        <p class="mt-1 text-xs text-muted-foreground">{{ going }}<template v-if="percent !== null">, {{ percent }}%</template></p>
      </div>
      <p v-else class="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-faint">
        <span>{{ gigabytes(model.size) }} {{ here ? "on the disk" : "to download" }}</span>
        <span v-if="!no">{{ gigabytes(model.needs) }} of memory while it works</span>
        <span v-if="model.pace && !model.speed" :title="PACES[model.pace].says">{{ PACES[model.pace].name }}</span>
        <span v-if="model.fit === 'tight'" title="There is no room for all it could keep in mind, so a long conversation is summed up sooner.">Short memory here</span>
      </p>
    </div>
    <div class="flex shrink-0 items-center gap-1.5">
      <Button v-if="step" size="sm" variant="outline" @click="emit('stop')"><X />Stop</Button>
      <template v-else-if="here">
        <Button size="sm" variant="outline" :disabled="measuring || busy" title="Has it read a page and write a few lines" @click="emit('measure')"><Spinner v-if="measuring" class="size-3.5" /><Gauge v-else />{{ measuring ? "Trying" : model.speed ? "Try again" : "Try its speed" }}</Button>
        <Button size="sm" variant="ghost" class="w-8 px-0 text-muted-foreground" :disabled="measuring" :aria-label="`Remove ${name}`" :title="`Remove ${name}`" @click="emit('remove')"><Trash2 /></Button>
      </template>
      <Button v-else size="sm" :variant="best ? 'default' : 'outline'" :disabled="busy" :data-testid="`get-${model.id}`" @click="emit('get')"><Download />Get it</Button>
    </div>
  </li>
</template>
