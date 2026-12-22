<script setup lang="ts">
import { Plus, Trash2 } from "lucide-vue-next";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import Section from "../../../../ui/Section.vue";
import TagInput from "../../../../ui/TagInput.vue";
import { addressProblem, pathProblem, type IpRule } from "./rules";

/** Who may open a part of the app, and who gets nothing of it. */
defineProps<{ rules: readonly IpRule[]; max: number }>();
const emit = defineEmits<{ change: [(rules: IpRule[]) => void] }>();

const TYPES: { value: IpRule["type"]; label: string }[] = [
  { value: "deny", label: "Refuse" },
  { value: "allow", label: "Allow only" },
];
const set = (i: number, patch: Partial<IpRule>): void => emit("change", (rules) => void Object.assign(rules[i], patch));
const opened = (rule: IpRule): boolean => (rule.except ?? []).includes("/cipi/*");
</script>

<template>
  <Section title="Addresses" description="Addresses that get nothing, or a part of the app that only some may open. Who is refused gets a 403." :count="rules.length" flush>
    <template #actions>
      <Button variant="outline" size="sm" :disabled="rules.length >= max" @click="emit('change', (all) => void all.push({ type: 'deny', path: '/*', ips: [] }))"><Plus /> Add rule</Button>
    </template>
    <p v-if="!rules.length" class="px-5 py-6 text-[13px] text-muted-foreground">No rule: every address reaches every path.</p>
    <ul v-else class="divide-y">
      <li v-for="(rule, i) in rules" :key="i" class="flex items-start gap-2 px-5 py-3">
        <div class="grid min-w-0 flex-1 grid-cols-[7rem_minmax(0,1fr)] items-start gap-2 lg:grid-cols-[7rem_minmax(0,1fr)_auto_13rem]">
          <Select :model-value="rule.type" :options="TYPES" class="h-9 text-[13px]" aria-label="What the rule does" @update:model-value="set(i, { type: $event as IpRule['type'] })" />
          <TagInput :model-value="rule.ips" :label="rule.type === 'deny' ? 'Addresses refused' : 'Addresses allowed'" placeholder="203.0.113.7, 198.51.100.0/24" :check="addressProblem" @update:model-value="set(i, { ips: $event })" />
          <span class="flex h-9 items-center text-[13px] text-muted-foreground max-lg:justify-end">on</span>
          <Input :model-value="rule.path" class="h-9 font-mono text-[12.5px]" :class="pathProblem(rule.path) ? 'border-destructive' : ''" aria-label="Path" placeholder="/admin/*" spellcheck="false" @update:model-value="set(i, { path: $event.trim() })" />
          <template v-if="rule.type === 'allow'">
            <span class="flex h-9 items-center text-[13px] text-muted-foreground max-lg:justify-end">Not on</span>
            <div class="lg:col-span-3">
              <TagInput :model-value="rule.except ?? []" label="Paths that stay open to everyone" placeholder="/admin/health" :check="pathProblem" @update:model-value="set(i, { except: $event })" />
              <p v-if="rule.path === '/*' && !opened(rule)" class="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                This closes the whole app. Certificates still renew, but a Git webhook comes from your provider's addresses:
                <button type="button" class="font-medium text-foreground underline underline-offset-4 hover:text-brand" @click="set(i, { except: [...(rule.except ?? []), '/cipi/*'] })">leave /cipi/* open</button>
              </p>
            </div>
          </template>
        </div>
        <Button variant="ghost" size="icon" class="size-9 text-muted-foreground hover:text-destructive" :aria-label="`Remove the rule on ${rule.path}`" @click="emit('change', (all) => void all.splice(i, 1))"><Trash2 /></Button>
      </li>
    </ul>
  </Section>
</template>
