/**
 * What ties a server of this area to the vault: the credentials a job says
 * once, kept as connections that open, and the way in over SSH.
 */
import { watch } from "vue";

import { vaultItem, vaultSaveItem, type DatabaseData, type Engine, type ItemData, type ItemSummary, type SshData, type TokenData } from "@/areas/vault/api";
import { emptyDatabase } from "@/areas/vault/db/engines";
import { emptyDraft } from "@/areas/vault/kinds";
import { emptySshData } from "@/areas/vault/ssh/lib";
import type { SessionView } from "@/areas/vault/ssh/sessions";
import { useVault, type UseVault } from "@/areas/vault/useVault";

import { serverApi, type Server } from "./api";

export interface DatabaseCredentials {
  name: string;
  user: string;
  password: string;
  /** As the server calls it: `mariadb`, `mysql`, `pgsql`. */
  engine: string | null;
  /** Where it listens, when that is not the server itself. */
  host?: string;
  port?: number;
}

export interface Credentials {
  app: string | null;
  ssh: { user: string; password: string } | null;
  databases: DatabaseCredentials[];
  webhook: { url: string; token: string } | null;
}

const text = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value) : "");
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** The credentials in the result of a job. Null when there is no password. */
export function credentialsOf(result: Record<string, unknown> | null): Credentials | null {
  if (!result) return null;
  const ssh = record(result.ssh);
  const engine = text(result.engine) || null;
  const databases: DatabaseCredentials[] = [];
  const add = (name: unknown, user: unknown, password: unknown): void => {
    if (text(password)) databases.push({ name: text(name) || text(user), user: text(user) || text(name), password: text(password), engine });
  };
  const own = record(result.database);
  add(own.name, own.user, own.password);
  for (const each of Array.isArray(result.databases) ? result.databases : []) {
    const { name, user, password } = record(each);
    add(name, user, password);
  }
  if (typeof result.database === "string") add(result.database, result.user, result.password);
  const token = text(result.webhook_token);
  const found: Credentials = {
    app: text(result.app) || null,
    ssh: text(ssh.user) && text(ssh.password) ? { user: text(ssh.user), password: text(ssh.password) } : null,
    databases: databases.filter((d) => d.name),
    webhook: token ? { url: text(result.webhook) || text(result.webhook_url), token } : null,
  };
  return found.ssh || found.databases.length || found.webhook ? found : null;
}

/** The names a server answers to, the surest first. */
export function hostsOf(server: Pick<Server, "ip" | "hostname" | "url">): string[] {
  let host = "";
  try {
    host = new URL(server.url).hostname;
  } catch {
    // The address and the name are enough.
  }
  return [...new Set([server.ip, server.hostname, host].filter((h): h is string => !!h))];
}

const sshAt = (items: readonly ItemSummary[], hosts: readonly string[], user?: string): ItemSummary[] =>
  items.filter((i) => i.kind === "ssh" && hosts.some((h) => (user === undefined ? i.detail.split("@").pop() === h : i.detail === `${user}@${h}`)));

/** Waits on the SSH page for the vault to open. False when whoever has to
 *  unlock it goes elsewhere. `opening` tells the page not to choose a
 *  connection of its own: it would win over the one about to open. */
async function unlocked(vault: UseVault): Promise<boolean> {
  const path = "/ssh";
  const { router } = await import("@/router");
  await router.push({ path, query: { opening: "1" } });
  return new Promise((done) => {
    const stop = watch(
      () => (vault.open.value ? true : router.currentRoute.value.path === path ? null : false),
      (answer) => {
        if (answer === null) return;
        void Promise.resolve().then(() => stop());
        done(answer);
      },
      { immediate: true },
    );
  });
}

/** Opens `user` on a server: with its connection in the vault, or with the
 *  keys at hand. A locked vault asks for its password on the way. */
export async function openSshOf(server: Server, user: string, view: SessionView): Promise<void> {
  const vault = useVault();
  await vault.refresh();
  const hosts = hostsOf(server);
  if (!vault.open.value && !(await unlocked(vault))) return;
  const { openSsh, openSshAdHoc } = await import("@/areas/vault/ssh/open");
  const [saved] = sshAt(vault.items.value, hosts, user);
  await (saved ? openSsh({ itemId: saved.id, view }) : openSshAdHoc({ host: hosts[0] ?? "", username: user, view }));
}

const ENGINES: Record<string, Engine> = { pgsql: "postgres", postgres: "postgres", mysql: "mysql", mariadb: "mariadb" };

/** The engine of a database, asked of the server when the job did not say. */
async function engineOf(server: Server, database: DatabaseCredentials): Promise<Engine> {
  let engine = database.engine;
  if (!engine) {
    const all = await serverApi(server.id).get<{ name?: string; engine?: string }[]>("/dbs").catch(() => []);
    engine = (Array.isArray(all) ? all : []).find((d) => d.name === database.name)?.engine ?? null;
  }
  return ENGINES[engine ?? ""] ?? "mariadb";
}

export interface Kept {
  sshId: string | null;
  /** The first database, by its item. */
  databaseId: string | null;
}

/** Changes the item `old`, or makes one when there is none. */
async function put<T extends ItemData>(old: string | undefined, fresh: { name: string; folder: string; data: T }, changed: Partial<T>): Promise<string> {
  if (!old) return vaultSaveItem({ ...emptyDraft(fresh.data.kind), name: fresh.name, folder: fresh.folder, data: { ...fresh.data, ...changed } });
  const { id, project_id, folder, name, favorite, tags, notes, data } = await vaultItem(old);
  return vaultSaveItem({ id, project_id, folder, name, favorite, tags, notes, data: { ...(data as T), ...changed } });
}

/** The item of a database behind one of the connections `through`. */
async function savedDatabase(items: readonly ItemSummary[], through: ReadonlySet<string>, database: DatabaseCredentials): Promise<string | undefined> {
  const like = items.filter((i) => i.kind === "database" && i.detail === `${database.user}@${database.host ?? LOCAL}` && i.via !== null && through.has(i.via));
  for (const { id } of like) {
    if (((await vaultItem(id)).data as DatabaseData).database === database.name) return id;
  }
  return undefined;
}

/** Where a server's databases listen, for whoever is on the server. */
const LOCAL = "127.0.0.1";

/** Saves credentials in the vault: the SSH user, its databases through that
 *  same connection, the token of the webhook. What is there already gets the
 *  new password in place of a second item. */
export async function keep(server: Server, found: Credentials): Promise<Kept> {
  const vault = useVault();
  await vault.refresh();
  const items = vault.items.value;
  const hosts = hostsOf(server);
  const host = hosts[0] ?? "";
  const folder = server.name;
  const environment = server.production ? "production" : "none";
  const kept: Kept = { sshId: null, databaseId: null };

  if (found.ssh) {
    const { user: username, password } = found.ssh;
    const fresh = { name: `${username} on ${server.name}`, folder, data: { ...emptySshData(), host, username, environment } as SshData };
    kept.sshId = await put(sshAt(items, hosts, username)[0]?.id, fresh, { auth: { method: "password", password } });
  }
  if (found.databases.length) {
    const known = sshAt(items, hosts);
    const through = kept.sshId ?? known[0]?.id ?? (await put(undefined, { name: `cipi on ${server.name}`, folder, data: { ...emptySshData(), host, username: "cipi", environment } as SshData }, {}));
    const all = new Set([through, ...known.map((i) => i.id)]);
    for (const database of found.databases) {
      const engine = await engineOf(server, database);
      const data: DatabaseData = { ...emptyDatabase(engine), host: database.host ?? LOCAL, ...(database.port ? { port: database.port } : {}), username: database.user, database: database.name, ssh_id: through, environment };
      const id = await put(await savedDatabase(items, all, database), { name: `${database.name} on ${server.name}`, folder, data }, { password: database.password });
      kept.databaseId ??= id;
    }
  }
  if (found.webhook) {
    const { url, token } = found.webhook;
    const old = items.find((i) => i.kind === "token" && i.detail === url && url !== "")?.id;
    await put<TokenData>(old, { name: `${found.app ?? server.name} webhook`, folder, data: { kind: "token", secret: "", url, expires_on: "" } }, { secret: token });
  }
  await vault.refresh();
  return kept;
}
