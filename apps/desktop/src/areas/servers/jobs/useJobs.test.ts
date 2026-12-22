import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import { useToast } from "@/composables/useToast";

import { resetJobs, useJobs } from "./useJobs";

const answers = (...list: unknown[]): void => {
  const queue = [...list];
  invoke.mockImplementation(async (cmd: string) => {
    if (cmd !== "servers_request") return [];
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next && typeof next === "object" && "code" in next) throw next;
    return { data: next };
  });
};
const toasts = (): string[] => useToast().toasts.value.map((t) => `${t.kind}: ${t.title}`);

beforeEach(() => {
  vi.useFakeTimers();
  resetJobs();
  invoke.mockReset();
  for (const toast of useToast().toasts.value) useToast().dismiss(toast.id);
});
afterEach(() => {
  resetJobs();
  vi.useRealTimers();
});

describe("useJobs", () => {
  it("follows a job to its end, with its output on the way, and tells it", async () => {
    answers({ status: "pending" }, { status: "running", output: "step 1" }, { status: "completed", output: "step 1\nstep 2" });
    const jobs = useJobs();
    const ended = jobs.follow("a", { job_id: "7" }, { label: "Restart nginx", done: "nginx restarted" });
    expect(jobs.running.value).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(700);
    await vi.advanceTimersByTimeAsync(1500);
    expect(jobs.jobs.value[0]).toMatchObject({ state: "running", output: "step 1" });
    await vi.advanceTimersByTimeAsync(1500);
    expect(await ended).toMatchObject({ state: "done", output: "step 1\nstep 2" });
    expect(invoke).toHaveBeenCalledWith("servers_request", expect.objectContaining({ server: "a", method: "GET", path: "/jobs/7" }));
    expect(toasts()).toEqual(["success: nginx restarted"]);
    expect(localStorage.getItem("cipi.servers.jobs")).toBe("[]");
  });

  it("answers null when there is no job to follow", async () => {
    expect(await useJobs().follow("a", { message: "ok" }, { label: "x" })).toBeNull();
    expect(useJobs().jobs.value).toHaveLength(0);
  });

  it("waits for a server that is away, and goes on when it is back", async () => {
    answers({ code: "unreachable", message: "No route" }, { status: "completed" });
    const jobs = useJobs();
    void jobs.follow("a", { job_id: "1" }, { label: "Update Cipi" });
    await vi.advanceTimersByTimeAsync(700);
    expect(jobs.jobs.value[0]).toMatchObject({ state: "running", waiting: true });
    await vi.advanceTimersByTimeAsync(4000);
    expect(jobs.jobs.value[0]).toMatchObject({ state: "done", waiting: false });
  });

  it("gives up on a job the server does not know", async () => {
    answers({ code: "not_found", message: "No such job.", status: 404 });
    const ended = useJobs().follow("a", { job_id: "1" }, { label: "Deploy shop" });
    await vi.advanceTimersByTimeAsync(700);
    expect(await ended).toMatchObject({ state: "lost" });
    expect(toasts()).toEqual(["error: Deploy shop: failed"]);
  });

  it("opens the window of a job that leaves a password, without a toast", async () => {
    answers({ status: "completed", result: { user: "shop", password: "s3cret-pw" } });
    const jobs = useJobs();
    void jobs.follow("a", { job_id: "1" }, { label: "Create database" });
    await vi.advanceTimersByTimeAsync(700);
    expect(jobs.opened.value?.id).toBe("1");
    expect(toasts()).toEqual([]);
  });

  it("picks up after a restart what was still running", async () => {
    localStorage.setItem("cipi.servers.jobs", JSON.stringify([{ server: "a", id: "9", label: "Deploy shop", startedAt: Date.now() - 5000 }, { nonsense: 1 }]));
    answers({ status: "completed" });
    const jobs = useJobs();
    jobs.resume();
    jobs.resume();
    expect(jobs.running.value.map((j) => j.label)).toEqual(["Deploy shop"]);
    await vi.advanceTimersByTimeAsync(700);
    expect(toasts()).toEqual(["success: Deploy shop: finished"]);
  });

  it("clears what ended and keeps what runs", async () => {
    answers({ status: "completed" });
    const jobs = useJobs();
    void jobs.follow("a", { job_id: "1" }, { label: "One" });
    await vi.advanceTimersByTimeAsync(700);
    answers({ status: "running" });
    void jobs.follow("a", { job_id: "2" }, { label: "Two" });
    jobs.clear();
    expect(jobs.jobs.value.map((j) => j.label)).toEqual(["Two"]);
  });
});
