<script setup lang="ts">
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";

import type { Config } from "../../../lib/balancer";
import Check from "../../../ui/Check.vue";
import ListEditor from "../../../ui/ListEditor.vue";
import Section from "../../../ui/Section.vue";

/** A part of the site to some servers only. */
const props = defineProps<{ modelValue: Config }>();
const emit = defineEmits<{ "update:modelValue": [Config] }>();
const known = computed(() => props.modelValue.backends.filter((b) => b.id !== undefined));
const set = (routes: Config["routes"]): void => emit("update:modelValue", { ...props.modelValue, routes });
const problem = (path: string): string | null => {
  if (!path.startsWith("/") || path === "/") return "A path such as /api/*";
  return props.modelValue.routes.some((r) => r.path === path) ? `${path} has a route already` : null;
};
const add = (paths: string[]): void => set([...props.modelValue.routes, ...paths.map((path) => ({ path, backends: known.value.slice(0, 1).map((b) => b.id as number) }))]);
function toggle(path: string, id: number, on: boolean): void {
  set(props.modelValue.routes.map((r) => (r.path === path ? { ...r, backends: on ? [...r.backends, id] : r.backends.filter((x) => x !== id) } : r)));
}
</script>

<template>
  <Section title="Routes" description="A part of the site to some servers only, such as an API to those that run it. Everything else goes to all." flush>
    <ul>
      <li v-for="route in modelValue.routes" :key="route.path" class="flex flex-wrap items-center gap-x-6 gap-y-2 border-b px-5 py-3 text-[13px]">
        <span class="w-40 truncate font-mono text-[12.5px] font-medium">{{ route.path }}</span>
        <Check
          v-for="b in known"
          :key="b.id"
          :model-value="route.backends.includes(b.id as number)"
          :disabled="route.backends.length === 1 && route.backends[0] === b.id"
          :label="b.label || b.address"
          @update:model-value="toggle(route.path, b.id as number, $event)"
        />
        <Button variant="ghost" size="sm" class="ml-auto" :aria-label="`Remove the route ${route.path}`" @click="set(modelValue.routes.filter((r) => r.path !== route.path))">Remove</Button>
      </li>
    </ul>
    <div class="p-5"><ListEditor :model-value="[]" label="Add a route" placeholder="/api/*" :check="problem" hint="Then choose the servers it goes to." @update:model-value="add" /></div>
  </Section>
</template>
