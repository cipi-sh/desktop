<script setup lang="ts">
import { computed, ref, watch } from "vue";

import Modal from "@/components/ui/Modal.vue";
import { isMac } from "@/lib/shortcuts/platform";

import { COMMANDS, GROUPS, keysOf, mouse } from "./commands";
import { keyLabel } from "./keys";

/** Every key of the editor. */
const props = defineProps<{ open: boolean }>();
defineEmits<{ "update:open": [boolean] }>();

const mac = isMac();
const query = ref("");
watch(() => props.open, () => (query.value = ""));
const groups = computed(() => {
  const wanted = query.value.trim().toLowerCase();
  const rows = COMMANDS.map((c) => ({ group: c.group as string, title: c.title, keys: keysOf(c, mac).map((k) => keyLabel(k, mac)) })).filter((r) => r.keys.length);
  const all = [...rows, ...mouse(mac).map((m) => ({ group: "With the mouse", title: m.title, keys: [m.keys] }))];
  return [...GROUPS, "With the mouse"]
    .map((title) => ({ title, rows: all.filter((r) => r.group === title && (!wanted || r.title.toLowerCase().includes(wanted) || r.keys.some((k) => k.toLowerCase().includes(wanted)))) }))
    .filter((g) => g.rows.length);
});
</script>

<template>
  <Modal :open="open" title="Keyboard shortcuts of the editor" size="full" @update:open="$emit('update:open', $event)">
    <div data-testid="code-keys">
      <input v-model="query" class="mb-5 h-9 w-full border bg-card px-3 text-[13px] outline-none focus:border-ring" placeholder="Look for a command or a key" aria-label="Look for a command or a key" spellcheck="false" />
      <div class="gap-10 [column-width:360px]">
        <section v-for="group in groups" :key="group.title" class="mb-6 break-inside-avoid">
          <h3 class="mb-1.5 text-[13px] font-semibold">{{ group.title }}</h3>
          <dl>
            <div v-for="row in group.rows" :key="row.title" class="flex items-baseline gap-4 border-t py-1.5 text-[13px]">
              <dt class="min-w-0 flex-1">{{ row.title }}</dt>
              <dd class="flex shrink-0 gap-2 font-mono text-xs text-muted-foreground"><kbd v-for="key in row.keys" :key="key">{{ key }}</kbd></dd>
            </div>
          </dl>
        </section>
      </div>
      <p v-if="!groups.length" class="text-[13px] text-muted-foreground">No command answers to that.</p>
    </div>
  </Modal>
</template>
