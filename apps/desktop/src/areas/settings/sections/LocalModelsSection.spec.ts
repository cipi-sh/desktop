import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forgetLocalAi, gigabytes, hearNews, speedInWords, type LocalAi, type Model } from "@/areas/site/assistant/localAi";
import { useToast } from "@/composables/useToast";

import LocalModelsSection from "./LocalModelsSection.vue";

const ipc = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/ipc/client", () => ipc);
const push = vi.hoisted(() => vi.fn());
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));

const model = (id: string, more: Partial<Model> = {}): Model => ({
  id, name: id.toUpperCase(), maker: "Somebody", size: 14e9, good: "Small changes.", fit: "good", needs: 17e9, context: 65_536, pace: "quick", here: false, speed: null, ...more,
});
let view: LocalAi;
let page: VueWrapper;
const answers: Record<string, (args: Record<string, string>) => unknown> = {
  local_ai_view: () => JSON.parse(JSON.stringify(view)),
  assistants_overview: () => ({ assistants: [{ agent: "claude", installed: true, version: "2.1.0", install: "" }], accounts: [] }),
};

beforeEach(() => {
  forgetLocalAi();
  push.mockReset();
  view = {
    computer: { chip: "Apple M4 Pro", memory: 48 * 1024 ** 3, graphics: "shared", usable: 38.65e9, free: 412e9 },
    runner: { version: null, own: false, size: 2e8 },
    best: "large",
    models: [model("small"), model("large"), model("huge", { fit: "no", needs: 54e9, pace: null })],
    others: [], loaded: null, coming: [], spare: 8e9,
  };
  ipc.call.mockReset().mockImplementation(async (command: string, args: Record<string, string>) => answers[command]?.(args));
});
afterEach(() => page.unmount());
async function open(): Promise<VueWrapper> {
  page = mount(LocalModelsSection, { attachTo: document.body });
  await flushPromises();
  return page;
}

describe("the models of this computer", () => {
  it("proposes the one for this computer first, and no download that cannot run", async () => {
    await open();
    expect(page.get("[data-testid=this-computer]").text()).toContain("Apple M4 Pro, 48 GB of memory");
    const rows = page.findAll("li[data-testid^=model-]");
    expect(rows.map((r) => r.attributes("data-testid"))).toEqual(["model-large", "model-small"]);
    expect(rows[0]?.text()).toContain("Start with this one");
    expect(page.get("[data-testid=too-large]").text()).toContain("takes 54 GB of memory");
    expect(page.find("[data-testid=get-huge]").exists()).toBe(false);
    // Nothing is here yet, so there is nothing to explain.
    expect(page.find("[data-testid=how-to-use]").exists()).toBe(false);
  });

  it("says plainly that a small computer is not for this", async () => {
    Object.assign(view, { best: null, models: [model("small", { fit: "no" })] });
    view.computer.memory = 8 * 1024 ** 3;
    expect((await open()).get("[data-testid=this-computer]").text()).toContain("the assistants that run online are the better choice");
  });

  it("follows a download, and tells when it is ready", async () => {
    await open();
    await page.get("[data-testid=get-large]").trigger("click");
    expect(ipc.call).toHaveBeenCalledWith("local_ai_get", { id: "large" });
    hearNews({ event: "going", id: "large", part: "program", done: 1e8, total: 2e8 });
    await flushPromises();
    expect(page.get("[data-testid=model-large]").text()).toContain("Ollama, which runs it: 0.1 GB of 0.2 GB, 50%");
    // One at a time.
    expect(page.get("[data-testid=get-small]").attributes("disabled")).toBeDefined();
    view.models = view.models.map((m) => (m.id === "large" ? { ...m, here: true } : m));
    hearNews({ event: "ready", id: "large" });
    await flushPromises();
    expect(useToast().toasts.value.slice(-1)[0]).toMatchObject({ kind: "success", title: "LARGE is ready" });
    expect(page.get("[data-testid=model-large]").text()).toContain("On this computer");
    expect(page.get("[data-testid=how-to-use]").text()).toContain("This computer");
  });

  it("looks at another model before it is downloaded", async () => {
    answers.local_ai_look = () => ({ id: "embedder:1b", size: 1e9, tools: false, fit: "good", needs: 2e9, context: 65_536, pace: null });
    await open();
    await page.get("[data-testid=another-model]").setValue("embedder:1b");
    await page.get("form").trigger("submit");
    await flushPromises();
    expect(page.get("[data-testid=looked]").text()).toContain("cannot use tools");
    expect(page.get("[data-testid=looked]").find("button").exists()).toBe(false);
  });

  it("asks before it removes one", async () => {
    view.models = [model("small", { here: true })];
    await open();
    await page.get("[aria-label='Remove SMALL']").trigger("click");
    await flushPromises();
    expect(ipc.call).not.toHaveBeenCalledWith("local_ai_remove", expect.anything());
    const confirm = [...document.querySelectorAll<HTMLElement>("[role=alertdialog] button, [role=dialog] button")].find((b) => b.textContent?.trim() === "Remove");
    confirm?.click();
    await flushPromises();
    expect(ipc.call).toHaveBeenCalledWith("local_ai_remove", { id: "small" });
  });
});

describe("how it is said", () => {
  it("rounds sizes, and counts words", () => {
    expect([gigabytes(13.8e9), gigabytes(6.6e9), gigabytes(39.17e9, true)]).toEqual(["14 GB", "6.6 GB", "39.2 GB"]);
    expect(speedInWords({ reads: 500, writes: 40 })).toBe("Here it writes 30 words a second, and starts after about 10 seconds in a new conversation.");
    expect(speedInWords({ reads: 25, writes: 4 })).toBe("Here it writes 3 words a second, and starts after about 3 minutes in a new conversation.");
    expect(speedInWords({ reads: 4000, writes: 90 })).toContain("starts at once");
  });
});
