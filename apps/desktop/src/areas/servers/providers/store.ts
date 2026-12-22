import { computed, ref, shallowRef, type ComputedRef, type Ref, type ShallowRef } from "vue";

import { listServers } from "../api";
import {
  providerSections,
  providersCatalog,
  providersState,
  removeAccount,
  saveAccount,
  tellServers,
  verifyAccount,
  type Account,
  type Connector,
  type Draft,
  type Section,
  type State,
} from "./api";
import { forgetListings } from "./lib/listings";
import { problemOf, type Problem } from "./lib/problem";
import { rewordConnector, rewordSection } from "./lib/wording";

const state = shallowRef<State | null>(null);
const catalog = shallowRef<Connector[] | null>(null);
const problem = ref<Problem | null>(null);
const sections = new Map<string, Promise<Section[]>>();
let loading: Promise<void> | null = null;

async function read(): Promise<void> {
  try {
    state.value = await providersState();
    if (state.value.bundled && state.value.php && !catalog.value) catalog.value = (await providersCatalog()).map(rewordConnector);
    problem.value = null;
  } catch (e) {
    problem.value = problemOf(e);
  }
}

/** Only the accounts: no PHP starts for it. */
async function loadState(): Promise<void> {
  try {
    state.value = await providersState();
  } catch {
    return;
  }
}

/** Reads what there is; the catalogue once, as it comes with the app. */
function load(): Promise<void> {
  loading ??= read().finally(() => {
    loading = null;
  });
  return loading;
}

function sectionsOf(connector: string): Promise<Section[]> {
  let known = sections.get(connector);
  if (!known) {
    known = providerSections(connector).then((all) => all.map(rewordSection));
    sections.set(connector, known);
    known.catch(() => sections.delete(connector));
  }
  return known;
}

function put(account: Account): Account {
  if (state.value) {
    const others = state.value.accounts.filter((a) => a.id !== account.id);
    const accounts = [...others, account].sort(
      (a, b) => a.connector.localeCompare(b.connector) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
    );
    state.value = { ...state.value, accounts };
  }
  return account;
}

async function save(draft: Draft): Promise<Account> {
  const account = await saveAccount(draft);
  forgetListings(account.id);
  return put(account);
}

const verify = async (id: string): Promise<Account> => put(await verifyAccount(id));

async function remove(id: string): Promise<void> {
  await removeAccount(id);
  forgetListings(id);
  if (state.value) state.value = { ...state.value, accounts: state.value.accounts.filter((a) => a.id !== id) };
}

/** A DNS record can point at a Cipi server by its name, so the connectors get
 *  the list of the Servers area. Without one, addresses are typed. */
async function shareServers(): Promise<void> {
  try {
    const servers = await listServers();
    await tellServers(Object.fromEntries(servers.flatMap((s) => (s.ip ? [[s.name, s.ip]] : []))));
  } catch {
    return;
  }
}

export interface Providers {
  state: ShallowRef<State | null>;
  catalog: ShallowRef<Connector[] | null>;
  problem: Ref<Problem | null>;
  accounts: ComputedRef<Account[]>;
  load: () => Promise<void>;
  loadState: () => Promise<void>;
  connectorOf: (key: string) => Connector | undefined;
  sectionsOf: (connector: string) => Promise<Section[]>;
  save: (draft: Draft) => Promise<Account>;
  verify: (id: string) => Promise<Account>;
  remove: (id: string) => Promise<void>;
  shareServers: () => Promise<void>;
}

const accounts = computed(() => state.value?.accounts ?? []);

/** The accounts at providers and what can be connected, shared by the views. */
export function useProviders(): Providers {
  return {
    state,
    catalog,
    problem,
    accounts,
    load,
    loadState,
    connectorOf: (key) => catalog.value?.find((c) => c.key === key),
    sectionsOf,
    save,
    verify,
    remove,
    shareServers,
  };
}

/** For specs: as on the first start. */
export function resetProviders(): void {
  state.value = null;
  catalog.value = null;
  problem.value = null;
  sections.clear();
  loading = null;
}
