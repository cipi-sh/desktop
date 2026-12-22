import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
const pickOpenFile = vi.hoisted(() => vi.fn());
const progress = vi.hoisted(() => ({ tell: (_: { payload: object }) => {} }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, to: typeof progress.tell) => {
    if (name === "servers-upload-progress") progress.tell = to;
    return () => {};
  }),
}));
vi.mock("@/ipc/client", async (original) => ({ ...(await original<object>()), pickOpenFile }));

import { button, click, page, refuse, serve, show, submit, type, type Handlers } from "../testing";
import { rememberBackup } from "./backups";
import type { Database } from "./dbs";
import { sending } from "./sending";
import DatabasesView from "./DatabasesView.vue";
import RestoreDialog from "./RestoreDialog.vue";

const SHOP: Database = { name: "shop", engine: "pgsql", user: "shop", size: "12.00 MB", app: "shop", link: "own" };
const READS: Handlers = {
  "GET /dbs": [SHOP, { name: "stats", engine: "mariadb", size: "2.00 GB", app: null, link: null }, { name: "WARNING: noise" }],
  "GET /dbs/engines": { default: "mariadb", local: true, engines: [{ engine: "mariadb", server: "mysql", status: "running" }, { engine: "pgsql", status: "running" }] },
  "GET /dbs/uploads/limits": { max_size: 1024 * 1024 * 1024, extensions: ["sql", "sql.gz"] },
};
let wrapper: VueWrapper;
const errors = (): string => [...document.querySelectorAll("[role=alert]")].map((e) => e.textContent).join(" ");

beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] }));
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("the databases of a server", () => {
  it("lists them by the name of their engine, without what a client said", async () => {
    serve(invoke, READS);
    wrapper = await show(DatabasesView);
    expect(document.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(page()).toContain("MySQL");
    expect(page()).not.toContain("noise");
  });

  it("says that the machine has no database server, rather than that there are no databases", async () => {
    serve(invoke, { "GET /dbs": [], "GET /dbs/engines": { local: false, engines: [] } });
    wrapper = await show(DatabasesView);
    expect(page()).toContain("No database server on this machine");
    expect(button("New database")?.disabled).toBe(true);
  });

  it("creates one with a name nobody has on that engine", async () => {
    const changes = serve(invoke, { ...READS, "GET /apps": [{ app: "shop" }], "POST /dbs": { job_id: "1" }, "GET /jobs/1": { id: "1", status: "running", output: "" } });
    wrapper = await show(DatabasesView);
    await click("New database");
    await type("Name", "stats");
    expect(errors()).toContain("already");
    await type("Name", "reports");
    await submit();
    expect(changes).toMatchObject([{ path: "/dbs", body: { name: "reports", engine: "mariadb" } }]);
  });
});

describe("restoring a database", () => {
  // One each: a job that goes on keeps its database busy.
  const open = async (name: string, handlers: Handlers = {}) => {
    const changes = serve(invoke, { ...READS, [`POST /dbs/${name}/restore`]: { job_id: "7" }, "GET /jobs/7": { id: "7", status: "running", output: "" }, servers_dump_info: { path: "/tmp/shop.sql.gz", name: "shop.sql.gz", size: 4096 }, ...handlers });
    wrapper = await show(RestoreDialog, { props: { database: { ...SHOP, name } } });
    return changes;
  };

  it("waits for the name, then sends the file and restores from it", async () => {
    let arrived: (id: string) => void = () => {};
    const changes = await open("shop", { servers_upload_dump: () => new Promise((resolve) => (arrived = resolve)) });
    pickOpenFile.mockResolvedValue("/tmp/shop.sql.gz");
    await click("Choose a file");
    expect(button("Send and restore")?.disabled).toBe(true);
    await type("Type shop", "shop");
    await submit();
    const [one] = [...sending.values()];
    expect(one).toMatchObject({ database: "shop", file: "shop.sql.gz", total: 4096 });
    progress.tell({ payload: { upload: one?.id, sent: 1024, total: 4096 } });
    expect(one?.sent).toBe(1024);
    expect(changes).toEqual([]);

    arrived("the-upload");
    await flushPromises();
    expect(sending.size).toBe(0);
    expect(changes).toMatchObject([{ method: "POST", path: "/dbs/shop/restore", body: { upload_id: "the-upload", engine: "pgsql" } }]);
  });

  it("restores nothing when the upload was stopped", async () => {
    const upload = vi.fn(() => { throw refuse(0, "cancelled", "Stopped."); });
    const changes = await open("stopped", { servers_upload_dump: upload });
    pickOpenFile.mockResolvedValue("/tmp/shop.sql.gz");
    await click("Choose a file");
    await type("Type stopped", "stopped");
    await submit();
    expect(upload).toHaveBeenCalledOnce();
    expect(changes).toEqual([]);
    expect(sending.size).toBe(0);
  });

  it("refuses a file that is not a dump", async () => {
    await open("zipped", { servers_dump_info: { path: "/tmp/a.zip", name: "a.zip", size: 10 } });
    pickOpenFile.mockResolvedValue("/tmp/a.zip");
    await click("Choose a file");
    await type("Type zipped", "zipped");
    expect(errors()).toContain("Only .sql and .sql.gz");
    expect(button("Send and restore")?.disabled).toBe(true);
  });

  it("offers the last backup made from here, and only paths on a server that takes no files", async () => {
    const changes = await open("older", { "GET /dbs/uploads/limits": () => { throw refuse(503, "needs_newer_cipi", "Newer"); } });
    rememberBackup("aaaaaaaaaa", "pgsql/older", "/home/cipi/backups/shop_1.sql.gz");
    wrapper.unmount();
    wrapper = await show(RestoreDialog, { props: { database: { ...SHOP, name: "older" } } });
    expect(button("Choose a file")).toBeUndefined();
    await type("Type older", "older");
    await submit();
    expect(changes).toMatchObject([{ path: "/dbs/older/restore", body: { file: "/home/cipi/backups/shop_1.sql.gz", engine: "pgsql" } }]);
  });
});
