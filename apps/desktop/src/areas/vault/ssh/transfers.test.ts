import { beforeEach, describe, expect, it, vi } from "vitest";

import { IpcError } from "@/ipc/client";

import { sshFilesTaken, sshTransferCancel, sshTransferStart, type Progress } from "./api";
import type { Session } from "./sessions";
import { baseName, fraction, outcome, speedMeter, useTransfers } from "./transfers";

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));

vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: toastError }) }));
vi.mock("./api", () => ({
  sshFilesTaken: vi.fn(async () => []),
  sshLocalTaken: vi.fn(async () => []),
  sshTransferStart: vi.fn(async () => "job-1"),
  sshTransferCancel: vi.fn(async () => {}),
}));

const progress = (changes: Partial<Progress> = {}): Progress => ({
  files: 4,
  files_done: 0,
  bytes: 1000,
  bytes_done: 0,
  skipped: 0,
  failed: 0,
  current: "",
  failures: [],
  state: "running",
  problem: null,
  ...changes,
});
const refresh = vi.fn(async () => {});
const session = (id: string | null = "engine-1"): Session =>
  ({ key: "tab-1", id, name: "web", files: { refresh, state: { path: "/srv" } } }) as unknown as Session;

const { transfers, conflictAsk, upload, remove, cancel, clear } = useTransfers();
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
/** What the engine says about the last job. */
const say = (p: Progress): void => vi.mocked(sshTransferStart).mock.lastCall![2](p);

beforeEach(() => {
  vi.clearAllMocks();
  transfers.value = [];
});

describe("what a transfer says", () => {
  it("goes by bytes, and by files when there are none", () => {
    expect(fraction(progress({ bytes_done: 250 }))).toBe(0.25);
    expect(fraction(progress({ bytes: 0, files_done: 1 }))).toBe(0.25);
    expect(fraction(progress({ bytes: 100, bytes_done: 180 }))).toBe(1);
    expect(fraction(progress({ bytes: 0, files: 0 }))).toBe(0);
    expect(fraction(progress({ bytes: 0, files: 0, state: "done" }))).toBe(1);
  });

  it("tells how it ended", () => {
    const end = (p: Partial<Progress>) => outcome({ kind: "upload", progress: progress(p) });
    expect(end({ state: "done", files_done: 1 })).toBe("Uploaded 1 file");
    expect(end({ state: "done", files_done: 3, skipped: 1, failed: 2 })).toBe("Uploaded 3 files, 1 skipped, 2 failed");
    expect(end({ state: "cancelled", files_done: 2 })).toBe("Stopped after 2 files");
    expect(outcome({ kind: "delete", progress: progress({ state: "done", files_done: 303 }) })).toBe("Deleted 303 items");
    expect(end({ state: "failed", problem: "The disk is full" })).toBe("The disk is full");
  });

  it("measures the speed of the last seconds only", () => {
    const speed = speedMeter();
    expect(speed(0, 0)).toBe(0);
    expect(speed(1000, 1000)).toBe(1000);
    expect(speed(1000, 6000)).toBe(0);
    expect(speed(5000, 8000)).toBe(2000);
  });

  it("names paths of any computer", () => {
    expect(baseName("/srv/app/")).toBe("app");
    expect(baseName("C:\\Users\\dev\\a.txt")).toBe("a.txt");
  });
});

describe("uploading", () => {
  it("starts at once when no name is taken, and follows to the end", async () => {
    const over = upload(session(), ["/home/dev/dist"], "/srv");
    await settle();
    expect(sshTransferStart).toHaveBeenCalledWith(
      "engine-1",
      { kind: "upload", sources: ["/home/dev/dist"], folder: "/srv", conflict: "keep_both" },
      expect.any(Function),
    );
    expect(transfers.value[0]).toMatchObject({ id: "job-1", label: "dist", session: "tab-1" });
    say(progress({ bytes_done: 500 }));
    expect(fraction(transfers.value[0].progress)).toBe(0.5);
    say(progress({ state: "done", files_done: 4 }));
    await over;
    expect(refresh).toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("asks about names already there, and does what is answered", async () => {
    vi.mocked(sshFilesTaken).mockResolvedValue(["a.txt"]);
    void upload(session(), ["/home/dev/a.txt", "/home/dev/b.txt"], "/srv");
    await settle();
    expect(sshFilesTaken).toHaveBeenCalledWith("engine-1", "/srv", ["a.txt", "b.txt"]);
    expect(sshTransferStart).not.toHaveBeenCalled();
    conflictAsk.value?.answer("skip");
    await settle();
    expect(conflictAsk.value).toBeNull();
    expect(vi.mocked(sshTransferStart).mock.lastCall![1]).toMatchObject({ conflict: "skip" });
    expect(transfers.value[0].label).toBe("2 items");
  });

  it("uploads nothing when the question is dismissed", async () => {
    vi.mocked(sshFilesTaken).mockResolvedValue(["a.txt"]);
    const over = upload(session(), ["/home/dev/a.txt"], "/srv");
    await settle();
    conflictAsk.value?.answer(null);
    await over;
    expect(sshTransferStart).not.toHaveBeenCalled();
    expect(transfers.value).toHaveLength(0);
  });

  it("does nothing without a connection", async () => {
    await upload(session(null), ["/home/dev/a.txt"], "/srv");
    expect(sshFilesTaken).not.toHaveBeenCalled();
  });
});

describe("ending", () => {
  it("says so when it could not start", async () => {
    vi.mocked(sshTransferStart).mockRejectedValueOnce(new IpcError("The connection is closed", "closed"));
    const done = await remove(session(), ["/srv/old"]);
    expect(done?.progress).toMatchObject({ state: "failed", problem: "The connection is closed" });
    expect(toastError).toHaveBeenCalledWith("web: The connection is closed", undefined);
  });

  it("stops the engine's job, and clears only what is over", async () => {
    void remove(session(), ["/srv/a"]);
    void remove(session(), ["/srv/b"]);
    await settle();
    say(progress({ state: "done" }));
    await settle();
    cancel(transfers.value[1]);
    expect(sshTransferCancel).toHaveBeenCalledWith("job-1");
    clear("another-tab");
    expect(transfers.value).toHaveLength(2);
    clear("tab-1");
    expect(transfers.value.map((t) => t.label)).toEqual(["a"]);
  });
});
