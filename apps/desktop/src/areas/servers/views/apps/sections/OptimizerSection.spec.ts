import { afterEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import { changedParts, cleanRule, cleanSource, does, readRedirects, redirectProblem, ruleAt, siblings, sourceProblem, type Optimizer, type Source } from "./optimizer/rules";
import OptimizerSection from "./OptimizerSection.vue";
import { openSection, type Bench } from "./parts/testing";

const SOURCE: Source = {
  enabled: true,
  rules: [
    { id: "site", match: "/*", set: { "html.lang": "it" }, rules: [{ id: "home", match: "/", set: { title: "Shop" } }] },
    { id: "cart", match: ["/cart", "/checkout/*"], enabled: false, set: { "meta.robots": "noindex" } },
  ],
  redirects: [{ from: "/old", to: "/new" }],
  translations: { source: "it", languages: ["en"], collect: true },
};
const LIVE: Optimizer = { enabled: true, has_file: true, engine: true, version: 7, applied_at: "2026-11-24T11:00:00Z", source: SOURCE, summary: { translations: { en: 1 } } };
let bench: Bench;
const open = async (at = "", live: Optimizer = LIVE): Promise<void> => {
  bench = await openSection(
    OptimizerSection,
    invoke,
    {
      "GET /apps/shop/optimizer": { data: live },
      "GET /apps/shop/optimizer/versions": { data: { current: 7, versions: [{ version: 7, applied_at: "2026-11-24T11:00:00Z" }, { version: 6, applied_at: "2026-11-20T11:00:00Z" }] } },
      "GET /apps/shop/optimizer/tm/en": { data: { language: "en", translations: { Carrello: "Cart" } } },
      "GET /apps/shop/optimizer/missing": { data: { missing: [{ lang: "en", text: "Resi" }] } },
      "POST /apps/shop/optimizer/preview": { data: { changed: true, added: 1, removed: 1, before_bytes: 10, after_bytes: 12, diff: "-<title>a</title>\n+<title>b</title>", path: "/" } },
    },
    { at: `/servers/aaaaaaaaaa/apps/shop/optimizer${at}` },
  );
};
const sent = (): Source => (bench.changes()[0].body as { rules: Source }).rules;
afterEach(() => bench?.wrapper.unmount());

describe("the Optimizer", () => {
  it("writes a rule inside another, tries it unapplied, and applies the whole file", async () => {
    await open();
    await bench.click("Open home");
    await bench.type("Name", "front");
    await bench.type("Value", "Shoes made by hand");
    expect(bench.text()).toContain("Not applied yet: page rules");
    await bench.click("Show the difference");
    expect(bench.text()).toContain("The rules change it");
    const wanted = { ...SOURCE, rules: [{ ...SOURCE.rules?.[0], rules: [{ id: "front", match: "/", set: { title: "Shoes made by hand" } }] }, SOURCE.rules?.[1]] };
    expect(bench.changes()[0]).toEqual({ method: "POST", path: "/apps/shop/optimizer/preview", body: { path: "/", rules: wanted } });
    await bench.click("Apply");
    expect(bench.changes()[1]).toEqual({ method: "PUT", path: "/apps/shop/optimizer/rules", body: { rules: wanted } });
  });

  it("does not take JSON over that cannot be read, nor apply it", async () => {
    await open();
    await bench.click("JSON");
    await bench.type("The rule as JSON", '{ "id": "site", "canonical": "self" }');
    expect(bench.button("Apply").disabled).toBe(false);
    await bench.type("The rule as JSON", '{ "id": ');
    expect(bench.text()).toContain("The JSON of the rule cannot be read");
    expect(bench.button("Apply").disabled).toBe(true);
    await bench.type("The rule as JSON", '{ "id": "site", "canonical": "self" }');
    await bench.click("Apply");
    expect(sent().rules?.[0]).toEqual({ id: "site", canonical: "self", rules: SOURCE.rules?.[0].rules });
  });

  it("turns a rule off without losing it", async () => {
    await open();
    await bench.type("site is on", "");
    await bench.click("Apply");
    expect(sent().rules?.[0]).toEqual({ ...SOURCE.rules?.[0], enabled: false });
  });

  it("saves the texts that were filled in, and asks to apply them", async () => {
    await open("?tab=languages");
    await bench.type("Resi in en", " Returns ");
    await bench.click("Remove the translation of Carrello");
    await bench.click("Save 2 texts");
    expect(bench.changes()).toEqual([{ method: "PUT", path: "/apps/shop/optimizer/tm/en", body: { entries: { Resi: "Returns", Carrello: null } } }]);
    await bench.click("Apply now");
    expect(bench.changes()[1]).toEqual({ method: "PUT", path: "/apps/shop/optimizer/rules", body: { rules: SOURCE } });
  });

  it("goes back to a version, after asking", async () => {
    await open("?tab=versions");
    await bench.click("Go back to it");
    expect(bench.changes()).toEqual([]);
    const dialog = document.querySelector("[role=alertdialog], [role=dialog]") as HTMLElement;
    await bench.click("Go back to it", dialog);
    expect(bench.changes()).toEqual([{ method: "POST", path: "/apps/shop/optimizer/rollback", body: { version: 6 } }]);
  });

  it("starts with a file when there is none", async () => {
    await open("", { enabled: false, has_file: false, engine: true, source: null });
    await bench.click("Start with a first rule");
    expect(bench.changes()[0].path).toBe("/apps/shop/optimizer/init");
  });
});

describe("the rules of a file", () => {
  it("are found and moved by their place", () => {
    expect(ruleAt(SOURCE.rules, [0, 0])?.id).toBe("home");
    expect(ruleAt(SOURCE.rules, [3, 0])).toBeNull();
    const source = JSON.parse(JSON.stringify(SOURCE)) as Source;
    siblings(source, [1, 0]).push({ id: "inside" });
    expect(source.rules?.[1].rules).toEqual([{ id: "inside" }]);
  });
  it("are written without what is empty", () => {
    expect(cleanRule({ id: "a", note: "", enabled: true, match: [], set: { "": "x", title: null }, headers: { "": "" }, replace: [{ text: "", with: "b" }], remove: false, text: "", rules: [] })).toEqual({ id: "a", set: { title: null } });
    expect(cleanSource({ redirects: [{ from: "/a", to: "/b", status: 301 }], performance: { lazy_images: false, images: [] } })).toEqual({ redirects: [{ from: "/a", to: "/b" }] });
  });
  it("say what they do in a few words", () => {
    expect(does({ set: { title: "a", "meta.robots": "b" }, canonical: "self", replace: { text: "x" }, select: "img", attr: {}, add_class: "y" })).toEqual(["title, meta.robots", "canonical", "1 text replaced", "img: attr, add class"]);
  });
  it("tell what was changed, and what stops them", () => {
    expect(changedParts(SOURCE, { ...SOURCE, performance: { preconnect: true }, redirects: [] })).toEqual(["redirects", "performance"]);
    expect(changedParts(SOURCE, { ...SOURCE, performance: { preconnect: false } })).toEqual([]);
    expect(sourceProblem({ rules: [{ id: "a" }, { rules: [{ id: "a" }] }] })).toContain("name");
    expect(sourceProblem({ rules: [{ rules: [{ remove: true }] }] })).toContain("does not say which");
    expect(sourceProblem({ translations: { source: "" } })).toContain("language");
    expect(sourceProblem(SOURCE)).toBeNull();
  });
  it("read a pasted list of redirects", () => {
    expect(readRedirects("/a /b\n\n/c\t->\thttps://x.example.com 302\nnope\n/d /e 500\n/f")).toEqual({ redirects: [{ from: "/a", to: "/b" }, { from: "/c", to: "https://x.example.com", status: 302 }], wrong: ["nope", "/d /e 500", "/f"] });
    const twice = [{ from: "/a", to: "/b" }, { from: "/a", to: "/c" }];
    expect(redirectProblem(twice[0], twice)).toContain("already");
    expect(redirectProblem({ from: "/a", to: "/a" }, [])).toContain("itself");
  });
});
