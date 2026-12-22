<script setup lang="ts">
import { CircleCheck, CircleHelp, TriangleAlert, Wrench } from "lucide-vue-next";
import type { Component } from "vue";

import { rowClass, TILE } from "@/components/doctor/styles";
import Button from "@/components/ui/Button.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { LIST_LABEL } from "@/components/ui/styles";
import { useTld } from "@/composables/useTld";
import { permissionCopy, permissionKey } from "@/lib/doctor";
import type { PrivilegeItem } from "@/lib/elevation";
import { cn } from "@/lib/utils";

/** What Cipi needs the computer's password for, once each. */
defineProps<{
  items: PrivilegeItem[];
  selected: string | null;
  canFixAll: boolean;
  /** The in-flight elevation key, e.g. `elevate:all`. */
  busy: string | null;
}>();

const emit = defineEmits<{ select: [key: string]; fixAll: [] }>();
const tld = useTld();

function permissionTile(value: boolean | null): { icon: Component; class: string } {
  if (value === true) return { icon: CircleCheck, class: "border-success/25 bg-selected text-success" };
  if (value === false) return { icon: TriangleAlert, class: "border-warning/25 bg-warning/10 text-warning" };
  return { icon: CircleHelp, class: "bg-muted text-faint" };
}
</script>

<template>
  <section v-if="items.length" role="group" :aria-label="$t('doctor.list.permissions')" data-group="permissions">
    <div class="flex items-end justify-between">
      <p :class="LIST_LABEL">{{ $t("doctor.list.permissions") }}</p>
      <Button
        v-if="canFixAll"
        variant="ghost"
        size="sm"
        class="mb-0.5 h-6 gap-1 px-2 text-xs"
        :disabled="busy !== null"
        data-testid="doctor-fix-all"
        @click="emit('fixAll')"
      >
        <Spinner v-if="busy === 'elevate:all'" class="size-3.5" />
        <Wrench v-else class="size-3.5" />
        {{ $t("doctor.list.fixAll") }}
      </Button>
    </div>
    <div class="flex flex-col gap-1">
      <button
        v-for="item in items"
        :key="item.key"
        type="button"
        :data-key="permissionKey(item.target)"
        :aria-current="selected === permissionKey(item.target) ? 'true' : undefined"
        :class="rowClass(selected === permissionKey(item.target))"
        @click="emit('select', permissionKey(item.target))"
      >
        <span :class="cn(TILE, permissionTile(item.value).class)">
          <component :is="permissionTile(item.value).icon" class="size-4" aria-hidden="true" />
        </span>
        <span class="min-w-0 flex-1">
          <span class="block truncate text-[13px] font-semibold">{{ item.label }}</span>
          <span class="mt-0.5 block truncate text-xs text-muted-foreground">{{ permissionCopy(item, tld).summary }}</span>
        </span>
        <Spinner v-if="busy?.endsWith(`:${item.target}`)" class="size-3.5 shrink-0" />
      </button>
    </div>
  </section>
</template>
