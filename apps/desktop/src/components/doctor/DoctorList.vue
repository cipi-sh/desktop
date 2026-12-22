<script setup lang="ts">
import { CircleX, Info, TriangleAlert } from "lucide-vue-next";
import { type Component, computed } from "vue";

import DoctorPermissions from "@/components/doctor/DoctorPermissions.vue";
import { rowClass, TILE } from "@/components/doctor/styles";
import Spinner from "@/components/ui/Spinner.vue";
import { LIST_LABEL } from "@/components/ui/styles";
import type { Severity } from "@/ipc/types";
import type { FindingGroup } from "@/lib/doctor";
import type { PrivilegeItem } from "@/lib/elevation";
import { cn } from "@/lib/utils";

/**
 * The Doctor list: findings grouped Problems / Warnings / Info, and the system
 * permissions, which come first while one of them waits for the password. Each
 * row is a tinted icon tile, a title and a one-line subtitle; the selected row
 * drives the inspector beside it.
 */
const props = defineProps<{
  groups: FindingGroup[];
  /** True until the first diagnose result arrives. */
  loading: boolean;
  items: PrivilegeItem[];
  selected: string | null;
  /** Show Fix all on the SYSTEM PERMISSIONS label. */
  canFixAll: boolean;
  /** The in-flight elevation key, e.g. `elevate:all`. */
  busy: string | null;
}>();

const emit = defineEmits<{ select: [key: string]; fixAll: [] }>();
const attention = computed(() => props.items.some((item) => item.fixable));
const permissions = computed(() => ({
  items: props.items,
  selected: props.selected,
  canFixAll: props.canFixAll,
  busy: props.busy,
}));

const SEVERITY_TILE: Record<Severity, { icon: Component; class: string }> = {
  fail: { icon: CircleX, class: "border-destructive/25 bg-destructive/10 text-destructive" },
  warn: { icon: TriangleAlert, class: "border-warning/25 bg-warning/10 text-warning" },
  ok: { icon: Info, class: "border-brand/25 bg-selected text-brand" },
};
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto px-3.5 pb-3.5" data-testid="doctor-list">
    <DoctorPermissions v-if="attention" v-bind="permissions" @select="emit('select', $event)" @fix-all="emit('fixAll')" />
    <div v-if="loading" class="flex justify-center py-8"><Spinner class="size-5" /></div>
    <template v-else>
      <section
        v-for="group in groups"
        :key="group.severity"
        role="group"
        :aria-label="group.label"
        :data-group="group.severity"
      >
        <p :class="LIST_LABEL">{{ group.label }} · {{ group.items.length }}</p>
        <div class="flex flex-col gap-1">
          <button
            v-for="{ key, finding } in group.items"
            :key="key"
            type="button"
            :data-key="key"
            :aria-current="selected === key ? 'true' : undefined"
            :class="rowClass(selected === key)"
            @click="emit('select', key)"
          >
            <span :class="cn(TILE, SEVERITY_TILE[finding.severity].class)">
              <component :is="SEVERITY_TILE[finding.severity].icon" class="size-4" aria-hidden="true" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[13px] font-semibold">{{ finding.title }}</span>
              <span class="mt-0.5 block truncate text-xs text-muted-foreground">{{ finding.detail }}</span>
            </span>
          </button>
        </div>
      </section>
    </template>

    <DoctorPermissions v-if="!attention" v-bind="permissions" @select="emit('select', $event)" @fix-all="emit('fixAll')" />
  </div>
</template>
