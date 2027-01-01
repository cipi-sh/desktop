import { beforeEach, describe, expect, it, vi } from "vitest";

import { find, lineIn } from "./fuzzy";
import { foldersTo, moved, tabNames } from "./paths";
import { packager, runsOf } from "./runs";
import { treeRows } from "./treeRows";

const api = vi.hoisted(() => ({ lookAtFiles: vi.fn(), readFile: vi.fn(), writeFile: vi.fn(), allFiles: vi.fn(), makeFile: vi.fn(), renameFile: vi.fn(), trashFile: vi.fn() }));
vi.mock("../api", () => api);
import { createCode, isDirty } from "./useCode";

describe("finding a file", () => {
  const paths = ["app/Http/Controllers/OrderController.php", "app/Models/Order.php", "app/Models/OrderLine.php", "resources/views/orders/index.blade.php"];
  it("puts the name before the folders", () => {
    expect(find(paths, "order")[0]).toBe("app/Models/Order.php");
    expect(find(paths, "ordcon")[0]).toBe("app/Http/Controllers/OrderController.php");
    expect(find(paths, "views index")).toEqual(["resources/views/orders/index.blade.php"]);
    expect(find(paths, "zzz")).toEqual([]);
  });
  it("starts with what was opened last, and takes a line", () => {
    expect(find(paths, "", ["app/Models/Order.php"])[0]).toBe("app/Models/Order.php");
    expect(lineIn("Order.php:42")).toBe(42);
    expect(find(paths, "OrderLine:3")[0]).toBe("app/Models/OrderLine.php");
  });
});

describe("paths", () => {
  it("knows the folders above, and follows a new name", () => {
    expect(foldersTo("a/b/c.php")).toEqual(["a", "a/b"]);
    expect(moved("a/b/c.php", "a/b", "a/z")).toBe("a/z/c.php");
    expect(moved("a/bc.php", "a/b", "a/z")).toBe("a/bc.php");
  });
  it("tells two tabs of one name apart", () => {
    expect(tabNames(["app/Models/User.php", "app/Policies/User.php", "x.php"]).get("app/Policies/User.php")).toEqual({ name: "User.php", hint: "Policies" });
  });
});

describe("the tree", () => {
  const folder = (path: string) => ({ name: path.split("/").pop() ?? "", path, kind: "folder" as const, size: 0 });
  const file = (path: string) => ({ ...folder(path), kind: "file" as const });
  it("shows what is open, and where something changed", () => {
    const rows = treeRows({ "": [folder("app"), file("a.php")], app: [folder("app/Models")] }, ["app"], new Map([["app/Models/User.php", "modified" as const], ["a.php", "added" as const]]));
    expect(rows.map((r) => [r.path, r.depth, r.open, r.touched, r.change])).toEqual([
      ["app", 0, true, true, null], ["app/Models", 1, false, true, null], ["a.php", 0, false, false, "added"],
    ]);
  });
});

describe("what can be run", () => {
  it("reads the scripts, and leaves out what Composer runs by itself", () => {
    const groups = runsOf("laravel", '{"scripts":{"test":"x","post-install-cmd":"y"}}', '{"scripts":{"dev":"vite"}}', ["pnpm-lock.yaml"]);
    expect(groups.map((g) => g.name)).toEqual(["Artisan", "pnpm", "Composer"]);
    expect(groups.flatMap((g) => g.commands.map((c) => c.run))).toEqual(expect.arrayContaining(["pnpm run dev", "composer run test"]));
    expect(JSON.stringify(groups)).not.toContain("post-install");
  });
  it("asks before what empties the database", () => {
    const fresh = runsOf("laravel", null, null, [])[0]?.commands.filter((c) => c.run.includes("fresh"));
    expect(fresh?.every((c) => c.loses)).toBe(true);
    expect(packager([])).toBe("npm");
  });
});

describe("the files that are open", () => {
  beforeEach(() => {
    localStorage.clear();
    for (const mock of Object.values(api)) mock.mockReset();
    api.readFile.mockImplementation((_: string, path: string) => Promise.resolve({ text: `text of ${path}`, stamp: "1" }));
    api.lookAtFiles.mockResolvedValue({ folders: { "": [] }, files: {} });
  });
  const file = (code: ReturnType<typeof createCode>, path: string) => {
    const found = code.find(path);
    if (!found) throw new Error(`${path} is not open`);
    return found;
  };

  it("gives the tab of a file only looked at to the next", async () => {
    const code = createCode("s");
    await code.open("a", { passing: true });
    await code.open("b", { passing: true });
    expect(code.code.tabs.map((t) => t.path)).toEqual(["b"]);
    code.change("b", "mine");
    await code.open("c", { passing: true });
    expect(code.code.tabs.map((t) => t.path)).toEqual(["b", "c"]);
  });

  it("does not write over what something else wrote", async () => {
    const code = createCode("s");
    await code.open("a");
    code.change("a", "mine");
    api.writeFile.mockRejectedValueOnce({ code: "changed", message: "x" });
    await expect(code.save("a")).rejects.toMatchObject({ code: "changed" });
    expect(file(code, "a").conflict).toBe(true);
    api.writeFile.mockResolvedValueOnce("2");
    await code.save("a", true);
    expect(api.writeFile).toHaveBeenLastCalledWith("s", "a", "mine", null);
    expect(file(code, "a")).toMatchObject({ conflict: false, saved: "mine", stamp: "2" });
  });

  it("takes what changed on the disk, unless there is something to lose", async () => {
    const code = createCode("s");
    await code.open("a");
    await code.open("b");
    code.change("b", "mine");
    api.readFile.mockResolvedValue({ text: "theirs", stamp: "2" });
    api.lookAtFiles.mockResolvedValue({ folders: { "": [] }, files: { a: "2", b: "2" } });
    await code.look();
    expect(file(code, "a").text).toBe("theirs");
    expect(file(code, "b")).toMatchObject({ text: "mine", conflict: true });
  });

  it("keeps what was not saved over a restart", async () => {
    const code = createCode("s");
    await code.open("a");
    code.change("a", "mine");
    code.keepNow();
    const again = createCode("s");
    await vi.waitFor(() => expect(again.find("a")?.state).toBe("text"));
    expect(isDirty(file(again, "a"))).toBe(true);
    expect(file(again, "a")).toMatchObject({ text: "mine", saved: "text of a", conflict: false });
  });
});
