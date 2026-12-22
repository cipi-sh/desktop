import type { VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import { answering, button, fill, openPage, page, press, server, submit, type Asked } from "../../testing";
import BackupsView from "./BackupsView.vue";

let wrapper: VueWrapper;
beforeEach(() => {
  invoke.mockReset();
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

const DB = { engine: "mariadb", name: "journal" };
const NIGHTLY = { name: "nightly", enabled: true, scope: "all", apps: ["shop"], databases: ["shop"], cron: "0 2 * * *", interval_seconds: 86_400, destinations: ["local"], retention: { days: 14 }, encrypt: false, last: { status: "error", epoch: 1_795_700_000, detail: "The disk is full" }, covers: { apps: ["shop"], databases: [] } };
const BACKUPS = { configured: true, encryption_key: true, destinations: [{ name: "local", type: "local", path: "/var/backups/cipi", profiles: ["nightly"] }], profiles: [NIGHTLY], apps: ["shop"], databases: [DB], uncovered: { apps: [], databases: [DB] } };
let world: ReturnType<typeof answering>;

async function open(replies: Record<string, unknown> = {}): Promise<void> {
  world = answering([server()], { "GET /backups": BACKUPS, "GET /apps": [], ...replies });
  invoke.mockImplementation(world.invoke);
  wrapper = await openPage(BackupsView);
}
const sent = (method: string): Asked | undefined => world.asked.find((a) => a.method === method);

describe("backups", () => {
  it("says what nobody backs up, that every copy is here, and why a run failed", async () => {
    await open();
    expect(page()).toContain("Not in any profile that is on: 1 database.");
    expect(page()).toContain("Every copy is on this server");
    expect(page()).toContain("The disk is full");
  });

  it("creates a profile with what the scope takes, and leaves what is refused on its field", async () => {
    await open({ "POST /backups/profiles": (a: Asked) => (a.body?.name === "taken" ? { code: "http", message: "Refused", errors: { name: ["A folder with this name exists."] } } : {}) });
    await press("New profile");
    expect(button("Create profile")?.disabled).toBe(true);
    await fill("Name", "taken");
    await submit();
    expect(page()).toContain("A folder with this name exists.");
    await fill("Name", "databases");
    await press("Databases only");
    await submit();
    const bodies = world.asked.filter((a) => a.method === "POST").map((a) => a.body);
    expect(bodies[1]).toEqual({ name: "databases", scope: "db", databases: ["*"], exclude_databases: [], exclude_tables: [], every: "1d", destinations: ["local"], keep: 0, keep_days: 28, keep_weeks: 0, encrypt: false });
    expect(document.querySelector("form")).toBeNull();
  });

  it("starts one profile and reads the page again", async () => {
    await open({ "POST /backups/run": {} });
    await press("Run");
    expect(sent("POST")).toMatchObject({ path: "/backups/run", body: { profile: "nightly" } });
    expect(world.asked.filter((a) => a.path === "/backups")).toHaveLength(2);
  });

  it("keeps the page usable when the server cannot say", async () => {
    await open({ "GET /backups": { code: "http", message: "The token may not see backups.", errors: {} } });
    expect(page()).toContain("The token may not see backups.");
    expect(button("Try again")).toBeDefined();
  });
});
