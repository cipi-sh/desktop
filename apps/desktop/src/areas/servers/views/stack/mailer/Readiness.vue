<script setup lang="ts">
import { ListChecks } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";

import { checkState, type MailCheck } from "../../../lib/mailer";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useServerData } from "../../../useServer";

/** What the big mailboxes look at before they accept a message. It asks the DNS
 *  and tries port 25, so once the mailer is there it waits to be asked. */
const props = defineProps<{ auto?: boolean }>();
const check = useServerData("mailer/check", (api) => api.get<{ server?: MailCheck[]; ready?: boolean }>("/mailer/check", { timeout: 60 }), { immediate: props.auto });
const rows = computed(() => check.data.value?.server ?? []);
const asked = computed(() => props.auto || check.data.value !== null || check.refreshing.value || check.loading.value || !!check.error.value);
</script>

<template>
  <Section title="Can this server send mail" description="What the big mailboxes look at before they accept a message from a server." flush>
    <template #actions><Button variant="outline" size="sm" :disabled="check.refreshing.value || check.loading.value" @click="check.refresh()"><ListChecks /> {{ check.data.value ? "Check again" : "Check" }}</Button></template>
    <p v-if="!asked" class="px-5 py-5 text-[13px] text-muted-foreground">Not checked yet. It asks the DNS, the blocklists and port 25, which takes a few seconds.</p>
    <Remote v-else v-slot="{ data }" :from="check" what="Mail checks" height="220px" bare>
      <ul>
        <li v-for="row in rows" :key="row.id" class="flex gap-4 border-b px-5 py-2.5 text-[13px] last:border-b-0">
          <Status class="w-24 shrink-0" :tone="checkState(row.status).tone">{{ checkState(row.status).word }}</Status>
          <span class="w-36 shrink-0 font-medium">{{ row.title }}</span>
          <span class="min-w-0 flex-1">
            <span class="break-words text-muted-foreground">{{ row.detail }}</span>
            <span v-if="row.fix" class="selectable mt-0.5 block">{{ row.fix }}</span>
          </span>
        </li>
      </ul>
      <p v-if="data.ready === false" class="border-t px-5 py-3 text-[13px] text-muted-foreground">Many providers close port 25 (AWS, Vultr and IONOS do). Mail can still leave through a relay, an SMTP service that delivers for you, set in Service.</p>
    </Remote>
  </Section>
</template>
