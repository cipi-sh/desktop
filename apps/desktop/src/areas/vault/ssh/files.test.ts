import { beforeEach, describe, expect, it, vi } from "vitest";

import { IpcError } from "@/ipc/client";

import { sshFilesList, sshFilesRead, sshFilesRename, sshFilesWrite, type FileEntry } from "./api";
import { createFiles } from "./files";
import type { Session } from "./sessions";

vi.mock("./api", () => ({
  sshFilesList: vi.fn(),
  sshFilesRead: vi.fn(),
  sshFilesWrite: vi.fn(),
  sshFilesRename: vi.fn(async () => {}),
}));

const entry = (path: string): FileEntry => ({ path, name: path.split("/").pop() ?? "", kind: "file" }) as FileEntry;
const folder = (path: string, names: string[] = []) => ({
  path,
  home: "/home/cipi",
  entries: names.map((n) => entry(`${path}/${n}`)),
  truncated: false,
  space: null,
});
const session = { id: "engine-1" } as Session;
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(sshFilesList).mockImplementation(async (_id, path) => folder(path ?? "/home/cipi", ["a", "b"]));
});

describe("walking", () => {
  it("goes back and forward", async () => {
    const files = createFiles(session);
    await files.go(null);
    await files.go("/srv");
    files.back();
    await settle();
    expect(files.state).toMatchObject({ path: "/home/cipi", past: [], future: ["/srv"] });
    files.forward();
    await settle();
    expect(files.state).toMatchObject({ path: "/srv", past: ["/home/cipi"], future: [] });
  });

  it("stays where it was when a folder cannot be read", async () => {
    const files = createFiles(session);
    await files.go("/srv");
    vi.mocked(sshFilesList).mockRejectedValueOnce(new IpcError("You may not read /root", "denied"));
    expect(await files.go("/root")).toBe(false);
    expect(files.state).toMatchObject({ path: "/srv", error: "You may not read /root", loading: false });
  });

  it("ignores a slow answer overtaken by another", async () => {
    const files = createFiles(session);
    let finish: (value: ReturnType<typeof folder>) => void = () => {};
    vi.mocked(sshFilesList).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const slow = files.go("/slow");
    await files.go("/fast");
    finish(folder("/slow"));
    expect(await slow).toBe(false);
    expect(files.state.path).toBe("/fast");
  });

  it("keeps the selection that is still there after a refresh", async () => {
    const files = createFiles(session);
    await files.go("/srv");
    files.state.selected = ["/srv/a", "/srv/b"];
    vi.mocked(sshFilesList).mockResolvedValueOnce(folder("/srv", ["b"]));
    await files.rename(entry("/srv/a"), "c");
    expect(sshFilesRename).toHaveBeenCalledWith("engine-1", "/srv/a", "/srv/c");
    expect(files.state.selected).toEqual(["/srv/b"]);
  });
});

describe("editing", () => {
  const text = { kind: "text", path: "/srv/a", text: "one\r\ntwo\r\n", version: "v1", line_ends: "crlf" } as const;

  it("saves against the version it read, with the same line ends", async () => {
    vi.mocked(sshFilesRead).mockResolvedValue(text);
    vi.mocked(sshFilesWrite).mockResolvedValue("v2");
    const files = createFiles(session);
    await files.read(entry("/srv/a"));
    expect(files.state.open).toMatchObject({ text: "one\ntwo\n", crlf: true });
    files.state.open!.text = "one\n";
    expect(await files.save()).toBe(true);
    expect(sshFilesWrite).toHaveBeenCalledWith("engine-1", "/srv/a", "one\n", true, "v1");
    expect(files.state.open).toMatchObject({ version: "v2", saved: "one\n", conflict: false });
  });

  it("does not write over somebody else's change unless told to", async () => {
    vi.mocked(sshFilesRead).mockResolvedValue(text);
    vi.mocked(sshFilesWrite).mockRejectedValueOnce(new IpcError("It changed", "changed")).mockResolvedValue("v3");
    const files = createFiles(session);
    await files.read(entry("/srv/a"));
    expect(await files.save()).toBe(false);
    expect(files.state.open).toMatchObject({ conflict: true, version: "v1", saving: false });
    expect(await files.save(true)).toBe(true);
    expect(vi.mocked(sshFilesWrite).mock.lastCall![4]).toBeNull();
  });

  it("says why it does not open", async () => {
    vi.mocked(sshFilesRead).mockResolvedValue({ kind: "binary" } as never);
    const files = createFiles(session);
    await files.read(entry("/srv/a"));
    expect(files.state.open?.problem).toContain("not a text file");
  });
});
