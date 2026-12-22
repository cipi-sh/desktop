<script setup lang="ts">
import { checkState, type MailCheck } from "../../../lib/mailer";
import CopyText from "../../../ui/CopyText.vue";
import Status from "../../../ui/Status.vue";

/** The records a domain needs, and what its DNS says now. */
defineProps<{ records: readonly MailCheck[] }>();
</script>

<template>
  <ul class="border">
    <li v-for="r in records" :key="r.id" class="border-b px-4 py-3 text-[13px] last:border-b-0">
      <div class="flex items-center gap-3">
        <span class="font-medium">{{ r.title }}</span>
        <Status :tone="checkState(r.status).tone">{{ r.status === "ok" ? "In the DNS" : r.status === "skip" ? "Not checked" : "Not right yet" }}</Status>
        <span class="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground" :title="r.detail ?? undefined">{{ r.detail }}</span>
      </div>
      <dl v-if="r.record" class="mt-2 grid grid-cols-[4rem_minmax(0,1fr)] gap-y-1 text-xs">
        <dt class="text-muted-foreground">Name</dt>
        <dd><CopyText :value="r.record.name" label="record name" /></dd>
        <dt class="text-muted-foreground">Type</dt>
        <dd class="font-mono">{{ r.record.type }}</dd>
        <dt class="text-muted-foreground">Value</dt>
        <dd class="min-w-0"><CopyText :value="r.record.value" label="record value" block /></dd>
      </dl>
    </li>
  </ul>
</template>
