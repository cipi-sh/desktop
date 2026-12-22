<script setup lang="ts">
import { ChevronRight } from "lucide-vue-next";
import { ref } from "vue";

import { onDay, plural } from "../lists";
import FieldRow from "./FieldRow.vue";

/** The passwords a login had before, folded until someone needs one. */
defineProps<{ itemId: string; history: readonly number[] }>();
const open = ref(false);
</script>

<template>
  <section>
    <button
      type="button"
      class="flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground hover:text-foreground"
      :aria-expanded="open"
      data-testid="old-passwords"
      @click="open = !open"
    >
      <ChevronRight class="size-4 transition-transform" :class="open && 'rotate-90'" aria-hidden="true" />
      {{ plural(history.length, "earlier password") }}
    </button>
    <div v-if="open" class="mt-2 border bg-card">
      <FieldRow
        v-for="(at, n) in history"
        :key="at"
        :item-id="itemId"
        :field="`history:${n}`"
        :label="`Until ${onDay(at)}`"
        :value="null"
      />
    </div>
  </section>
</template>
