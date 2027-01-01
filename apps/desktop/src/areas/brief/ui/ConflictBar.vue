<script setup lang="ts">
import { TriangleAlert } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";

defineProps<{ what: string }>();
const emit = defineEmits<{ theirs: []; mine: [] }>();
</script>

<template>
  <div class="flex items-center gap-3 border-b border-warning/40 bg-warning/10 px-4 py-2 text-[13px]" role="alert" data-testid="brief-conflict">
    <TriangleAlert class="size-4 shrink-0 text-warning" /><span class="flex-1">Something else changed this {{ what }} while you were.</span>
    <Button size="sm" variant="outline" class="h-7" @click="emit('theirs')">Take theirs</Button><Button size="sm" variant="outline" class="h-7" @click="emit('mine')">Keep mine</Button>
  </div>
</template>
