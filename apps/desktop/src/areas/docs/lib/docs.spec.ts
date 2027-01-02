import { describe, expect, it } from "vitest";

import type { Piece } from "@/areas/brief/api";
import { readMermaid } from "@/areas/brief/draw/mermaid";
import { empty, join, newShape } from "@/areas/brief/draw/model";

import { readBlock, writeBlock } from "./diagram";
import { DOCS_POINTER, GUIDE, isOldGuide } from "./guide";
import { linkMap, linksIn, relative, resolve, rewritten } from "./links";
import { renderPage } from "./render";
import { search } from "./search";
import { flat, front, headings, moves, treeOf, withCheck } from "./tree";

const page = (path: string, text = `# ${path}\n`): Piece => ({ path, text, size: text.length, changed: 1 });
const ids = (pieces: Piece[], orders = {}): string[] => flat(treeOf(pieces, orders).tree).map((l) => `${" ".repeat(l.depth)}${l.id}`);

describe("the tree of the pages", () => {
  const all = [
    page("README.md", "# Shop\n"), page("AGENTS.md"), page("files/note.md"), { ...page("files/a.png"), text: null },
    page("how.md", "# How it works\n"), page("how/mail.md", "# Mail\n"), page("how/10-jobs.md", "# 10 jobs\n"), page("how/2-queues.md", "# 2 queues\n"),
    page("api/README.md", "---\nchecked: 2026-11-27\n---\n\n# The API\n"), page("api/v2/tokens.md", "no title"),
  ];
  it("puts pages under the one they belong to", () => {
    expect(ids(all)).toEqual(["how", " how/2-queues", " how/10-jobs", " how/mail", "api", " api/v2", "  api/v2/tokens"]);
    const { home, byId } = treeOf(all);
    expect(home?.title).toBe("Shop");
    expect(byId.get("api")).toMatchObject({ file: "api/README.md", title: "The API" });
    expect(byId.get("api/v2")).toMatchObject({ file: null, title: "V2" });
    expect(byId.get("api/v2/tokens")?.title).toBe("Tokens");
  });
  it("follows the order that was chosen, and the titles for the rest", () => {
    expect(ids(all, { "": ["api"], how: ["mail", "gone"] })).toEqual(["api", " api/v2", "  api/v2/tokens", "how", " how/mail", " how/2-queues", " how/10-jobs"]);
  });
  it("shows both when two pages want the same place", () => {
    expect(ids([page("how.md"), page("how/README.md")]).sort()).toEqual(["how", "how.md"]);
  });
  it("moves a page with what is under it", () => {
    const { entries, files } = moves(all, treeOf(all).byId.get("how")!, "api", "inside");
    expect(entries).toEqual([["how.md", "api/inside.md"], ["how", "api/inside"]]);
    expect(files.get("how/mail.md")).toBe("api/inside/mail.md");
    expect(moves(all, treeOf(all).byId.get("api")!, "", "http").entries).toEqual([["api", "http"]]);
  });
  it("keeps the rest when a page is found still right", () => {
    expect(withCheck("# A\n", "2026-11-27")).toBe("---\nchecked: 2026-11-27\n---\n\n# A\n");
    expect(withCheck("---\nowner: Ada\nchecked: 2026-01-01\n---\n\n# A\n", "2026-11-27")).toBe("---\nowner: Ada\nchecked: 2026-11-27\n---\n\n# A\n");
    expect(withCheck("---\nowner: Ada\n---\n\n# A\n", "2026-11-27")).toBe("---\nowner: Ada\nchecked: 2026-11-27\n---\n\n# A\n");
  });
  it("names the headings as GitHub does", () => {
    const text = "# A\n\n## What's `.env` for?\n\n```bash\n# not one\n```\n\n## Perché no\n\n## Perché no\n";
    expect(headings(text).map((h) => h.anchor)).toEqual(["a", "whats-env-for", "perché-no", "perché-no-1"]);
    expect(front("---\na: 1\n---\n\n# T").body).toBe("# T");
    expect(front("---\n\n# T").head).toBe("");
  });
});

describe("links", () => {
  it("knows what each one leads to", () => {
    expect(resolve("how/mail.md", "../api/README.md#tokens")).toEqual({ page: "api/README.md", anchor: "tokens" });
    expect(resolve("how/mail.md", "../../app/Mail/Sent.php#L12")).toEqual({ code: "app/Mail/Sent.php", line: 12 });
    expect(resolve("how/mail.md", "#top")).toEqual({ page: "how/mail.md", anchor: "top" });
    expect(resolve("a.md", "https://example.test/a.md")).toEqual({ web: "https://example.test/a.md" });
    expect(resolve("a.md", "../../outside.md")).toBeNull();
    expect(resolve("a.md", "a%20b.md")).toEqual({ page: "a b.md", anchor: "" });
  });
  it("finds the shortest way between two pages", () => {
    expect(relative("how/mail.md", "how/jobs.md")).toBe("jobs.md");
    expect(relative("how/mail.md", "README.md")).toBe("../README.md");
    expect(relative("README.md", "how/mail.md")).toBe("how/mail.md");
  });
  it("leaves code alone", () => {
    expect(linksIn("[a](a.md) `[b](b.md)`\n\n```\n[c](c.md)\n```\n\n![d](files/d.png)\n[e]: e.md\n")).toEqual(["a.md", "files/d.png", "e.md"]);
  });
  it("follows the pages that move", () => {
    const moved = new Map([["how/mail.md", "mail.md"], ["how/files.md", "files.md"]]);
    // The page that moved.
    expect(rewritten("[up](../README.md) [code](../../app/A.php) [with](files.md#x) ![p](../files/a.png) [web](https://a.test) `[no](../README.md)`", "how/mail.md", "mail.md", moved))
      .toBe("[up](README.md) [code](../app/A.php) [with](files.md#x) ![p](files/a.png) [web](https://a.test) `[no](../README.md)`");
    // One that stayed.
    expect(rewritten("[m](how/mail.md#two) [other](how/x.md)\n\n[r]: how/mail.md\n", "README.md", "README.md", moved)).toBe("[m](mail.md#two) [other](how/x.md)\n\n[r]: mail.md\n");
  });
  it("says who leads to a page and what leads nowhere", () => {
    const { to, lost } = linkMap([page("README.md", "[a](how) [b](gone.md) [c](how/mail.md) [c](how/mail.md)"), page("how.md", "[home](./)"), page("how/mail.md", "[self](#a)")]);
    expect([...to]).toEqual([["how.md", ["README.md"]], ["how/mail.md", ["README.md"]], ["README.md", ["how.md"]]]);
    expect(lost.get("README.md")).toEqual(["gone.md"]);
  });
});

describe("search", () => {
  const pages = [
    { path: "a.md", title: "Refunds", text: "# Refunds\n\nHow money goes back.\n\n## By card\n\nThrough **Stripe**, within ten days.\n" },
    { path: "b.md", title: "Set up", text: "# Set up\n\n```mermaid\nflowchart TD\n  a[Stripe]\n```\n\nAsk for the Stripe key.\n" },
    { path: "c.md", title: "Città", text: "# Città\n" },
  ];
  it("wants every word, and starts from the title", () => {
    expect(search(pages, "stripe").map((f) => f.path)).toEqual(["a.md", "b.md"]);
    expect(search(pages, "refunds stripe")[0]).toMatchObject({ path: "a.md", excerpt: "Through Stripe, within ten days.", anchor: "by-card" });
    expect(search(pages, "stripe")[1]?.excerpt).toBe("Ask for the Stripe key.");
    expect(search(pages, "citta").map((f) => f.path)).toEqual(["c.md"]);
    expect(search(pages, "stripe nothing")).toEqual([]);
    expect(search(pages, "  ")).toEqual([]);
  });
});

describe("a drawing in a page", () => {
  it("keeps its words for GitHub and its places for us", () => {
    const d = empty();
    d.shapes.push(newShape(d, "person", { x: 100, y: 40 }, { text: "Customer", colour: "blue" }));
    d.shapes.push(newShape(d, "text", { x: 400, y: 40 }, { text: "Later", colour: "red" }));
    d.shapes.push(newShape(d, "database", { x: 100, y: 300 }, { text: "Orders" }));
    join(d, "n1", "n3", { text: "buys" });
    d.strokes.push({ id: "s1", colour: "lime", points: [[1, 2], [3, 4], [5, 6]] });
    const code = writeBlock(d);
    expect(readMermaid(code)?.shapes).toHaveLength(3);
    expect(readBlock(code)).toEqual(d);
  });
  it("draws what an assistant wrote, and refuses what it cannot", () => {
    expect(readBlock("flowchart LR\n  a[One] --> b[Two]")?.shapes.map((s) => s.text)).toEqual(["One", "Two"]);
    expect(readBlock('flowchart LR\n  a[One]\n  %% cipi {"at":{"a":["x"]}}')?.shapes[0]?.w).toBeGreaterThan(0);
    expect(readBlock("sequenceDiagram\n  A->>B: hi")).toBeNull();
  });
});

describe("a page to read", () => {
  it("keeps the code of a drawing, arrows and all", () => {
    const code = /data-code="([^"]+)"/.exec(renderPage("```mermaid\nflowchart TD\n  a[One] --> b[\"Two\"]\n```\n"))?.[1];
    expect(decodeURIComponent(code ?? "")).toBe('flowchart TD\n  a[One] --> b["Two"]');
  });
  it("asks nothing of other servers, and runs nothing", () => {
    const html = renderPage("![x](https://example.com/a.png)\n\n<script>alert(1)</script><img src=x onerror=alert(1)>\n\n[y](javascript:alert(1))\n");
    expect(html).not.toMatch(/<img|<script|onerror|javascript:/);
  });
});

describe("what the assistants are told", () => {
  it("points to the docs, and leaves the pointer of the brief", () => {
    const first = DOCS_POINTER.point("# Mine\n\n<!-- cipi-brief -->\nx\n<!-- /cipi-brief -->\n", true);
    expect(DOCS_POINTER.known(first)).toBe(true);
    expect(DOCS_POINTER.point(first, true)).toBe(first);
    expect(DOCS_POINTER.point(first, false)).toBe("# Mine\n\n<!-- cipi-brief -->\nx\n<!-- /cipi-brief -->\n");
    expect(DOCS_POINTER.point(DOCS_POINTER.point("", true), false)).toBe("");
  });
  it("knows its own guide", () => {
    expect(isOldGuide(GUIDE)).toBe(false);
    expect(isOldGuide("cipi-docs:0")).toBe(true);
    expect(isOldGuide("# Ours")).toBe(false);
  });
});
