<script setup lang="ts">
import { ArrowRight, Lock, RotateCw } from "lucide-vue-next";
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { RouterLink } from "vue-router";

import SettingsGroup from "@/components/settings/SettingsGroup.vue";
import TldCard from "@/components/settings/TldCard.vue";
import Button from "@/components/ui/Button.vue";
import DialogFrame from "@/components/ui/DialogFrame.vue";
import Input from "@/components/ui/Input.vue";
import Spinner from "@/components/ui/Spinner.vue";
import { useDaemon } from "@/composables/useDaemon";
import { MAX_PORT, MIN_PORT, useFallbackPorts } from "@/composables/useFallbackPorts";
import { useTld } from "@/composables/useTld";
import { useToast } from "@/composables/useToast";
import { daemonInfo, dumpsStatus } from "@/ipc/client";
import { portFromAddr } from "@/lib/settings";

/** The ending of the local domains, and the ports everything answers on. */
const { t } = useI18n();
const toast = useToast();
const tld = useTld();
const { connected, report, refresh: refreshStatus } = useDaemon();
const running = computed(() => connected.value === true);
const busy = ref<string | null>(null);

onMounted(() => {
  if (running.value) void loadApplicationPorts();
});
// Reload the editable port values whenever the daemon comes up.
watch(running, (up) => {
  if (up) void loadApplicationPorts();
});

// ── application ports (HTTP/HTTPS fallback, DNS, mail, dumps) ──
const { applyAndRestart, validate: validateFallbackPorts, validateLoopback } =
  useFallbackPorts();
const fbHttp = ref("");
const fbHttps = ref("");
const dnsPort = ref("");
const mailPort = ref("");
const dumpsPort = ref("");
// The values last loaded from / saved to the daemon, to detect a real change.
const fbHttpSaved = ref("");
const fbHttpsSaved = ref("");
const dnsPortSaved = ref("");
const mailPortSaved = ref("");
const dumpsPortSaved = ref("");
const applicationPortsOpen = ref(false);

/** The five port inputs in drawn order; `web` marks the HTTP/HTTPS pair. */
const portFields = computed(() => [
  {
    id: "ap-http",
    label: "HTTP",
    model: fbHttp,
    aria: t("settings.general.ports.httpAria"),
    placeholder: "8080",
    web: true,
  },
  {
    id: "ap-https",
    label: "HTTPS",
    model: fbHttps,
    aria: t("settings.general.ports.httpsAria"),
    placeholder: "8443",
    web: true,
  },
  {
    id: "ap-dns",
    label: "DNS",
    model: dnsPort,
    aria: t("settings.general.ports.dnsAria"),
    placeholder: "1053",
    web: false,
  },
  {
    id: "ap-mail",
    label: t("settings.general.ports.mail"),
    model: mailPort,
    aria: t("settings.general.ports.mailAria"),
    placeholder: "2525",
    web: false,
  },
  {
    id: "ap-dumps",
    label: t("settings.general.ports.dumps"),
    model: dumpsPort,
    aria: t("settings.general.ports.dumpsAria"),
    placeholder: "2304",
    web: false,
  },
]);

/**
 * Loads the five ports and snapshots them as saved. HTTP/HTTPS and DNS come from
 * `daemonInfo`, dumps from its own status call, mail from the live report. DNS
 * prefers the configured `dns_port` and falls back to the bound address (always
 * present, even on an older daemon that omits `dns_port`). A failed fetch clears
 * its fields so stale ports can't be shown or re-saved.
 */
async function loadApplicationPorts(): Promise<void> {
  try {
    const info = await daemonInfo();
    fbHttp.value = info.fallback_http ? String(info.fallback_http) : "";
    fbHttps.value = info.fallback_https ? String(info.fallback_https) : "";
    const dp = info.dns_port || portFromAddr(report.value?.dns_addr);
    dnsPort.value = dp ? String(dp) : "";
  } catch {
    fbHttp.value = "";
    fbHttps.value = "";
    dnsPort.value = "";
  }
  try {
    const d = await dumpsStatus();
    dumpsPort.value = d.port ? String(d.port) : "";
  } catch {
    dumpsPort.value = "";
  }
  const mp = report.value?.mail?.port;
  mailPort.value = mp ? String(mp) : "";
  fbHttpSaved.value = fbHttp.value;
  fbHttpsSaved.value = fbHttps.value;
  dnsPortSaved.value = dnsPort.value;
  mailPortSaved.value = mailPort.value;
  dumpsPortSaved.value = dumpsPort.value;
}

// The mail port lives in the status report, which can lag the first paint by one
// poll. Fill it once it arrives, but only while the field is still untouched.
watch(
  () => report.value?.mail?.port,
  (p) => {
    if (p != null && mailPort.value === "" && mailPortSaved.value === "") {
      mailPort.value = String(p);
      mailPortSaved.value = String(p);
    }
  },
);

// Same for DNS against an older daemon that omits `dns_port` from `daemonInfo`:
// backfill from the bound `dns_addr` once the report arrives, while untouched.
watch(
  () => report.value?.dns_addr,
  (addr) => {
    const p = portFromAddr(addr);
    if (p && dnsPort.value === "" && dnsPortSaved.value === "") {
      dnsPort.value = String(p);
      dnsPortSaved.value = String(p);
    }
  },
);

// macOS port forwarder is pinned to the current HTTP/HTTPS ports, so lock those
// inputs until the user un-elevates (Doctor). Only fires on macOS (Linux reports null).
// DNS/mail/dumps are unaffected and stay editable.
const portsElevated = computed(() => report.value?.port_redirect === true);
const webPortsChanged = computed(
  () => fbHttp.value !== fbHttpSaved.value || fbHttps.value !== fbHttpsSaved.value,
);
/** While elevated the web ports are pinned and never submitted, so a stale web
 *  delta must not turn Save on (or get snapshotted as if applied). */
const applicationPortsChanged = computed(
  () =>
    (!portsElevated.value && webPortsChanged.value) ||
    dnsPort.value !== dnsPortSaved.value ||
    mailPort.value !== mailPortSaved.value ||
    dumpsPort.value !== dumpsPortSaved.value,
);

/** Pre-validates only the fields that changed (and are editable), so the
 *  confirm dialog never opens on input the daemon would reject anyway. */
function openApplicationPorts(): void {
  if (!portsElevated.value && webPortsChanged.value) {
    const err = validateFallbackPorts(Number(fbHttp.value), Number(fbHttps.value));
    if (err) {
      toast.error(t("settings.general.ports.invalid"), err);
      return;
    }
  }
  for (const [label, ref_, saved] of [
    ["DNS", dnsPort, dnsPortSaved],
    [t("fallbackPorts.labelMail"), mailPort, mailPortSaved],
    [t("fallbackPorts.labelDumps"), dumpsPort, dumpsPortSaved],
  ] as const) {
    if (ref_.value !== saved.value) {
      const err = validateLoopback(label, Number(ref_.value));
      if (err) {
        toast.error(t("settings.general.ports.invalid"), err);
        return;
      }
    }
  }
  void nextTick(() => {
    applicationPortsOpen.value = true;
  });
}

/**
 * Applies the changed ports and restarts the daemon. HTTP/HTTPS are omitted
 * while elevated (the redirect pins them) or unchanged, and are re-snapshotted
 * only when submitted so a pinned edit isn't recorded as applied. On failure
 * the user's edits stay in place to adjust and retry.
 */
async function confirmApplicationPorts(): Promise<void> {
  applicationPortsOpen.value = false;
  busy.value = "application-ports";
  try {
    const changes: Parameters<typeof applyAndRestart>[0] = {};
    if (!portsElevated.value && webPortsChanged.value) {
      changes.web = { http: Number(fbHttp.value), https: Number(fbHttps.value) };
    }
    if (dnsPort.value !== dnsPortSaved.value) changes.dns = Number(dnsPort.value);
    if (mailPort.value !== mailPortSaved.value) changes.mail = Number(mailPort.value);
    if (dumpsPort.value !== dumpsPortSaved.value) changes.dumps = Number(dumpsPort.value);

    const res = await applyAndRestart(changes);
    if (res.ok) {
      if (changes.web) {
        fbHttpSaved.value = fbHttp.value;
        fbHttpsSaved.value = fbHttps.value;
      }
      dnsPortSaved.value = dnsPort.value;
      mailPortSaved.value = mailPort.value;
      dumpsPortSaved.value = dumpsPort.value;
      toast.success(t("settings.general.ports.updated"), t("settings.general.ports.updatedBody"));
    } else {
      toast.error(
        t("settings.general.ports.failed"),
        res.message ?? t("settings.general.ports.stillDegraded"),
      );
    }
  } finally {
    busy.value = null;
    await refreshStatus();
  }
}
</script>

<template>
  <div class="space-y-6">
    <TldCard data-setting="tld" />
    <SettingsGroup data-setting="ports" :label="$t('settings.general.ports.group')">
      <div class="grid grid-cols-5 gap-3 px-[18px] pb-4 pt-4">
        <div
          v-for="field in portFields"
          :key="field.id"
          class="min-w-0 space-y-1.5"
        >
          <label :for="field.id" class="block truncate text-[12.5px] text-muted-foreground">
            {{ field.label }}
          </label>
          <div :class="['relative rounded-md', field.web && portsElevated && 'bg-sidebar']">
            <Lock
              v-if="field.web && portsElevated"
              class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint"
              aria-hidden="true"
            />
            <Input
              :id="field.id"
              v-model="field.model.value"
              type="number"
              inputmode="numeric"
              :min="field.web ? MIN_PORT : 1"
              :max="MAX_PORT"
              :disabled="
                field.web
                  ? portsElevated || busy === 'application-ports'
                  : busy === 'application-ports'
              "
              :aria-label="field.aria"
              :placeholder="field.placeholder"
              :class="[
                'h-[34px] font-mono',
                field.web && portsElevated && 'pl-8 text-faint disabled:opacity-100',
              ]"
            />
          </div>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-3 px-[18px] py-2.5">
        <p
          v-if="portsElevated"
          class="flex min-w-0 items-center gap-2 text-[12.5px] text-muted-foreground"
          data-testid="ports-elevated"
        >
          <Lock class="size-3.5 shrink-0 text-brand" aria-hidden="true" />
          {{ $t("settings.general.ports.pinned") }}
          <RouterLink
            to="/doctor"
            class="inline-flex items-center gap-1 font-medium text-brand hover:underline"
          >
            {{ $t("settings.general.ports.openDoctor") }} <ArrowRight class="size-3.5" />
          </RouterLink>
        </p>
        <p v-else class="min-w-0 text-[12.5px] text-faint">
          {{ $t("settings.general.ports.hint", { min: MIN_PORT }) }}
        </p>
        <Button
          size="sm"
          class="ml-auto"
          :disabled="!applicationPortsChanged || busy === 'application-ports'"
          @click="openApplicationPorts"
        >
          <Spinner v-if="busy === 'application-ports'" class="size-4" />
          <RotateCw v-else />
          {{ $t("settings.general.ports.saveRestart") }}
        </Button>
      </div>
    </SettingsGroup>
    <DialogFrame
      v-model:open="applicationPortsOpen"
      :title="$t('settings.general.ports.confirmTitle')"
      width="md"
    >
      <p class="text-[13px] text-muted-foreground">
        <i18n-t scope="global" keypath="settings.general.ports.confirmBody" tag="span">
          <template #tld><strong class="text-foreground">.{{ tld }}</strong></template>
        </i18n-t>
      </p>
      <template #footer>
        <Button variant="outline" @click="applicationPortsOpen = false">{{ $t("common.cancel") }}</Button>
        <Button @click="confirmApplicationPorts">
          <RotateCw /> {{ $t("settings.general.ports.saveRestart") }}
        </Button>
      </template>
    </DialogFrame>
  </div>
</template>
