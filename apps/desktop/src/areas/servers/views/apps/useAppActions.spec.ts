import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ push: vi.fn(), currentRoute: { value: { name: "server-app", params: { server: "aaaaaaaaaa", app: "shop" } } } }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("vue-router", async (original) => ({ ...(await original<object>()), useRouter: () => router }));

import ConfirmHost from "../../ui/ConfirmHost.vue";
import { button, click, serve, show, submit, type } from "../testing";
import type { App } from "./app";
import { useAppActions } from "./useAppActions";

const Page = defineComponent(() => {
  const { remove, suspend } = useAppActions();
  const app = { app: "shop", domain: "shop.example.com" } as App;
  return () => h("div", [h("button", { onClick: () => void remove(app) }, "Delete"), h("button", { onClick: () => void suspend(app) }, "Suspend"), h(ConfirmHost)]);
});
let wrapper: VueWrapper;
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

describe("deleting an app", () => {
  it("asks for its name, deletes it, and leaves its page", async () => {
    const changes = serve(invoke, { "DELETE /apps/shop": { deleted: true } });
    wrapper = await show(Page);
    await click("Delete");
    await flushPromises();
    expect(button("Delete app")?.disabled).toBe(true);
    await type(document.querySelector("[role=alertdialog] input, [role=dialog] input") as HTMLInputElement, "shop");
    if (document.querySelector("form")) await submit();
    else await click("Delete app");
    await flushPromises();
    expect(changes).toMatchObject([{ method: "DELETE", path: "/apps/shop" }]);
    expect(router.push).toHaveBeenCalled();
  });

  it("does nothing on a no", async () => {
    const changes = serve(invoke, {});
    wrapper = await show(Page);
    await click("Suspend");
    await click("Cancel");
    expect(changes).toEqual([]);
  });
});
