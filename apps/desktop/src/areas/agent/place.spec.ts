import { describe, expect, it } from "vitest";

import type { Project } from "@/areas/brief/useProjects";
import { inSite } from "@/areas/site/assistant/items";

import { placeOfAll } from "./place";

const project = (id: string, more: Partial<Project> = {}): Project =>
  ({ id, name: id, loose: false, url: `https://${id}.test`, site: { name: id, document_root: `/sites/${id}`, php: "8.4", framework: "laravel" }, brief: undefined, tasks: [], stories: [], work: [], ...more }) as Project;
const brief = (pieces: { path: string; text: string }[], flow: unknown = null): Project["brief"] => ({ pieces, flow }) as unknown as Project["brief"];

describe("the agent of every project", () => {
  const all = [
    project("shop", { brief: brief([{ path: "BRIEF.md", text: "# Shop" }, { path: "tasks/001-a.md", text: "---\nstatus: backlog\n---\n\n# A\n" }, { path: "tasks/002-b.md", text: "---\nstatus: done\n---\n\n# B\n" }], { kind: "larapilot" }) }),
    project("blog"),
    project("brief:club", { name: "A club", loose: true, url: "" }),
  ];

  it("is told where every project is and what it has", () => {
    const { context, root, among } = placeOfAll(all, false, []);
    expect(context).toContain("- `shop`: /sites/shop (a Laravel app, PHP 8.4, https://shop.test; has a brief; 1 task not done; uses Larapilot)");
    expect(context).toContain('- `brief:club`: /sites/brief:club ("A club", a brief whose project does not exist yet)');
    expect(context).not.toContain("The tools of `cipi`");
    expect(among).toEqual([]);
    expect(root).toHaveLength(3);
  });

  it("knows only the projects that were chosen, and Cipi when it may", () => {
    const { context, root, among, cipi } = placeOfAll(all, true, ["blog", "gone"]);
    expect(context).not.toContain("`shop`");
    expect(context).toContain("The tools of `cipi`");
    expect(root).toEqual([{ name: "blog", root: "/sites/blog" }]);
    expect(among).toEqual(["blog"]);
    expect(cipi).toBe(true);
  });

  it("names a file with its project, the innermost when one is in the other", () => {
    const ground = [{ name: "shop", root: "/sites/shop" }, { name: "admin", root: "/sites/shop/admin" }];
    expect(inSite("/sites/shop/app/User.php", ground)).toBe("shop/app/User.php");
    expect(inSite("/sites/shop/admin/app/User.php", ground)).toBe("admin/app/User.php");
    expect(inSite("/sites/shop", ground)).toBe("shop");
    expect(inSite("/sites/shopping/a.php", ground)).toBe("/sites/shopping/a.php");
    expect(inSite("/sites/shop/a.php", "/sites/shop")).toBe("a.php");
  });
});
