<script setup lang="ts">
import { Copy, FolderOpen, Globe } from "lucide-vue-next";
import { computed, ref } from "vue";

import SettingRow from "@/components/settings/SettingRow.vue";
import SettingsGroup from "@/components/settings/SettingsGroup.vue";
import AsyncState from "@/components/ui/AsyncState.vue";
import Button from "@/components/ui/Button.vue";
import Switch from "@/components/ui/Switch.vue";
import { useToast } from "@/composables/useToast";
import { openPath, type IpcError } from "@/ipc/client";
import { isMac } from "@/lib/shortcuts/platform";
import { humaniseAgo } from "@/lib/utils";

import { useBrowsers, type Browser } from "../browsers";

/** The extension for the browsers: turning it on, adding it, and who has it.
 *  The page in Passwords and the one in Settings. */
const { now, problem, turn, remove, openPage, refresh } = useBrowsers();
const toast = useToast();

const busy = ref(false);
async function flip(on: boolean): Promise<void> {
  busy.value = true;
  if (!(await turn(on))) toast.error(on ? "Couldn't turn it on" : "Couldn't turn it off", problem.value?.message);
  busy.value = false;
}

const chosen = ref("");
const browser = computed<Browser | undefined>(() => {
  const all = now.value?.browsers ?? [];
  return all.find((b) => b.id === chosen.value) ?? all[0];
});
const connected = (b: Browser): boolean => !!now.value?.pairs.some((p) => p.name.toLowerCase().includes(b.name.toLowerCase().split(" ").pop() ?? ""));

async function tryTo(what: () => Promise<unknown>): Promise<boolean> {
  try {
    await what();
    return true;
  } catch (e) {
    toast.error("That did not work", (e as IpcError).message ?? String(e));
    return false;
  }
}
const copy = async (text: string, what: string): Promise<void> => {
  if (await tryTo(() => navigator.clipboard.writeText(text))) toast.success(`${what} copied`);
};
async function disconnect(id: string, name: string): Promise<void> {
  if (await remove(id)) toast.success(`${name} is disconnected`, "To use it again, connect it from the icon of the extension.");
  else toast.error("Couldn't disconnect it", problem.value?.message);
}
const fileManager = isMac() ? "Finder" : "the file manager";
</script>

<template>
  <AsyncState :loading="!now && !problem" :error="now ? null : (problem?.message ?? null)" @retry="refresh">
    <div v-if="now" class="space-y-7">
      <SettingsGroup label="In your browsers">
        <SettingRow data-setting="browser-passwords" label="Fill in and keep passwords in the browser">
          <template #description>
            An extension of Cipi, beside any password manager you already have. It talks to Cipi on this computer and to nobody
            else.
          </template>
          <template #control>
            <Switch :model-value="now.on" :disabled="busy" aria-label="Fill in and keep passwords in the browser" @update:model-value="flip" />
          </template>
        </SettingRow>
      </SettingsGroup>

      <template v-if="now.on">
        <SettingsGroup v-if="now.pairs.length" label="Connected">
          <SettingRow v-for="p in now.pairs" :key="p.id" :label="p.name" data-testid="browser-pair">
            <template #description>Since {{ new Date(p.since * 1000).toLocaleDateString() }}, used {{ humaniseAgo(p.used) }}</template>
            <template #control><Button size="sm" variant="outline" @click="disconnect(p.id, p.name)">Disconnect</Button></template>
          </SettingRow>
        </SettingsGroup>

        <section>
          <h2 class="text-[11px] font-semibold uppercase tracking-[0.6px] text-faint">Add the extension</h2>
          <p v-if="!browser" class="mt-2 border bg-card px-[18px] py-4 text-[13px] text-muted-foreground">
            None of the browsers it works with is on this computer: Chrome, Chromium, Edge, Brave, Arc, Opera, Vivaldi, Firefox,
            LibreWolf or Zen.
          </p>
          <div v-else class="mt-2 border bg-card">
            <div class="flex flex-wrap gap-1 border-b p-2" role="tablist" aria-label="Browser">
              <button
                v-for="b in now.browsers"
                :key="b.id"
                type="button"
                role="tab"
                :aria-selected="b.id === browser.id"
                class="flex items-center gap-1.5 px-3 py-1.5 text-[13px]"
                :class="b.id === browser.id ? 'bg-selected font-semibold' : 'text-muted-foreground hover:text-foreground'"
                @click="chosen = b.id"
              >
                <Globe class="size-3.5" aria-hidden="true" /> {{ b.name }}
                <span v-if="connected(b)" class="size-1.5 rounded-full bg-primary" title="Connected" />
              </button>
            </div>
            <ol class="list-inside list-decimal space-y-4 px-[18px] py-4 text-[13px] leading-relaxed marker:font-semibold" data-testid="browser-steps">
              <template v-if="browser.family === 'chrome'">
                <li>
                  Open the extensions of {{ browser.name }}, and turn on <b>Developer mode</b> at the top right.
                  <span class="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" @click="tryTo(() => openPage(browser!.id))">Open {{ browser.name }}</Button>
                    <Button size="sm" variant="ghost" @click="copy(browser!.page, 'Address')"><Copy /> {{ browser.page }}</Button>
                  </span>
                </li>
                <li>
                  Drag the folder <b>Cipi Passwords</b> from {{ fileManager }} onto that page. Or choose <b>Load unpacked</b> there, and
                  pick the folder.
                  <span class="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" @click="tryTo(() => openPath(now!.folder))"><FolderOpen /> Show the folder</Button>
                    <Button size="sm" variant="ghost" @click="copy(now!.folder, 'Path')"><Copy /> Copy its path</Button>
                  </span>
                </li>
              </template>
              <template v-else>
                <li>
                  In {{ browser.name }}, go to this address.
                  <span class="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" @click="tryTo(() => openPage(browser!.id))">Open {{ browser.name }}</Button>
                    <Button size="sm" variant="ghost" @click="copy(browser!.page, 'Address')"><Copy /> {{ browser.page }}</Button>
                  </span>
                </li>
                <li>
                  Choose <b>Load Temporary Add-on</b>, and pick <b>manifest.json</b> in the folder <b>Cipi Passwords</b>.
                  <span class="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" @click="tryTo(() => openPath(now!.folder))"><FolderOpen /> Show the folder</Button>
                    <Button size="sm" variant="ghost" @click="copy(now!.folder, 'Path')"><Copy /> Copy its path</Button>
                  </span>
                </li>
              </template>
              <li>Press the icon of Cipi in the toolbar, then <b>Connect</b>. Cipi shows a number: allow it if the two are the same.</li>
            </ol>
            <p class="border-t px-[18px] py-3 text-[12.5px] leading-relaxed text-muted-foreground">
              <template v-if="browser.family === 'chrome'">
                Leave the folder where it is: {{ browser.name }} reads the extension from there, and a new version of Cipi updates it. If
                {{ browser.name }} asks about extensions in developer mode when it starts, keep this one.
              </template>
              <template v-else>
                {{ browser.name }} forgets a temporary add-on when it closes: you add it again in the same way. It stays connected to
                Cipi. Firefox keeps only extensions signed by Mozilla, and this one is not there yet.
              </template>
            </p>
          </div>
        </section>

        <SettingsGroup label="When you don't want it">
          <SettingRow label="Turn it off in the browser">
            <template #description>
              The switch is the first thing under its icon, or press {{ isMac() ? "⌥⇧O" : "Alt+Shift+O" }}. Off, it adds nothing to any page and asks Cipi nothing. You
              can also turn it off for one site.
            </template>
          </SettingRow>
        </SettingsGroup>
      </template>
      <p class="text-[13px] leading-relaxed text-muted-foreground">
        Safari is not covered: it takes only extensions that come inside an app from Apple's tools. There, use the copy buttons in
        Passwords.
      </p>
    </div>
  </AsyncState>
</template>
