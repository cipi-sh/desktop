<script setup lang="ts">
import { ref } from "vue";

import Field from "@/areas/servers/ui/Field.vue";
import Section from "@/areas/servers/ui/Section.vue";
import Status from "@/areas/servers/ui/Status.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import Select from "@/components/ui/Select.vue";
import Spinner from "@/components/ui/Spinner.vue";

import { hashPassword, verifyPassword, type Algorithm } from "../api";
import { errorText } from "../lib/words";
import Output from "../ui/Output.vue";

const password = ref("");
const algorithm = ref<string>("bcrypt");
const rounds = ref("12");
const made = ref("");
const problem = ref<string | null>(null);
const busy = ref<"make" | "try" | null>(null);

const tried = ref("");
const against = ref("");
const matches = ref<boolean | null>(null);
const trouble = ref<string | null>(null);

async function make(): Promise<void> {
  busy.value = "make";
  problem.value = null;
  try {
    made.value = await hashPassword(password.value, algorithm.value as Algorithm, Number(rounds.value));
  } catch (error) {
    problem.value = errorText(error);
  } finally {
    busy.value = null;
  }
}

async function check(): Promise<void> {
  busy.value = "try";
  matches.value = null;
  trouble.value = null;
  try {
    matches.value = await verifyPassword(tried.value, against.value);
  } catch (error) {
    trouble.value = errorText(error);
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <div class="space-y-6">
    <Section title="Make one" description="To put a password in a seeder or straight in the users table.">
      <form class="space-y-4" @submit.prevent="make">
        <Field v-slot="{ id }" label="Password"><Input :id="id" v-model="password" class="font-mono text-[13px]" autocomplete="off" autofocus /></Field>
        <div class="flex flex-wrap items-center gap-3">
          <SegmentedControl v-model="algorithm" :options="[{ value: 'bcrypt', label: 'bcrypt' }, { value: 'argon2id', label: 'Argon2id' }]" aria-label="Algorithm" />
          <Select v-if="algorithm === 'bcrypt'" v-model="rounds" :options="['4', '10', '12', '13', '14'].map((v) => ({ value: v, label: v === '4' ? '4 rounds, for tests' : v === '12' ? '12 rounds, as Laravel' : `${v} rounds` }))" aria-label="Rounds" />
          <Button type="submit" size="sm" :disabled="!password || busy !== null"><Spinner v-if="busy === 'make'" class="size-4" /> Make the hash</Button>
        </div>
      </form>
      <Output v-if="made || problem" class="mt-4" label="Hash" :value="made" :problem="problem" />
    </Section>
    <Section title="Try one" description="Whether a password is the one of a hash.">
      <form class="space-y-4" @submit.prevent="check">
        <Field v-slot="{ id }" label="Hash" :error="trouble"><Input :id="id" v-model="against" placeholder="$2y$12$…" class="font-mono text-[13px]" /></Field>
        <Field v-slot="{ id }" label="Password"><Input :id="id" v-model="tried" class="font-mono text-[13px]" autocomplete="off" /></Field>
        <div class="flex items-center gap-4">
          <Button type="submit" size="sm" variant="outline" :disabled="!tried || !against.trim() || busy !== null"><Spinner v-if="busy === 'try'" class="size-4" /> Try</Button>
          <Status v-if="matches !== null" :tone="matches ? 'ok' : 'bad'" data-testid="matches">{{ matches ? "It is the password of this hash" : "It is not the password of this hash" }}</Status>
        </div>
      </form>
    </Section>
  </div>
</template>
