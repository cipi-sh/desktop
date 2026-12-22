<script setup lang="ts">
import { computed, onMounted } from "vue";

import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { usePreviousSites } from "@/composables/usePreviousSites";

/** Offers the local folders and sites of Cipi 2, where there are any. */
const emit = defineEmits<{ brought: [] }>();
const { setup, offered, busy, brought, problems, look, bring, dismiss } = usePreviousSites();

const count = (n: number, one: string, many: string): string => (n === 1 ? `1 ${one}` : `${n} ${many}`);
const what = computed(() => {
  const folders = setup.value?.folders.length ?? 0;
  const linked = setup.value?.sites.filter((site) => !site.parked).length ?? 0;
  return [folders && count(folders, "folder", "folders"), linked && count(linked, "linked site", "linked sites")]
    .filter(Boolean)
    .join(" and ");
});

async function start(): Promise<void> {
  await bring();
  if (brought.value) emit("brought");
}

onMounted(look);
</script>

<template>
  <section v-if="offered" class="border bg-card px-4 py-3.5" data-testid="previous-sites">
    <template v-if="!brought">
      <p class="text-[13px] font-semibold">You have {{ what || "sites" }} in Cipi 2</p>
      <p class="mt-1 text-[13px] text-muted-foreground">
        Bring them over with their PHP versions and HTTPS. Your projects stay where they are.
      </p>
    </template>
    <p v-else class="text-[13px] font-semibold">Your sites from Cipi 2 are here</p>

    <ul v-if="problems.length" role="alert" class="mt-2 space-y-1 text-[13px] text-destructive">
      <li v-for="problem in problems" :key="problem">{{ problem }}</li>
    </ul>
    <p v-if="setup?.databases" class="mt-2 text-[13px] text-muted-foreground">
      Its local databases are not brought over. They are still on this Mac: the upgrade guide says how to get them back.
    </p>

    <div class="mt-3 flex gap-2">
      <template v-if="!brought">
        <Button size="sm" :disabled="busy" @click="start">
          <Spinner v-if="busy" class="!size-4" />
          {{ busy ? "Bringing them over…" : "Bring them over" }}
        </Button>
        <Button size="sm" variant="ghost" :disabled="busy" @click="dismiss">Not now</Button>
      </template>
      <Button v-else size="sm" variant="outline" @click="dismiss">Done</Button>
    </div>
  </section>
</template>
