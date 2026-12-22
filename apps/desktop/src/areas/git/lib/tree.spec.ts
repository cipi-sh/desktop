import { describe, expect, it } from "vitest";

import { buildTree, treeRows } from "./tree";

const files = [
  "app/Http/Controllers/CartController.php",
  "app/Http/Controllers/Api/OrderController.php",
  "routes/web.php",
  "readme.md",
].map((path) => ({ path }));

const draw = (folded: string[] = []): string[] =>
  treeRows(buildTree(files), new Set(folded)).map((r) => `${"  ".repeat(r.depth)}${r.name}`);

describe("the file tree", () => {
  it("draws folders first and folders with one folder as one", () => {
    expect(draw()).toEqual([
      "app/Http/Controllers",
      "  Api",
      "    OrderController.php",
      "  CartController.php",
      "routes",
      "  web.php",
      "readme.md",
    ]);
  });

  it("leaves out what is in a folded folder but still knows its files", () => {
    expect(draw(["app/Http/Controllers"])).toEqual(["app/Http/Controllers", "routes", "  web.php", "readme.md"]);
    const [folder] = treeRows(buildTree(files), new Set(["app/Http/Controllers"]));
    expect(folder.kind === "folder" && folder.files.map((f) => f.path)).toEqual([
      "app/Http/Controllers/Api/OrderController.php",
      "app/Http/Controllers/CartController.php",
    ]);
  });
});
