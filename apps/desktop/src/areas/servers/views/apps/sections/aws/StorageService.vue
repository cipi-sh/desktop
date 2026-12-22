<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";

import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";

import Check from "../../../../ui/Check.vue";
import CopyText from "../../../../ui/CopyText.vue";
import Field from "../../../../ui/Field.vue";
import TagInput from "../../../../ui/TagInput.vue";
import Kept from "./Kept.vue";
import { folderProblem, prefixProblem, type AppAws } from "./read";
import { useAws } from "./useAws";

const props = defineProps<{ aws: AppAws }>();
const { name, busy, set, unset } = useAws();
const storage = computed(() => props.aws.storage ?? null);
const on = computed(() => !!storage.value?.attached);
const wordpress = computed(() => props.aws.target?.startsWith("wp-") ?? false);

const open = ref<string[]>([]);
const force = ref(false);
watch(() => storage.value?.public, (now) => (open.value = [...(now ?? [])]), { immediate: true });
const changed = computed(() => open.value.join() !== (storage.value?.public ?? []).join());
const save = (): Promise<boolean> =>
  set("storage", { public: open.value, ...(!on.value && force.value ? { force: true } : {}) }, on.value ? "Set what anyone may read in the bucket" : `Keep the files of ${name} on S3`, on.value ? "Saved" : "Its files go to its bucket");
const turnOff = (): Promise<boolean> =>
  unset("storage", `Put the files of ${name} back on the server`, "Its files go to the server's disk again", {
    title: `Put the files of ${name} back on the server's disk?`,
    body: "New files are written on the server again. The bucket and what is in it stay, and nothing is copied back.",
    action: "Turn it off",
    calm: true,
  });

const copy = reactive({ from: "", to: "", tried: false });
const problems = computed(() => ({ from: folderProblem(copy.from.trim(), props.aws.target), to: copy.to.trim() ? prefixProblem(copy.to.trim()) : null }));
async function sync(): Promise<void> {
  copy.tried = true;
  if (problems.value.from || problems.value.to) return;
  const body = { ...(copy.from.trim() ? { from: copy.from.trim() } : {}), ...(copy.to.trim() ? { to: copy.to.trim() } : {}) };
  if (await set("storage/sync", body, `Copy files of ${name} to its bucket`, "The files are in the bucket")) Object.assign(copy, { from: "", to: "", tried: false });
}
</script>

<template>
  <div class="max-w-[640px] space-y-4">
    <p v-if="storage?.bucket" class="text-[13px]"><span class="text-muted-foreground">Bucket</span> <CopyText class="ml-2 align-bottom" :value="storage.bucket" label="the bucket" /></p>
    <p v-else class="text-[13px] leading-relaxed text-muted-foreground">A bucket of its own, reached over HTTPS only. Deleted and replaced files are kept for 30 days. Files already on the server are not moved, but can be copied afterwards.</p>
    <Field v-slot="{ id }" label="Folders anyone may read" hint="Everything else in the bucket is private. Empty means all of it is.">
      <TagInput :id="id" v-model="open" label="Folders anyone may read" placeholder="media/" :check="prefixProblem" :max="10" />
    </Field>
    <Check v-if="!on" v-model="force" label="Replace AWS keys the app already has" hint="Without this, an app with keys of its own is left alone." />
    <div class="flex flex-wrap gap-2">
      <Button v-if="!on || changed" variant="outline" size="sm" :disabled="busy()" @click="save">{{ on ? "Save the folders" : storage ? "Turn it on again" : "Keep its files on S3" }}</Button>
      <Button v-if="on" variant="outline" size="sm" :disabled="busy()" @click="turnOff">Turn it off</Button>
    </div>
  </div>
  <form v-if="storage" class="max-w-[640px] space-y-3 border-t pt-5" @submit.prevent="sync">
    <div>
      <h4 class="text-[13px] font-medium">Copy files that are on the server</h4>
      <p class="mt-0.5 text-xs leading-relaxed text-muted-foreground">Nothing is deleted on either side. A copy that stops goes on from there when run again.</p>
    </div>
    <div class="grid items-start gap-4 md:grid-cols-2">
      <Field v-slot="{ id, invalid }" label="Folder" hint="Inside the app's shared folder." :error="copy.tried ? problems.from : null">
        <Input :id="id" v-model="copy.from" class="font-mono text-[12.5px]" :placeholder="wordpress ? 'wp-content/uploads' : 'storage/app/public'" spellcheck="false" :aria-invalid="invalid" />
      </Field>
      <Field v-slot="{ id, invalid }" label="To this folder of the bucket" optional :error="copy.tried ? problems.to : null">
        <Input :id="id" v-model="copy.to" class="font-mono text-[12.5px]" :placeholder="wordpress ? 'wp-content/uploads/' : 'media/'" spellcheck="false" :aria-invalid="invalid" />
      </Field>
    </div>
    <Button type="submit" variant="outline" size="sm" :disabled="busy()">Copy them</Button>
  </form>
  <Kept v-if="storage && !on" service="storage">The bucket is still there with its files; one that holds files is not deleted.</Kept>
</template>
