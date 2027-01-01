import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

import { IpcError } from "@/ipc/client";

import { sshConnect, sshDisconnect, type SshEvent } from "./api";
import { condition, tabNames, useSessions, type Session } from "./sessions";
import type { Pane, PaneHooks } from "./terminal";

interface FakePane extends Pane {
  hooks: PaneHooks;
}
const { panes, connections, says, items } = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return {
    panes: [] as unknown[],
    connections: ref<unknown[]>([]),
    items: ref<unknown[]>([]),
    says: [] as ((event: unknown) => void)[],
  };
});

vi.mock("./api", () => ({
  sshConnect: vi.fn(),
  sshDisconnect: vi.fn(async () => {}),
  sshDisconnectAll: vi.fn(async () => {}),
  sshCancel: vi.fn(async () => {}),
  sshAnswer: vi.fn(async () => {}),
  sshTrustHost: vi.fn(async () => {}),
}));
vi.mock("./files", () => ({
  createFiles: () => ({ state: { path: "/srv" }, go: vi.fn(async () => true), refresh: vi.fn(async () => {}), dispose: vi.fn() }),
}));
vi.mock("./terminal", () => ({
  createPane: (hooks: PaneHooks) => {
    const pane = {
      id: `pane-${panes.length + 1}`,
      hooks,
      state: { state: "open" },
      open: vi.fn(async () => {}),
      dispose: vi.fn(),
    };
    panes.push(pane);
    return pane;
  },
}));
vi.mock("./useSsh", () => ({
  useSsh: () => ({
    connections,
    connection: (id: string) => (connections.value as { id: string }[]).find((c) => c.id === id),
  }),
}));

vi.mock("@/areas/vault/useVault", () => ({ peekVault: () => ({ items }) }));

const ssh = useSessions();
const flush = async (): Promise<void> => {
  await vi.dynamicImportSettled();
  await nextTick();
};
const pane = (i: number): FakePane => panes[i] as FakePane;
const web = { id: "web", name: "Web", host: "web.example.com", port: 22, username: "cipi", environment: "production" };

async function opened(id = "web"): Promise<Session> {
  const session = ssh.open({ kind: "item", id });
  await flush();
  return session;
}

beforeEach(() => {
  [...ssh.sessions.value].forEach(ssh.close);
  vi.clearAllMocks();
  panes.length = 0;
  says.length = 0;
  connections.value = [web];
  items.value = [];
  let n = 0;
  vi.mocked(sshConnect).mockImplementation(async (_source, _attempt, onEvent) => {
    says.push(onEvent as (event: unknown) => void);
    return `engine-${++n}`;
  });
});

describe("sessions", () => {
  it("opens a terminal once connected, and counts as open", async () => {
    const session = ssh.open({ kind: "item", id: "web" });
    expect(session.state).toBe("connecting");
    expect(ssh.openCount.value).toBe(0);
    await flush();
    expect(session).toMatchObject({ state: "open", id: "engine-1", name: "Web", address: "cipi@web.example.com" });
    expect(pane(0).open).toHaveBeenCalledWith("engine-1");
    expect(ssh.openCount.value).toBe(1);
    expect(condition(session).word).toBe("Connected");
  });

  it("learns the name and the environment when the vault is read later", async () => {
    connections.value = [];
    const session = await opened();
    expect(session.environment).toBe("none");
    connections.value = [web];
    await flush();
    expect(session).toMatchObject({ name: "Web", environment: "production" });
  });

  it("has its name from the vault's list before the details are read", async () => {
    connections.value = [];
    items.value = [{ id: "web", name: "Web", detail: "cipi@web.example.com", environment: "production" }];
    const session = await opened();
    expect(session).toMatchObject({ name: "Web", address: "cipi@web.example.com", environment: "production" });
  });

  it("is never without a name, and two tabs on one server are told apart", () => {
    const tab = (key: string, name: string, address = ""): Pick<Session, "key" | "name" | "address"> => ({ key, name, address });
    const names = tabNames([tab("1", "Web"), tab("2", "Web"), tab("3", "", "root@10.0.0.1"), tab("4", "")]);
    expect([...names.values()]).toEqual(["Web", "Web (2)", "root@10.0.0.1", "Server"]);
  });

  it("stays, with the reason, when it could not connect", async () => {
    vi.mocked(sshConnect).mockRejectedValueOnce(new IpcError("no answer", "timed_out"));
    const session = await opened();
    expect(session.state).toBe("connecting");
    expect(session.attempt.state).toBe("failed");
    expect(condition(session).word).toBe("Not connected");
    expect(panes).toHaveLength(0);
  });

  it("keeps its terminals over a lost connection, and reopens them", async () => {
    const session = await opened();
    ssh.split(session, "right");
    says[0]({ event: "closed", reason: "The server stopped answering." } satisfies SshEvent);
    expect(session).toMatchObject({ state: "closed", lost: "The server stopped answering.", id: null });
    pane(0).hooks.again();
    await flush();
    expect(session).toMatchObject({ state: "open", id: "engine-2", lost: "" });
    expect(pane(0).open).toHaveBeenLastCalledWith("engine-2");
    expect(pane(1).open).toHaveBeenLastCalledWith("engine-2");
    expect(panes).toHaveLength(2);
  });

  it("splits beside and under, up to four", async () => {
    const session = await opened();
    ssh.split(session, "right");
    ssh.split(session, "down");
    expect(session.columns.map((c) => c.map((p) => p.id))).toEqual([["pane-1"], ["pane-2", "pane-3"]]);
    expect(session.focused).toBe("pane-3");
    pane(0).hooks.focused();
    ssh.split(session, "right");
    expect(session.columns.map((c) => c.map((p) => p.id))).toEqual([["pane-1"], ["pane-4"], ["pane-2", "pane-3"]]);
    ssh.split(session, "right");
    expect(panes).toHaveLength(4);
  });

  it("closes the tab with its last terminal", async () => {
    const session = await opened();
    ssh.closePane(session, pane(0));
    expect(ssh.sessions.value).toHaveLength(0);
    expect(sshDisconnect).toHaveBeenCalledWith("engine-1");
  });

  it("goes back to the files when they are in use", async () => {
    const session = await opened();
    ssh.show(session, "files");
    ssh.show(session, "terminal");
    ssh.closePane(session, pane(0));
    expect(session.view).toBe("files");
    expect(ssh.sessions.value).toHaveLength(1);
    ssh.show(session, "terminal");
    expect(panes).toHaveLength(2);
  });

  it("closes a terminal whose shell ended, unless it ended at once", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(10_000);
    const session = await opened();
    ssh.split(session, "right");
    now.mockReturnValue(11_000);
    pane(1).hooks.ended({ event: "exit", status: 1, signal: null });
    expect(ssh.panesOf(session)).toHaveLength(2);
    now.mockReturnValue(60_000);
    pane(1).hooks.ended({ event: "lost", reason: "gone" });
    expect(ssh.panesOf(session)).toHaveLength(2);
    pane(1).hooks.ended({ event: "exit", status: 0, signal: null });
    expect(ssh.panesOf(session).map((p) => p.id)).toEqual(["pane-1"]);
    now.mockRestore();
  });

  it("asks before several lines go into production", async () => {
    const session = await opened();
    expect(pane(0).hooks.mayPaste("uptime\n")).toBe(true);
    expect(pane(0).hooks.mayPaste("cd /srv\nrm -r cache")).toBe(false);
    expect(ssh.pasteAsk.value).toMatchObject({ lines: 2, text: "cd /srv\nrm -r cache" });
    ssh.close(session);
    expect(ssh.pasteAsk.value).toBeNull();
    connections.value = [{ ...web, environment: "staging" }];
    await opened();
    expect(pane(1).hooks.mayPaste("one\ntwo")).toBe(true);
  });

  it("hangs up a connection that comes through after its tab was closed", async () => {
    let finish: (id: string) => void = () => {};
    vi.mocked(sshConnect).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const session = ssh.open({ kind: "adhoc", host: "10.0.0.7", port: 22, username: "root" });
    expect(session.name).toBe("10.0.0.7");
    ssh.close(session);
    finish("late");
    await flush();
    expect(sshDisconnect).toHaveBeenCalledWith("late");
    expect(panes).toHaveLength(0);
  });
});
