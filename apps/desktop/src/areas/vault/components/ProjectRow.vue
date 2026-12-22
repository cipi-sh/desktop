<script setup lang="ts">
import { AtSign, Copy, KeyRound, Plug, Timer } from "lucide-vue-next";
import { computed } from "vue";
import { useRouter } from "vue-router";

import Button from "@/components/ui/Button.vue";

import { copyCode, copyField, mainField } from "../actions";
import type { ItemSummary } from "../api";
import { codeName } from "../codes";
import { canConnect, connectTo } from "../connect";
import { ENGINES } from "../kinds";
import { expiry, shortDetail } from "../lists";
import EnvironmentMark from "./EnvironmentMark.vue";
import KindTile from "./KindTile.vue";

/** An item on its project's page, with what is done with it most. */
const props = defineProps<{ item: ItemSummary; current: boolean; via?: string }>();
const emit = defineEmits<{ open: [] }>();

const router = useRouter();
const main = computed(() => mainField(props.item.kind));
const token = computed(() => (props.item.expires_on ? expiry(props.item.expires_on) : null));
const under = computed(() =>
  [props.item.engine && ENGINES[props.item.engine], shortDetail(props.item)].filter(Boolean).join(" · "),
);
</script>

<template>
  <li
    class="flex min-h-[52px] items-center gap-1 border-b pr-2 transition-colors last:border-b-0"
    :class="current ? 'bg-selected' : 'hover:bg-accent/50'"
  >
    <button
      type="button"
      class="flex min-w-0 flex-1 items-center gap-3 self-stretch py-1.5 pl-2.5 pr-2 text-left focus-visible:outline-offset-[-2px]"
      :aria-current="current || undefined"
      @click="emit('open')"
    >
      <KindTile :kind="item.kind" :active="current" />
      <span class="min-w-0 flex-1">
        <span class="flex items-center gap-2.5">
          <span class="truncate text-[13.5px] font-medium leading-5">{{ item.name }}</span>
          <EnvironmentMark :environment="item.environment" />
        </span>
        <span v-if="under || via" class="block truncate text-xs leading-[18px] text-muted-foreground">
          {{ under }}<template v-if="via"
            ><span class="text-faint">{{ under ? " · " : "" }}through {{ via }}</span></template
          >
        </span>
      </span>
      <span
        v-if="token"
        class="shrink-0 text-xs"
        :class="token.past ? 'font-medium text-destructive' : token.soon ? 'font-medium text-warning' : 'text-muted-foreground'"
        >{{ token.text }}</span
      >
    </button>
    <Button v-if="canConnect(item.kind)" variant="outline" size="sm" :aria-label="`Connect to ${item.name}`" @click="connectTo(item, router)"
      ><Plug /> Connect</Button
    >
    <template v-else>
      <Button
        v-if="item.kind === 'login' && item.detail"
        variant="ghost"
        size="icon"
        class="size-8 text-muted-foreground"
        :aria-label="`Copy the username of ${item.name}`"
        title="Copy the username"
        @click="copyField(item.id, 'username')"
        ><AtSign
      /></Button>
      <Button
        v-if="item.codes.length"
        variant="ghost"
        size="icon"
        class="size-8 text-muted-foreground"
        :aria-label="`Copy the one-time code of ${item.name}`"
        :title="item.codes.length > 1 ? `Copy the code ${codeName(item.codes, 0)}` : 'Copy the one-time code'"
        @click="copyCode(item.id, 0, codeName(item.codes, 0))"
        ><Timer
      /></Button>
      <Button
        v-if="main"
        variant="ghost"
        size="icon"
        class="size-8 text-muted-foreground"
        :aria-label="`Copy the ${main.label.toLowerCase()} of ${item.name}`"
        :title="`Copy the ${main.label.toLowerCase()}`"
        @click="copyField(item.id, main.key, main.label)"
        ><Copy v-if="item.kind === 'ssh_key'" /><KeyRound v-else
      /></Button>
    </template>
  </li>
</template>
