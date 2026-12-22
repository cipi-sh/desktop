<script setup lang="ts">
import { Search, Undo2 } from "lucide-vue-next";
import { computed, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";

import { segment } from "../../api";
import { count } from "../../lib/format";
import { groupSettings, iniProblem, type Ini, type IniSetting } from "../../lib/php";
import Remote from "../../ui/Remote.vue";
import SaveBar from "../../ui/SaveBar.vue";
import Section from "../../ui/Section.vue";
import { useActions, useFormErrors, useServerData } from "../../useServer";

/**
 * The php.ini values of the server, or of one app with `app`. What was
 * changed is kept aside and goes in one save, since every save restarts PHP.
 */
const props = defineProps<{ app?: string }>();

const path = props.app ? `/apps/${segment(props.app)}/ini` : "/php/ini";
const name = props.app ? `apps/${props.app}/ini` : "php/ini";
const ini = useServerData(name, (api) => api.get<Ini>(path));
const { run, isBusy } = useActions();
const errors = useFormErrors();

const typed = ref<Record<string, string>>({});
const filter = ref("");
const settings = computed(() => ini.data.value?.settings ?? []);
const current = (s: IniSetting): string => s.value ?? "";
const changed = computed(() => settings.value.filter((s) => typed.value[s.key] !== undefined && typed.value[s.key] !== "" && typed.value[s.key] !== current(s)));
const problems = computed(() => Object.fromEntries(changed.value.flatMap((s) => (iniProblem(s, typed.value[s.key] ?? "") ? [[s.key, iniProblem(s, typed.value[s.key] ?? "")]] : []))));
const groups = computed(() => {
  const wanted = filter.value.trim().toLowerCase();
  const found = settings.value.filter((s) => !wanted || s.key.includes(wanted) || s.description.toLowerCase().includes(wanted));
  return groupSettings(found);
});
const own = computed(() => settings.value.filter((s) => s.set).length);
const busy = computed(() => isBusy(name));
watch(settings, () => (typed.value = Object.fromEntries(changed.value.map((s) => [s.key, typed.value[s.key] ?? ""]))));

const SOURCE: Record<string, string> = { app: "This app", limit: "The app's limits", server: props.app ? "Server" : "Set here", cipi: "Cipi", default: "PHP", unset: "Nobody" };
const stops = props.app ? "PHP restarts: every app on the same version stops answering for a moment." : "PHP restarts: every PHP app stops answering for a moment.";

function save(): void {
  const values = Object.fromEntries(changed.value.map((s) => [s.key, typed.value[s.key]]));
  void run(name, (api) => api.put(path, { settings: values }), {
    label: props.app ? `Set PHP settings of ${props.app}` : "Set PHP settings",
    confirm: { title: `Save ${count(changed.value.length, "PHP setting")}?`, body: stops, action: "Save and restart PHP", calm: true },
    done: "PHP settings saved",
    refresh: [name],
    form: errors,
    accepted: () => (typed.value = {}),
  });
}

function takeBack(setting: IniSetting): void {
  void run(name, (api) => api.delete(path, { body: { keys: [setting.key] } }), {
    label: `Take back ${setting.key}`,
    confirm: { title: `Take back ${setting.key}?`, body: `It follows ${props.app ? "the server" : "PHP"} again. ${stops}`, action: "Take back", calm: true, icon: Undo2 },
    done: `${setting.key} taken back`,
    refresh: [name],
  });
}
</script>

<template>
  <Section
    title="Settings"
    :description="
      app
        ? 'The php.ini values of this app\'s web requests. It follows the server\'s unless it has its own here; queue workers, artisan and cron always use the server\'s.'
        : 'The php.ini values of the server, for every PHP installed, web requests and command line alike. An app with a value of its own keeps it.'
    "
    flush
  >
    <template #actions>
      <span class="hidden text-xs text-muted-foreground lg:inline">{{ own ? `${own} set here` : app ? "Follows the server" : "All as installed" }}</span>
      <div class="relative w-52">
        <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
        <Input v-model="filter" class="h-8 pl-8 text-[13px]" placeholder="Find a setting" aria-label="Find a setting" />
      </div>
    </template>
    <Remote v-slot="{ data }" :from="ini" what="PHP settings" height="320px" bare>
      <InfoBanner v-if="app && data.fpm === false" class="m-4">This app is not served by PHP-FPM, so a value set here does not reach its requests. Set it for the whole server instead.</InfoBanner>
      <InfoBanner v-if="errors.message.value" variant="destructive" class="m-4">{{ errors.message.value }}</InfoBanner>
      <div v-for="group in groups" :key="group.title" class="border-b last:border-b-0">
        <h4 class="eyebrow bg-muted/50 px-5 py-2">{{ group.title }}</h4>
        <div v-for="setting in group.settings" :key="setting.key" class="flex items-center gap-4 border-t px-5 py-2.5">
          <label :for="`ini-${setting.key}`" class="min-w-0 flex-1">
            <span class="block break-all font-mono text-[12.5px]">{{ setting.key }}</span>
            <span class="block text-xs text-muted-foreground">{{ setting.description }}</span>
          </label>
          <span class="hidden w-28 shrink-0 text-xs md:block" :class="setting.set ? 'text-brand' : 'text-faint'">{{ SOURCE[setting.source] ?? setting.source }}</span>
          <div class="w-40 shrink-0">
            <Select
              v-if="setting.type === 'flag'"
              :id="`ini-${setting.key}`"
              class="w-full"
              :model-value="typed[setting.key] ?? (/^(on|1|true|yes)$/i.test(current(setting)) ? 'On' : 'Off')"
              :disabled="busy"
              :options="[
                { value: 'On', label: 'On' },
                { value: 'Off', label: 'Off' },
              ]"
              @update:model-value="typed[setting.key] = $event"
            />
            <Input
              v-else
              :id="`ini-${setting.key}`"
              class="h-8 font-mono text-[12.5px]"
              :model-value="typed[setting.key] ?? current(setting)"
              :disabled="busy"
              :aria-invalid="!!problems[setting.key]"
              spellcheck="false"
              @update:model-value="typed[setting.key] = String($event).trim()"
            />
            <p v-if="problems[setting.key]" class="mt-1 text-xs text-destructive" role="alert">{{ problems[setting.key] }}</p>
          </div>
          <Button v-if="setting.set" variant="ghost" size="icon" class="size-8 shrink-0" :disabled="busy" :aria-label="`Take back ${setting.key}`" title="Take back: follow the default again" @click="takeBack(setting)"><Undo2 /></Button>
          <span v-else class="size-8 shrink-0" aria-hidden="true" />
        </div>
      </div>
      <p v-if="!groups.length" class="px-5 py-8 text-center text-[13px] text-muted-foreground">No setting matches “{{ filter }}”.</p>
    </Remote>
    <template #note>
      Raising the upload size raises post_max_size and memory_limit with it when they would cap it. nginx has a limit of its own, 256M unless an app says otherwise. open_basedir, disable_functions and the extensions belong to Cipi and are not listed.
    </template>
  </Section>
  <SaveBar :count="changed.length" noun="setting" :busy="busy" :blocked="Object.keys(problems).length > 0" action="Save" @save="save" @discard="typed = {}" />
</template>
