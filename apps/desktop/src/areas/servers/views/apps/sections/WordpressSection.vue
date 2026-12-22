<script setup lang="ts">
import { ArrowUpRight, CircleHelp, Database, LogIn, PackageX } from "lucide-vue-next";
import { computed, ref } from "vue";

import Button from "@/components/ui/Button.vue";
import EmptyState from "@/components/ui/EmptyState.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useToast } from "@/composables/useToast";
import { openInBrowser } from "@/ipc/client";
import { toastOnError } from "@/lib/toastActions";

import { count } from "../../../lib/format";
import Check from "../../../ui/Check.vue";
import CopyText from "../../../ui/CopyText.vue";
import Field from "../../../ui/Field.vue";
import FormDialog from "../../../ui/FormDialog.vue";
import Remote from "../../../ui/Remote.vue";
import RowMenu from "../../../ui/RowMenu.vue";
import { useActions, useFormErrors, useServerData } from "../../../useServer";
import { toServerError } from "../../../api";
import SectionLink from "../SectionLink.vue";
import { useApp } from "../useApp";
import ServerLink from "./parts/ServerLink.vue";
import Items from "./wordpress/Items.vue";
import { isNotWordpress, lacksWpCli, type Kind, type Wordpress } from "./wordpress/read";
import Snapshots from "./wordpress/Snapshots.vue";

/** The WordPress of the app: its core, plugins and themes, updated after a snapshot and put back when the site breaks. */
const { name, path, data } = useApp();
const { run, isBusy } = useActions();
const toast = useToast();

const from = useServerData<Wordpress | { missing: "wordpress" | "wp-cli" }>(data("wordpress"), async (api) => {
  try {
    const read = await api.get<Wordpress & { wordpress?: boolean; wp_cli?: boolean }>(path("wordpress"), { timeout: 90 });
    if (read.wordpress === false) return { missing: "wordpress" };
    return read.wp_cli === false ? { missing: "wp-cli" } : read;
  } catch (e) {
    const { message } = toServerError(e);
    if (isNotWordpress(message)) return { missing: "wordpress" };
    if (lacksWpCli(message)) return { missing: "wp-cli" };
    throw e;
  }
});
const wp = computed(() => (from.data.value && !("missing" in from.data.value) ? from.data.value : null));
const byGit = computed(() => wp.value?.managed === "git");
const may = computed(() => !!wp.value?.can_update && !byGit.value);
const job = data("wordpress/change");
const busy = computed(() => isBusy(job));
const refresh = [data("wordpress"), data("wordpress/snapshots"), "wordpress"];
const working = ref<string[]>([]);

const NAMES = { core: "the core", plugins: "plugins", themes: "themes", all: "everything" };
function update(what: keyof typeof NAMES, only: string[] = [], snapshot = true): void {
  const rows = what === "plugins" || what === "themes" ? (wp.value?.[what] ?? []) : [];
  working.value = only.length ? only : rows.filter((item) => item.update === "available").map((item) => item.name);
  const said = only.length === 1 ? only[0] : only.length ? count(only.length, what === "themes" ? "theme" : "plugin") : NAMES[what];
  void run(job, (api) => api.post(path("wordpress", "update"), { what, ...(only.length ? { only } : {}), ...(snapshot ? {} : { no_snapshot: true }) }), {
    label: `Update ${said} of ${name}`,
    done: `${said.charAt(0).toUpperCase()}${said.slice(1)} updated`,
    refresh,
    accepted: () => (everything.value = false),
    after: () => (working.value = []),
  }).then((accepted) => {
    if (!accepted) working.value = [];
  });
}
const updateDatabase = (): Promise<boolean> => run(job, (api) => api.post(path("wordpress", "update-db")), { label: `Update the database of ${name}`, done: "The database is up to date", refresh });

const everything = ref(false);
const snapshot = ref(true);

const entering = ref(false);
const user = ref("");
const link = ref("");
const errors = useFormErrors(["user"]);
/** The link is good once and for a minute, so it is opened at once and only shown when that fails. */
function enter(): void {
  link.value = "";
  void run(data("wordpress/login"), (api) => api.post<{ url?: string }>(path("wordpress", "login"), user.value.trim() ? { user: user.value.trim() } : {}), {
    label: `Sign in to ${name}`,
    form: errors,
    after: (reply) => {
      const url = String((reply.data as { url?: string } | undefined)?.url ?? "");
      openInBrowser(url).then(
        () => {
          entering.value = false;
          toast.success("wp-admin is open in your browser");
        },
        () => (link.value = url),
      );
    },
  });
}
</script>

<template>
  <Remote v-slot="{ data: read }" :from="from" what="WordPress" height="420px">
    <EmptyState v-if="'missing' in read && read.missing === 'wordpress'" :icon="CircleHelp" title="WordPress is not here" description="No wp-load.php is where this app's pages are served from. Once WordPress is put there, its core, plugins and themes are listed here." />
    <EmptyState v-else-if="'missing' in read" :icon="PackageX" title="WP-CLI is not on this server" description="It reads and updates WordPress. It is installed once, for every app.">
      <ServerLink class="text-[13px]" to="services?tab=packages">Install it from the server's packages</ServerLink>
    </EmptyState>
    <template v-else>
      <div class="flex flex-wrap items-center gap-x-6 gap-y-4 border bg-card p-5">
        <div class="min-w-56 flex-1">
          <p class="font-display text-lg font-semibold">WordPress <span class="tnum">{{ read.version ?? "" }}</span></p>
          <p class="mt-0.5 text-[13px]" :class="read.core_update ? 'text-warning' : 'text-muted-foreground'">
            <template v-if="read.core_update">{{ read.core_update.version }} is out<template v-if="read.core_update.type">, a {{ read.core_update.type }} update</template></template>
            <template v-else>The latest</template>
          </p>
          <button v-if="read.site_url" type="button" class="mt-1 inline-flex items-center gap-1 font-mono text-[12.5px] text-muted-foreground hover:text-foreground" @click="toastOnError('Could not open the site', () => openInBrowser(read.site_url ?? ''))">
            {{ read.site_url.replace(/^https?:\/\//, "") }}<ArrowUpRight class="size-3.5" />
          </button>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" @click="((link = ''), errors.clear(), (entering = true))"><LogIn /> Sign in to wp-admin</Button>
          <template v-if="may">
            <Button v-if="read.core_update" variant="outline" size="sm" :disabled="busy" @click="update('core')">Update the core</Button>
            <Button v-if="read.updates" variant="outline" size="sm" :disabled="busy" @click="((snapshot = true), (everything = true))"><Spinner v-if="busy" class="size-4" />Update everything</Button>
            <RowMenu name="WordPress" :busy="busy" :actions="[{ label: 'Update the database', icon: Database, run: updateDatabase }]" />
          </template>
        </div>
      </div>

      <InfoBanner v-if="byGit" variant="info">Its code comes from a repository, so updates are made there and arrive with <SectionLink section="deploy">a deploy</SectionLink>. One made on the server would be undone by the next.</InfoBanner>
      <InfoBanner v-else-if="!read.can_update" variant="info">Its files cannot be changed from here, so this page only shows what waits for an update.</InfoBanner>

      <Items v-for="kind in ['plugins', 'themes'] as Kind[]" :key="kind" :kind="kind" :items="read[kind] ?? []" :may="may" :busy="busy" :working="busy ? working : []" @update="update(kind, $event)" />
      <Snapshots :may="may" :busy="busy" :job="job" :refresh="refresh" />
    </template>

    <FormDialog v-model:open="everything" title="Update everything?" :action="snapshot ? 'Update everything' : 'Update without a snapshot'" :danger="!snapshot" @submit="update('all', [], snapshot)">
      <p class="text-[13px] leading-relaxed text-muted-foreground">{{ count(wp?.updates ?? 0, "update") }}: core, plugins and themes. If the site does not answer afterwards, it is put back by itself.</p>
      <Check v-model="snapshot" label="Take a snapshot first" hint="The database, and the files that are touched. Without it there is nothing to go back to." />
    </FormDialog>
    <FormDialog v-model:open="entering" title="Sign in to wp-admin" action="Open wp-admin" :busy="isBusy(data('wordpress/login'))" :errors="errors" @submit="enter">
      <p class="text-[13px] leading-relaxed text-muted-foreground">No password is asked or kept. The link is good once, for a minute, and is noted in the server's history.</p>
      <Field v-slot="{ id, invalid }" label="As" optional hint="A user name or an email of the site. Left empty, its first administrator." :error="errors.fields.value.user">
        <Input :id="id" v-model="user" autocomplete="off" spellcheck="false" :aria-invalid="invalid" />
      </Field>
      <InfoBanner v-if="link" variant="warning">The browser could not be opened. Copy the link and use it within a minute: <CopyText :value="link" label="the link" block /></InfoBanner>
    </FormDialog>
  </Remote>
</template>
