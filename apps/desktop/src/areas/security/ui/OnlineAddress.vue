<script setup lang="ts">
import { Globe } from "lucide-vue-next";
import { computed, nextTick, ref } from "vue";

import { useSiteCode } from "@/areas/git/lib/useSiteCode";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import { toastOnError } from "@/lib/toastActions";

import { useSecurity } from "../store";

/** The site online, to ask that one too what it gives away. */
const props = defineProps<{ site: string }>();
const { state, change, scan } = useSecurity();
const { targets } = useSiteCode(() => props.site);

const at = computed(() => state.watch.addresses[props.site] ?? "");
/** Where the servers say it is. */
const known = computed(() => [...(targets.value?.targets ?? [])].filter((t) => !t.previewOf && t.domain).sort((a, b) => Number(b.env === "production") - Number(a.env === "production"))[0]?.domain ?? "");
const editing = ref(false);
const typed = ref("");
const wrong = ref("");
const field = ref<HTMLElement | null>(null);

function edit(): void {
  typed.value = at.value || (known.value ? `https://${known.value}` : "");
  wrong.value = "";
  editing.value = true;
  void nextTick(() => field.value?.querySelector("input")?.select());
}
async function keep(): Promise<void> {
  let url = "";
  if (typed.value.trim()) {
    try {
      const u = new URL(/^https?:\/\//i.test(typed.value.trim()) ? typed.value.trim() : `https://${typed.value.trim()}`);
      if (!u.hostname.includes(".")) throw new Error();
      url = u.origin;
    } catch {
      wrong.value = "That is not an address. It looks like https://example.com.";
      return;
    }
  }
  const { [props.site]: _, ...others } = state.watch.addresses;
  editing.value = false;
  await toastOnError("Couldn't keep the address", async () => {
    await change({ addresses: url ? { ...others, [props.site]: url } : others });
    if (url) await scan([props.site]);
  });
}
</script>

<template>
  <form v-if="editing" ref="field" class="flex items-center gap-2" @submit.prevent="keep" @keydown.esc="editing = false">
    <Input v-model="typed" class="h-8 w-64 font-mono text-[12.5px]" placeholder="https://example.com" aria-label="The address of the site online" :aria-invalid="!!wrong" :title="wrong" data-testid="online-address" />
    <Button size="sm">Look there too</Button>
    <span v-if="wrong" class="text-[12.5px] text-destructive">{{ wrong }}</span>
  </form>
  <button v-else type="button" class="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground" data-testid="online" @click="edit"><Globe class="size-3.5 shrink-0" /><span class="truncate">{{ at ? `Looks at ${at.replace(/^https?:\/\//, "")} too` : "Look at it online too" }}</span></button>
</template>
