import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { createMemoryHistory, createRouter, type Router } from "vue-router";

import type { Pixels, Size } from "./lib/edit";

const SITES = [{ name: "crm", framework: "laravel", secure: true, web_subpath: "public" }, { name: "blog", framework: "wordpress", secure: true, web_subpath: "" }];
vi.mock("@/ipc/client", async (original) => ({ ...(await original<object>()), sitesAndParked: async () => ({ sites: SITES, parked: [] }), pickSaveFile: async () => "/Users/jamie/Desktop/cut.png" }));
vi.mock("@/composables/useDaemon", () => ({ useDaemon: () => ({ report: ref({ tld: "test", resolver_installed: true, http: { bound: 80 }, https: { bound: 443 } }), refresh: vi.fn() }) }));
const disk = vi.hoisted(() => ({
  files: new Map<string, number>(),
  text: new Map<string, string>(),
  log: [] as string[],
  asks: [] as Record<string, unknown>[],
}));
vi.mock("@/areas/site/api", () => ({
  searchFiles: async (_: string, { text }: { text: string }) => ({ files: [...disk.text].filter(([, body]) => body.includes(text)).map(([path]) => ({ path, hits: [] })), more: false }),
  replaceInFiles: async (_: string, { text }: { text: string }, to: string, paths: string[]) => {
    for (const p of paths) disk.text.set(p, disk.text.get(p)!.split(text).join(to));
    disk.log.push(`replace ${text} with ${to}`);
  },
}));
vi.mock("./backend", () => {
  const key = ({ site, path }: { site: string | null; path: string }): string => `${site ?? ""}:${path}`;
  return {
    lookIn: async (site: string) => ({ pictures: [...disk.files].filter(([k]) => k.startsWith(`${site}:`)).map(([k, size]) => ({ path: k.slice(site.length + 1), size, width: 800, height: 400, at: 1 })), more: false }),
    lookAt: async (paths: string[]) => ({ pictures: paths.map((path) => ({ path, size: 1000, width: 800, height: 400, at: 1 })), more: false }),
    finder: async () => ({ ready: false, size: 4_574_861 }),
    read: async (place: { site: string | null; path: string }) => {
      if (!disk.files.has(key(place))) throw new Error("It is not there any more.");
      return new Uint8Array(disk.files.get(key(place))!);
    },
    write: async (place: { site: string | null; path: string }, bytes: Uint8Array, replace: boolean) => {
      if (!replace && disk.files.has(key(place))) throw Object.assign(new Error(`There is already a ${place.path}.`), { code: "exists" });
      disk.files.set(key(place), bytes.length);
      disk.log.push(`write ${key(place)}`);
    },
    trash: async (place: { site: string | null; path: string }) => {
      disk.files.delete(key(place));
      disk.log.push(`trash ${key(place)}`);
    },
    encode: async (_: Pixels, ask: Record<string, unknown>) => {
      disk.asks.push(ask);
      return new Uint8Array(300);
    },
    cut: async ({ width, height }: Size) => new Uint8ClampedArray(width * height).map((_, i) => (i % width < width / 2 ? 0 : 255)),
  };
});
// There is no canvas here: the pictures are all of 800 by 400, and white.
vi.mock("./render", () => {
  const layer = { canvas: {} as HTMLCanvasElement, size: { width: 800, height: 400 } };
  const white = (): Pixels => ({ width: 800, height: 400, data: new Uint8ClampedArray(800 * 400 * 4).fill(255) });
  return { SMALL: 1500, open: async () => layer, smaller: () => layer, pixelsOf: white, placed: white, shown: white, put: () => {}, developed: async () => white(), canvasOf: () => ({ toDataURL: () => "data:," }) };
});

import { routes } from "./routes";
import { resetImages, useImages } from "./store";
import { tools } from "./tools";

let router: Router;
const opened: VueWrapper[] = [];
async function at(path: string): Promise<VueWrapper> {
  router = createRouter({ history: createMemoryHistory(), routes: [...routes, { path: "/sites/:name", component: { template: "<i/>" } }] });
  await router.push(path);
  const w = mount({ template: "<RouterView />" }, { global: { plugins: [router] }, attachTo: document.body });
  opened.push(w);
  await vi.dynamicImportSettled();
  await flushPromises();
  await vi.dynamicImportSettled();
  await flushPromises();
  return w;
}
const edit = async (path = "public/images/hero.jpg"): Promise<VueWrapper> => {
  const w = await at(`/images?site=crm&path=${encodeURIComponent(path)}`);
  await vi.waitFor(() => expect(router.currentRoute.value.path).toMatch(/^\/images\/edit\//));
  await vi.dynamicImportSettled();
  await flushPromises();
  return w;
};
const press = async (w: VueWrapper, id: string): Promise<void> => {
  await w.get(`[data-testid="${id}"]`).trigger("click");
  await flushPromises();
};
const now = () => useImages().list.value[0]!;

beforeEach(() => {
  resetImages();
  disk.files = new Map([["crm:public/images/hero.jpg", 500_000], ["crm:public/images/logo.png", 20_000], ["blog:wp-content/uploads/a.jpg", 900_000], ["blog:wp-content/uploads/a-300x200.jpg", 30_000]]);
  disk.text = new Map([["resources/views/home.blade.php", '<img src="/images/hero.jpg">']]);
  [disk.log, disk.asks, tools.tab, tools.hand] = [[], [], "colour", "move"];
});
afterEach(() => opened.splice(0).forEach((w) => w.unmount()));

describe("one picture", () => {
  it("opens from the files of a site, once", async () => {
    const w = await edit();
    expect(w.text()).toContain("crm/public/images/hero.jpg");
    await router.push("/images?site=crm&path=public/images/hero.jpg");
    await flushPromises();
    expect(useImages().list.value).toHaveLength(1);
  });
  it("undoes and does again", async () => {
    const w = await edit();
    await press(w, "tab-effects");
    await press(w, "look-noir");
    expect(now().edit.look).toBe("noir");
    expect(w.text()).toContain("Not saved");
    await press(w, "undo");
    expect(now().edit.look).toBe("none");
    expect(w.text()).not.toContain("Not saved");
    await press(w, "redo");
    expect(now().edit.look).toBe("noir");
  });
  it("removes the background, says what it downloads, and brings it back", async () => {
    const w = await edit();
    await press(w, "tab-cut");
    expect(w.text()).toContain("The first time it downloads 4.4 MB");
    await press(w, "cut");
    expect(now().edit.mask?.data[0]).toBe(0);
    expect(w.text()).not.toContain("The first time");
    await press(w, "put-back");
    expect(now().edit.mask).toBeNull();
  });
  it("takes away the colour around", async () => {
    const w = await edit("public/images/logo.png");
    await press(w, "tab-cut");
    expect(w.get('[data-testid="around"]').text()).toBe("Take away the white around");
    await press(w, "around");
    expect(now().edit.mask?.data.every((v) => v === 0)).toBe(true);
  });
  it("crops in a shape", async () => {
    const w = await edit();
    await press(w, "tab-crop");
    await press(w, "shape-1:1");
    expect(now().edit.crop).toEqual({ x: 0.25, y: 0, width: 0.5, height: 1 });
  });
  it("asks before it loses what was done", async () => {
    const w = await edit();
    await press(w, "tab-effects");
    await press(w, "look-sepia");
    await press(w, "close");
    expect(document.body.textContent).toContain("Close it without saving?");
    expect(useImages().list.value).toHaveLength(1);
  });
});

describe("saving", () => {
  const ready = async (w: VueWrapper): Promise<void> => {
    await press(w, "tab-save");
    await vi.waitFor(() => expect(w.get('[data-testid="weight"]').text()).toBe("300 B"));
  };
  it("puts it in the place of the original, which goes to the trash", async () => {
    const w = await edit();
    await ready(w);
    expect(w.get('[data-testid="save"]').text()).toBe("Replace the original");
    await press(w, "save");
    expect(disk.log).toEqual(["trash crm:public/images/hero.jpg", "write crm:public/images/hero.jpg"]);
    expect(w.get('[data-testid="copy-tag"]').attributes("title")).toBe('<img src="/images/hero.jpg" width="800" height="400" alt="" loading="lazy">');
  });
  it("makes another kind of file, and changes who uses it", async () => {
    const w = await edit();
    await ready(w);
    await press(w, "format-webp");
    expect(w.get<HTMLInputElement>('[data-testid="target"]').element.value).toBe("public/images/hero.webp");
    expect(w.text()).toContain("1 file names it");
    await press(w, "swap");
    await press(w, "save");
    await vi.waitFor(() => expect(w.find('[data-testid="saved"]').exists()).toBe(true));
    expect(disk.log).toEqual(["write crm:public/images/hero.webp", "trash crm:public/images/hero.jpg", "replace images/hero.jpg with images/hero.webp"]);
    expect(disk.text.get("resources/views/home.blade.php")).toContain("/images/hero.webp");
    expect(now().place?.path).toBe("public/images/hero.webp");
  });
  it("leaves the original alone when it is not asked to take its place", async () => {
    const w = await edit();
    await ready(w);
    await press(w, "format-avif");
    await press(w, "save");
    expect(disk.log).toEqual(["write crm:public/images/hero.avif"]);
    expect(disk.files.has("crm:public/images/hero.jpg")).toBe(true);
  });
  it("does not write over another file", async () => {
    disk.files.set("crm:public/images/hero.webp", 1);
    const w = await edit();
    await ready(w);
    await press(w, "format-webp");
    await press(w, "save");
    expect(w.text()).toContain("There is already a public/images/hero.webp.");
    expect(disk.log).toEqual([]);
  });
  it("offers a kind that keeps what is see-through", async () => {
    const w = await edit();
    await press(w, "tab-cut");
    await press(w, "cut");
    await ready(w);
    expect(w.get('[data-testid="format-webp"]').attributes("aria-checked")).toBe("true");
    await press(w, "format-jpeg");
    expect(w.text()).toContain("A JPEG has nothing transparent");
  });
  it("asks where, for one that was pasted", async () => {
    const w = await at("/images");
    const picture = await useImages().add(new Uint8Array(900), "pasted.png", null);
    await router.push(`/images/edit/${picture.id}`);
    await vi.dynamicImportSettled();
    await flushPromises();
    await ready(w);
    await press(w, "save");
    expect(disk.log).toEqual(["write :/Users/jamie/Desktop/cut.png"]);
    expect(now().name).toBe("cut.png");
    expect(w.find('[data-testid="saved"]').exists()).toBe(true);
  });
});

describe("many", () => {
  it("shows the pictures of a site, the heaviest first, without the copies of WordPress", async () => {
    const w = await at("/images/site/blog");
    expect(w.findAll('[data-testid^="picture-"]').map((p) => p.attributes("title"))).toEqual(["wp-content/uploads/a.jpg"]);
    expect(w.text()).toContain("With the 1 sizes WordPress made");
  });
  it("makes the heavy ones lighter, in their place", async () => {
    const w = await at("/images/site/crm");
    await press(w, "all-heavy");
    await vi.dynamicImportSettled();
    await flushPromises();
    expect(w.findAll('[data-testid^="row-"]')).toHaveLength(1);
    await w.get('[data-testid="where"]').findAll("button").find((b) => b.text() === "In their place")!.trigger("click");
    await press(w, "run");
    await vi.waitFor(() => expect(w.find('[data-testid="total"]').exists()).toBe(true));
    expect(disk.log).toEqual(["write crm:public/images/hero.webp", "trash crm:public/images/hero.jpg", "replace images/hero.jpg with images/hero.webp"]);
    expect(w.get('[data-testid="total"]').text()).toContain("300 B");
  });
  it("leaves alone what would not get smaller", async () => {
    disk.files.set("crm:public/images/tiny.webp", 200);
    const { batch } = await import("./store");
    batch.value = [{ place: { site: "crm", path: "public/images/tiny.webp" }, weight: 200, size: null }];
    const w = await at("/images/many");
    await press(w, "run");
    await vi.waitFor(() => expect(w.text()).toContain("Already as small as it can be"));
    expect(disk.log).toEqual([]);
  });
});
