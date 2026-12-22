<script setup lang="ts">
import { Check, Trash2 } from "lucide-vue-next";
import { nextTick, shallowRef, watch } from "vue";

import ConfirmDialog from "@/components/ui/ConfirmDialog.vue";

import { asked } from "./confirm";
import ConfirmByName from "./ConfirmByName.vue";

/** Shows the questions of `confirm()`. Mounted once, by the area's sidebar.
 *  The last question stays in place while its dialog closes. */
const last = shallowRef(asked.value);
watch(asked, (question) => {
  if (question) last.value = question;
});

/** The button closes the dialog a moment before it says yes, so a closing
 *  counts as a no only once the button has had its turn. */
function onOpen(open: boolean): void {
  const question = asked.value;
  if (!open) void nextTick(() => asked.value === question && question?.answer(false));
}
</script>

<template>
  <ConfirmByName
    v-if="last?.name"
    :open="asked !== null"
    :title="last.title"
    :name="last.name"
    :action="last.action"
    @update:open="onOpen"
    @confirm="asked?.answer(true)"
  >
    {{ last.body }}
  </ConfirmByName>
  <ConfirmDialog
    v-else-if="last"
    :open="asked !== null"
    :title="last.title"
    :confirm-label="last.action"
    :tone="last.calm ? 'primary' : 'danger'"
    :icon="last.icon ?? (last.calm ? Check : Trash2)"
    @update:open="onOpen"
    @confirm="asked?.answer(true)"
  >
    {{ last.body }}
  </ConfirmDialog>
</template>
