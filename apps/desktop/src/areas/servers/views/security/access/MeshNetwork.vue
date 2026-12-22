<script setup lang="ts">
import { Lock, LockOpen, Unlink } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import InfoBanner from "@/components/ui/InfoBanner.vue";

import { ago } from "../../../lib/format";
import { keyLife, meshState, routeOf, type Mesh } from "../../../lib/zt";
import CopyText from "../../../ui/CopyText.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import { useActions } from "../../../useServer";

const props = defineProps<{ mesh: Mesh; cloudflareLock: { http?: boolean; ssh?: boolean } }>();
const { run, isBusy } = useActions();
const REFRESH = ["zt", "firewall"];
const label = computed(() => props.mesh.label ?? "the network");
const state = computed(() => meshState(props.mesh));
const blocked = computed(() => props.mesh.panel?.blocked ?? {});
/** An older Cipi does not say what may be closed from here. */
const managed = computed(() => !!props.mesh.panel);
const providerSsh = computed(() => props.mesh.ssh?.provider_ssh === true);

interface PortLock {
  port: "ssh" | "http";
  name: string;
  closed: boolean;
  /** Why it cannot be closed now. */
  why: string | null;
  cloudflare: boolean;
  close: string;
  open: string;
}
const ports = computed((): PortLock[] => [
  {
    port: "ssh",
    name: "SSH",
    closed: props.mesh.lock?.ssh === true,
    why: blocked.value.lock_ssh ?? null,
    cloudflare: props.cloudflareLock.ssh === true,
    close: `Port 22 then answers on ${label.value} only. A device outside it cannot sign in, and if the server leaves the network, the console of the provider is the way back.`,
    open: "Port 22 answers every address again. fail2ban keeps watching it.",
  },
  {
    port: "http",
    name: "HTTP and HTTPS",
    closed: props.mesh.lock?.http === true,
    why: blocked.value.lock_http ?? null,
    cloudflare: props.cloudflareLock.http === true,
    close: `Every site of this server and its API then answer on ${label.value} only. Visitors from the internet get nothing, unless the sites are published through the Cloudflare tunnel.`,
    open: "The sites and the API answer every address again.",
  },
]);
const setLock = (p: PortLock): void =>
  void run(`zt/lock/${p.port}`, (api) => (p.closed ? api.delete("/zt/mesh/lock", { body: { port: p.port } }) : api.post("/zt/mesh/lock", { port: p.port })), {
    label: `${p.closed ? "Open" : "Close"} ${p.name}`,
    confirm: { title: p.closed ? `Open ${p.name} to the world again?` : `Close ${p.name} to the world?`, body: p.closed ? p.open : p.close, action: p.closed ? "Open it" : "Close it", calm: p.closed, icon: p.closed ? LockOpen : Lock },
    done: p.closed ? `${p.name} is open to the world` : `${p.name} answers on ${label.value} only`,
    refresh: REFRESH,
  });
const setSsh = (): void => {
  const on = !providerSsh.value;
  void run("zt/ssh", (api) => api.put("/zt/mesh/ssh", { enabled: on }), {
    label: `Turn Tailscale SSH ${on ? "on" : "off"}`,
    confirm: on ? { title: "Turn Tailscale SSH on?", body: "Over the network, Tailscale then answers on port 22: the policy of the tailnet says who signs in and as whom, not the keys on this server.", action: "Turn on", calm: true } : undefined,
    done: `Tailscale SSH is ${on ? "on" : "off"}`,
    refresh: REFRESH,
  });
};
const leave = (): void =>
  void run("zt/mesh", (api) => api.delete("/zt/mesh", { timeout: 180 }), {
    label: `Leave the ${label.value} network`,
    confirm: { title: `Leave the ${label.value} network?`, body: "What was closed is opened to the world first, then the client is removed. The machine stays listed in the console of the network until you delete it there.", action: "Leave network", icon: Unlink },
    done: `The server left ${label.value}`,
    refresh: REFRESH,
  });
</script>

<template>
  <Section title="Private network" :description="`You reach the server over ${label}, on an address that only your devices see.`">
    <template #actions><Button variant="outline" size="sm" :disabled="isBusy('zt/mesh') || !!blocked.disable" :title="blocked.disable ?? undefined" @click="leave"><Unlink /> Leave network</Button></template>
    <InfoBanner v-for="w in mesh.warnings ?? []" :key="w" class="mb-3" variant="warning">{{ w }}</InfoBanner>
    <Details>
      <DetailRow label="State"><Status :tone="state.tone">{{ state.word }}</Status><span class="ml-3 text-muted-foreground">{{ mesh.peers?.online ?? 0 }} of {{ mesh.peers?.total ?? 0 }} devices online</span></DetailRow>
      <DetailRow label="Network" :value="[mesh.label, mesh.network, mesh.control_url].filter(Boolean).join(', ')" />
      <DetailRow label="Address"><CopyText v-if="mesh.ip" :value="mesh.ip" label="address" /><span v-if="mesh.fqdn" class="ml-3 break-all font-mono text-[12.5px] text-muted-foreground">{{ mesh.fqdn }}</span></DetailRow>
      <DetailRow v-if="mesh.ssh?.command" label="SSH over it"><CopyText :value="mesh.ssh.command" label="command" /><span v-if="mesh.ssh.seen" class="ml-3 text-muted-foreground">last used {{ ago(mesh.ssh.seen.at) }}{{ mesh.ssh.seen.from ? ` from ${mesh.ssh.seen.from}` : "" }}</span></DetailRow>
      <DetailRow v-if="keyLife(mesh)" label="Key of the machine" :value="keyLife(mesh)" />
    </Details>
    <template v-if="routeOf(mesh)" #note>{{ routeOf(mesh) }}</template>
  </Section>
  <Section title="Open to the world" description="Each of these keeps answering on the private network, whatever you close here." flush>
    <p v-if="!managed" class="px-5 py-5 text-[13px] text-muted-foreground">The Cipi on this server does not let it be changed from here. Update it, or on the server: <CopyText :value="`sudo cipi zt ${mesh.provider}`" label="command" /></p>
    <ul v-else>
      <li v-for="p in ports" :key="p.port" class="flex items-center gap-4 border-b px-5 py-3 text-[13px] last:border-b-0">
        <div class="min-w-0 flex-1">
          <p class="flex items-center gap-3 font-medium">{{ p.name }} <Status :tone="p.closed || p.cloudflare ? 'ok' : 'warn'">{{ p.closed ? "Closed to the world" : p.cloudflare ? "Closed to all but Cloudflare" : "Open to the world" }}</Status></p>
          <p v-if="!p.closed && p.why" class="mt-0.5 text-muted-foreground">{{ p.why }}</p>
          <p v-else-if="p.closed && p.cloudflare" class="mt-0.5 text-muted-foreground">Cloudflare's own lock holds it too: opened here, it stays closed until that is lifted on the server.</p>
        </div>
        <Button variant="outline" size="sm" :disabled="isBusy(`zt/lock/${p.port}`) || (!p.closed && !!p.why)" @click="setLock(p)"><component :is="p.closed ? LockOpen : Lock" /> {{ p.closed ? "Open" : "Close" }}</Button>
      </li>
      <li v-if="mesh.provider === 'tailscale'" class="flex items-center gap-4 border-t px-5 py-3 text-[13px]">
        <div class="min-w-0 flex-1">
          <p class="flex items-center gap-3 font-medium">Tailscale SSH <Status :tone="providerSsh ? 'ok' : 'idle'">{{ providerSsh ? "On" : "Off" }}</Status></p>
          <p class="mt-0.5 text-muted-foreground">{{ providerSsh ? "The policy of the tailnet says who signs in. While it is on, SSH is closed to the world on the server, not from here." : "Over the network, SSH works with the keys on the server." }}</p>
        </div>
        <Button variant="outline" size="sm" :disabled="isBusy('zt/ssh')" @click="setSsh">{{ providerSsh ? "Turn off" : "Turn on" }}</Button>
      </li>
    </ul>
  </Section>
</template>
