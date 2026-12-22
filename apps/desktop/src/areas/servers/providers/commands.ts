import { CloudCog, Plus } from "lucide-vue-next";

import type { Command } from "@/lib/shortcuts/registry";

import { useProviders } from "./store";

const GROUP = "Servers";

/** The providers in the palette: the page, a new one, and every account. */
export function providerCommands(): Command[] {
  const { state, accounts, connectorOf, loadState } = useProviders();
  // The palette may open before the area did; the next time they are there.
  if (!state.value) void loadState();
  const command = (id: string, title: string, path: string, rest: Partial<Command>): Command => ({
    id: `providers:${id}`,
    title,
    group: GROUP,
    icon: CloudCog,
    scopes: ["main"],
    inPalette: true,
    run: (ctx) => ctx.push(path),
    ...rest,
  });
  return [
    command("list", "Providers", "/servers/providers", { keywords: "accounts cloud dns domains storage email monitoring integrations" }),
    command("add", "Add provider", "/servers/providers/add", { icon: Plus, keywords: "connect account cloudflare hetzner aws digitalocean dns token integration" }),
    ...accounts.value.map((account) => {
      const provider = connectorOf(account.connector)?.label ?? account.connector;
      return command(account.id, account.name, `/servers/providers/${account.id}`, { detail: provider, keywords: `provider account ${account.connector}`, onSearch: true });
    }),
  ];
}
