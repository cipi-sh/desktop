<script setup lang="ts">
import InfoBanner from "@/components/ui/InfoBanner.vue";

import { count } from "../../../lib/format";
import { publishedBy, type ZeroTrust } from "../../../lib/zt";
import AppLink from "../../../ui/AppLink.vue";
import CopyText from "../../../ui/CopyText.vue";
import DataTable from "../../../ui/DataTable.vue";
import DetailRow from "../../../ui/DetailRow.vue";
import Details from "../../../ui/Details.vue";
import Remote from "../../../ui/Remote.vue";
import Section from "../../../ui/Section.vue";
import Status from "../../../ui/Status.vue";
import Terminal from "../../../ui/Terminal.vue";
import { useServerData } from "../../../useServer";
import JoinMesh from "./JoinMesh.vue";
import MeshNetwork from "./MeshNetwork.vue";

const zt = useServerData("zt", (api) => api.get<ZeroTrust>("/zt"));
</script>

<template>
  <Remote v-slot="{ data }" :from="zt" what="Zero Trust" height="320px">
    <template v-if="data.details?.mesh !== undefined">
      <MeshNetwork v-if="data.details?.mesh?.enabled" :mesh="data.details.mesh" :cloudflare-lock="data.details.lock ?? {}" />
      <JoinMesh v-else-if="data.details?.mesh" />
      <InfoBanner v-else>A private network, Tailscale or NetBird, needs a newer Cipi on this server.</InfoBanner>
    </template>
    <Section title="Cloudflare Tunnel" description="Publishes the sites without an open port. It is set up and changed on the server only.">
      <Details v-if="data.enabled">
        <DetailRow label="State"><Status :tone="data.cloudflared === 'running' ? 'ok' : 'bad'">{{ data.cloudflared === "running" ? "Running" : (data.cloudflared ?? "Stopped") }}</Status></DetailRow>
        <DetailRow label="Tunnel" :value="`${data.details?.tunnel?.name ?? data.tunnel ?? '-'}${data.details?.tunnel?.replica ? `, a replica of ${data.details.tunnel.replica_from ?? 'another server'}` : ''}`" mono />
        <DetailRow label="Connectors">
          <span v-if="data.details?.token === false" class="text-muted-foreground">Not known: the server has no Cloudflare token</span>
          <span v-else-if="!data.details?.tunnel?.connectors?.length" class="text-faint">None</span>
          <span v-for="(c, i) in data.details?.tunnel?.connectors ?? []" :key="i" class="block"><span class="font-mono text-[12.5px]">{{ (c.origin_ips ?? []).join(", ") }}</span><span class="ml-3 text-muted-foreground">{{ count(c.conns ?? 0, "connection") }}{{ c.this_server ? ", this server" : "" }}</span></span>
        </DetailRow>
        <DetailRow label="Visitor's address" :value="data.details?.real_ip ? 'Taken from Cloudflare' : 'Not taken from Cloudflare'" />
        <DetailRow label="HTTP and HTTPS" :value="data.details?.lock?.http ? 'Closed to everyone but Cloudflare' : 'Not closed by the tunnel'" />
        <DetailRow label="SSH" :value="data.details?.lock?.ssh ? 'Closed: only through the tunnel' : 'Not closed by the tunnel'" />
      </Details>
      <Status v-else tone="idle">Off</Status>
      <template #note>
        <span class="flex flex-wrap items-center gap-x-1.5"><template v-if="data.enabled">Everything about it, on the server: <CopyText value="sudo cipi zt" label="command" /></template><template v-else>To turn it on, on the server: <CopyText value="sudo cipi zt token set" label="command" /> then <CopyText value="sudo cipi zt enable" label="command" /></template></span>
      </template>
    </Section>
    <Section v-if="data.enabled && data.details" title="What the tunnel serves" description="Every name, and who Cloudflare lets through to it." flush>
      <DataTable
        label="What the tunnel serves"
        :rows="publishedBy(data.details)"
        :row-key="(p) => p.key"
        empty="Nothing is on the tunnel yet."
        :columns="[
          { key: 'name', label: 'What' },
          { key: 'domains', label: 'Names' },
          { key: 'access', label: 'Who gets in' },
          { key: 'tokens', label: 'Service tokens', from: 'lg' },
        ]"
      >
        <template #name="{ row }"><AppLink v-if="row.app" :app="row.app" /><span v-else class="font-medium">{{ row.name }}</span><span v-if="row.note" class="block max-w-[34ch] text-xs text-muted-foreground">{{ row.note }}</span></template>
        <template #domains="{ row }"><span v-for="d in row.domains" :key="d" class="block font-mono text-[12.5px]">{{ d }}</span></template>
        <template #access="{ row }"><span :class="row.access === 'Anyone' ? 'text-muted-foreground' : ''">{{ row.access }}</span></template>
        <template #tokens="{ row }"><span class="text-muted-foreground">{{ row.tokens.join(", ") || "None" }}</span></template>
      </DataTable>
      <template v-if="data.details.missing?.length" #note>
        <span class="flex flex-wrap items-center gap-x-1.5">Not on the tunnel: {{ data.details.missing.join(", ") }}. To add one, on the server: <CopyText :value="`sudo cipi zt hostname add ${data.details.missing[0]}`" label="command" /></span>
      </template>
    </Section>
    <Terminal v-if="!data.details && data.raw" :lines="data.raw" title="cipi zt status" />
  </Remote>
</template>
