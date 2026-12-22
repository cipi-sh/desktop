import { Unplug } from "lucide-vue-next";

import { toastOnError } from "@/lib/toastActions";

import { confirm } from "../../ui/confirm";
import type { Account } from "../api";
import { useProviders } from "../store";

/** Forgets an account after a question. True when it is gone. */
export async function disconnect(account: Account): Promise<boolean> {
  const { connectorOf, remove } = useProviders();
  const provider = connectorOf(account.connector)?.label ?? account.connector;
  const sure = await confirm({
    title: `Disconnect ${account.name}?`,
    body: `Cipi forgets the account and its credentials. Nothing changes at ${provider}, where the token goes on working: revoke it there if nothing else uses it.`,
    action: "Disconnect",
    icon: Unplug,
  });
  return sure && (await toastOnError(`${account.name} could not be disconnected`, () => remove(account.id)));
}
