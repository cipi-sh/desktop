import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

import type { Project } from "@/areas/brief/useProjects";

const TASK = (title: string, status: string, order: number): string => `---\nstatus: ${status}\norder: ${order}\n---\n\n# ${title}\n`;
const { ask, stop } = vi.hoisted(() => ({ ask: vi.fn(), stop: vi.fn() }));
const chats = reactive<{ open: Record<string, { id: string; state: string }> }>({ open: {} });
const briefs = reactive<Record<string, { pieces: { path: string; text: string; size: number; changed: number }[] }>>({});
const put = (site: string, path: string, text: string): void => {
  const all = (briefs[site] ??= { pieces: [] }).pieces;
  const at = all.find((p) => p.path === path);
  if (at) at.text = text;
  else all.push({ path, text, size: 1, changed: 1 });
};
vi.mock("@/areas/brief/assistant", () => ({ ask }));
vi.mock("@/areas/site/assistant/useChats", () => ({ useChats: () => ({ chats, stop }) }));
vi.mock("@/areas/brief/store", () => ({
  useBriefs: () => ({ briefs, look: async () => {}, patch: async (site: string, path: string, change: (text: string) => string) => put(site, path, change(briefs[site]!.pieces.find((p) => p.path === path)!.text)) }),
}));

import { tasksOf, type Status } from "./lib/task";
import { useQueue } from "./queue";

let n = 0;
let site = "";
const queue = (): ReturnType<typeof useQueue> => useQueue(() => ({ id: site, name: site }) as Project);
const task = (i: number) => tasksOf(briefs[site]!.pieces).find((t) => t.path === `tasks/00${i}.md`)!;
/** The conversation is over, and left the task like this. */
async function ends(i: number, status: Status, state = "idle"): Promise<void> {
  put(site, `tasks/00${i}.md`, TASK(`Task ${i}`, status, i));
  chats.open[queue().work(site).now!.chat]!.state = state;
  await flushPromises();
}
beforeEach(() => {
  site = `shop-${++n}`;
  for (const i of [1, 2, 3]) put(site, `tasks/00${i}.md`, TASK(`Task ${i}`, "backlog", i));
  stop.mockReset();
  ask.mockReset().mockImplementation(async () => {
    const id = `chat-${site}-${Object.keys(chats.open).length}`;
    return (chats.open[id] = { id, state: "working" });
  });
});

describe("the tasks given to an assistant", () => {
  it("does one at a time, and what was given after waits", async () => {
    await queue().give(task(1));
    await queue().give(task(3));
    await queue().give(task(3));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(task(1).status).toBe("doing");
    expect(queue().work(site)).toMatchObject({ now: { path: "tasks/001.md" }, next: ["tasks/003.md"] });
    await ends(1, "review");
    expect(ask).toHaveBeenCalledTimes(2);
    expect(queue().work(site)).toMatchObject({ now: { path: "tasks/003.md" }, next: [] });
    await ends(3, "review");
    // Nobody asked for the second.
    expect(queue().work(site).now).toBeNull();
    expect(task(2).status).toBe("backlog");
  });

  it("goes through the backlog from the top, until it is empty", async () => {
    await queue().onward();
    await ends(1, "review");
    await ends(2, "done");
    expect(queue().work(site)).toMatchObject({ now: { path: "tasks/003.md" }, onward: true });
    await ends(3, "review");
    expect(queue().work(site)).toMatchObject({ now: null, onward: false, halted: "" });
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("does not go on from a task that is not finished, and says so", async () => {
    await queue().onward();
    await ends(1, "doing");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(queue().work(site)).toMatchObject({ now: null, onward: false });
    expect(queue().work(site).halted).toContain("not finished");
  });

  it("does not go on after an error either", async () => {
    await queue().onward();
    await ends(1, "review", "failed");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(queue().work(site).onward).toBe(false);
  });

  it("leaves the task where it was when no assistant is ready", async () => {
    ask.mockResolvedValue(null);
    await queue().onward();
    expect(task(1).status).toBe("backlog");
    expect(queue().work(site)).toMatchObject({ now: null, onward: false });
  });

  it("stops the conversation and what was to come", async () => {
    await queue().onward();
    await queue().stop();
    expect(stop).toHaveBeenCalledTimes(1);
    await ends(1, "review", "idle");
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
