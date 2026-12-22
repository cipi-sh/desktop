import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ItemDraft, ItemSummary } from "@/areas/vault/api";
import { useVault } from "@/areas/vault/useVault";

const store = vi.hoisted(() => ({ items: [] as unknown[], state: "open", next: 1 }));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));
vi.mock("@/areas/vault/api", async (original) => {
  type Stored = ItemDraft & { id: string };
  const items = store.items as Stored[];
  const summary = ({ id, name, data }: Stored): Partial<ItemSummary> => ({
    id, name, kind: data.kind, trashed_at: null,
    via: data.kind === "database" ? data.ssh_id : null,
    detail: data.kind === "ssh" || data.kind === "database" ? `${data.username}@${data.host}` : data.kind === "token" ? data.url : "",
  });
  return {
    ...(await original<object>()),
    vaultStatus: async () => ({ state: store.state }),
    vaultContents: async () => ({ projects: [], items: items.map(summary) }),
    vaultItem: async (id: string) => items.find((i) => i.id === id),
    vaultSaveItem: async (draft: ItemDraft) => {
      if (store.state !== "open") throw { code: "locked", message: "The vault is locked" };
      const id = draft.id ?? `i${store.next++}`;
      const at = items.findIndex((i) => i.id === id);
      items.splice(at < 0 ? items.length : at, 1, { ...draft, id });
      return id;
    },
  };
});
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const opened = vi.hoisted(() => ({ openSsh: vi.fn(), openSshAdHoc: vi.fn() }));
vi.mock("@/areas/vault/ssh/open", () => opened);
const here = vi.hoisted(() => ({ route: null as unknown as { value: { path: string } } }));
vi.mock("@/router", async () => {
  const { ref } = await import("vue");
  here.route = ref({ path: "/servers" });
  return { router: { currentRoute: here.route, push: async ({ path }: { path: string }) => void (here.route.value = { path }) } };
});

import { credentialsOf, hostsOf, keep, openSshOf } from "./keep";
import { server } from "./testing";

const items = store.items as (ItemDraft & { id: string })[];
const CREATED = {
  app: "shop", domain: "shop.example.com",
  ssh: { user: "shop", password: "ssh-pw" },
  database: { user: "shop", password: "db-pw" },
  webhook: "https://shop.example.com/cipi/webhook", webhook_token: "hook",
};

beforeEach(() => {
  items.length = 0;
  store.state = "open";
  store.next = 1;
  if (here.route) here.route.value = { path: "/servers" };
  vi.clearAllMocks();
  invoke.mockImplementation(async (_: string, args: { path: string }) => {
    if (args.path === "/dbs") return { data: [{ name: "shop", engine: "pgsql" }] };
    throw { code: "not_found", message: "no", errors: {} };
  });
});

describe("credentialsOf", () => {
  it("reads what the creation of an app says", () => {
    expect(credentialsOf(CREATED)).toEqual({
      app: "shop",
      ssh: { user: "shop", password: "ssh-pw" },
      databases: [{ name: "shop", user: "shop", password: "db-pw", engine: null }],
      webhook: { url: "https://shop.example.com/cipi/webhook", token: "hook" },
    });
  });

  it("reads a new database, and the ones of a clone", () => {
    expect(credentialsOf({ database: "stats", engine: "mariadb", user: "stats", password: "pw" })?.databases).toEqual([
      { name: "stats", user: "stats", password: "pw", engine: "mariadb" },
    ]);
    const clone = { databases: [{ name: "a", user: "a", password_of: "shop" }, { name: "b", user: "bee", password: "new" }] };
    expect(credentialsOf(clone)?.databases.map((d) => d.name)).toEqual(["b"]);
  });

  it.each([[null], [{}], [{ app: "shop", ssh: { user: "shop" } }], [{ action: "removed", databases: ["shop"] }]])("finds nothing to keep in %j", (result) => {
    expect(credentialsOf(result)).toBeNull();
  });
});

describe("keep", () => {
  it("makes connections that open: the database through the SSH of the app", async () => {
    const kept = await keep(server({ production: true }), credentialsOf(CREATED)!);
    expect(items.map((i) => [i.name, i.folder])).toEqual([
      ["shop on web-01", "web-01"],
      ["shop on web-01", "web-01"],
      ["shop webhook", "web-01"],
    ]);
    expect(items[0].data).toMatchObject({ kind: "ssh", host: "203.0.113.10", username: "shop", auth: { method: "password", password: "ssh-pw" }, environment: "production" });
    expect(items[1].data).toMatchObject({ kind: "database", engine: "postgres", port: 5432, host: "127.0.0.1", database: "shop", password: "db-pw", ssh_id: kept.sshId });
    expect(items[2].data).toMatchObject({ kind: "token", secret: "hook" });
    expect(kept).toEqual({ sshId: items[0].id, databaseId: items[1].id });
  });

  it("puts a new password in what is there, and leaves the rest of it alone", async () => {
    await keep(server(), credentialsOf(CREATED)!);
    items[0].name = "The shop";
    items[1].notes = "mine";
    await keep(server(), credentialsOf({ database: "shop", user: "shop", password: "db-2" })!);
    await keep(server(), credentialsOf({ ...CREATED, ssh: { user: "shop", password: "ssh-2" } })!);
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ name: "The shop", data: { auth: { password: "ssh-2" } } });
    expect(items[1]).toMatchObject({ notes: "mine", data: { password: "db-pw", ssh_id: items[0].id } });
  });

  it("reaches a database of a server without SSH in the vault as cipi", async () => {
    await keep(server(), credentialsOf({ database: "stats", engine: "mariadb", user: "stats", password: "pw" })!);
    expect(items[0].data).toMatchObject({ kind: "ssh", username: "cipi", auth: { method: "agent" } });
    expect(items[1].data).toMatchObject({ kind: "database", ssh_id: items[0].id });
  });

  it("says so when the vault is locked", async () => {
    store.state = "locked";
    await expect(keep(server(), credentialsOf(CREATED)!)).rejects.toMatchObject({ code: "locked" });
  });
});

describe("openSshOf", () => {
  it("takes the connection in the vault, or the keys at hand", async () => {
    await openSshOf(server(), "shop", "files");
    expect(opened.openSshAdHoc).toHaveBeenCalledWith({ host: "203.0.113.10", username: "shop", view: "files" });
    const { sshId } = await keep(server(), credentialsOf(CREATED)!);
    await openSshOf(server({ ip: null, hostname: "203.0.113.10" }), "shop", "terminal");
    expect(opened.openSsh).toHaveBeenCalledWith({ itemId: sshId, view: "terminal" });
  });

  it("asks a locked vault to open, then goes on with the connection in it", async () => {
    const { sshId } = await keep(server(), credentialsOf(CREATED)!);
    store.state = "locked";
    const going = openSshOf(server(), "shop", "terminal");
    await vi.waitFor(() => expect(here.route.value.path).toBe("/vault/ssh"));
    expect(opened.openSsh).not.toHaveBeenCalled();
    store.state = "open";
    await useVault().refresh();
    await going;
    expect(opened.openSsh).toHaveBeenCalledWith({ itemId: sshId, view: "terminal" });
  });

  it("forgets about it when the person goes elsewhere", async () => {
    store.state = "locked";
    const going = openSshOf(server(), "shop", "terminal");
    await vi.waitFor(() => expect(here.route.value.path).toBe("/vault/ssh"));
    here.route.value = { path: "/git" };
    await going;
    expect(opened.openSsh).not.toHaveBeenCalled();
    expect(opened.openSshAdHoc).not.toHaveBeenCalled();
  });

  it("knows a server by address, name and URL", () => {
    expect(hostsOf(server({ hostname: "web-01" }))).toEqual(["203.0.113.10", "web-01", "web-01.example.com"]);
    expect(hostsOf({ ip: null, hostname: null, url: "nonsense" })).toEqual([]);
  });
});
