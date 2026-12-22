import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";

import { useShortcuts, type UseShortcuts } from "./useShortcuts";

const { mac } = vi.hoisted(() => ({ mac: { value: false } }));

vi.mock("./platform", () => ({ isMac: () => mac.value }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ close: vi.fn() }) }));
vi.mock("@/composables/useDaemon", () => ({ useDaemon: () => ({ unreachable: { value: false } }) }));

async function app(): Promise<UseShortcuts> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:any(.*)*", component: { render: () => null } }],
  });
  await router.push("/");
  let shortcuts: UseShortcuts | undefined;
  const App = defineComponent(() => {
    shortcuts = useShortcuts("main");
    return () => h("div", [h("div", { "data-terminal": "" }, h("textarea")), h("input")]);
  });
  mounted = mount(App, { attachTo: document.body, global: { plugins: [router] } });
  return shortcuts!;
}
let mounted: ReturnType<typeof mount>;

function press(selector: string, keys: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...keys });
  mounted.get(selector).element.dispatchEvent(event);
  return event;
}

afterEach(() => mounted.unmount());

describe("shortcuts and a focused terminal", () => {
  it("leaves Ctrl chords to the shell where Ctrl is the accelerator", async () => {
    mac.value = false;
    const { paletteOpen } = await app();
    expect(press("textarea", { key: "k", ctrlKey: true }).defaultPrevented).toBe(false);
    expect(paletteOpen.value).toBe(false);
    press("input", { key: "k", ctrlKey: true });
    expect(paletteOpen.value).toBe(true);
  });

  it("still takes Command chords on a Mac", async () => {
    mac.value = true;
    const { paletteOpen } = await app();
    press("textarea", { key: "k", metaKey: true });
    expect(paletteOpen.value).toBe(true);
  });
});
