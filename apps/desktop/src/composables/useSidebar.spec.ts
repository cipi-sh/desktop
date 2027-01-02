import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";

import { type Sidebar, useSidebar } from "./useSidebar";

const blank = { template: "<i />" };

async function at(path: string): Promise<Sidebar> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/overview", component: blank },
      { path: "/sites/:name", component: blank },
      { path: "/git", meta: { area: "git" }, component: blank },
    ],
  });
  await router.push(path);
  let sidebar: Sidebar | undefined;
  mount(
    defineComponent({
      setup() {
        sidebar = useSidebar();
        return () => h("i");
      },
    }),
    { global: { plugins: [router] } },
  );
  return sidebar as Sidebar;
}

describe("the sidebar", () => {
  beforeEach(() => localStorage.clear());

  it.each(["/overview", "/sites/shop"])("never leaves Local (%s)", async (path) => {
    localStorage.setItem("cipi.sidebar", JSON.stringify({ local: false, "local:full": false }));
    const sidebar = await at(path);
    expect(sidebar.folds.value).toBe(false);
    expect(sidebar.shown.value).toBe(true);
    sidebar.toggle();
    expect(sidebar.shown.value).toBe(true);
  });

  it("folds in the other areas, and stays as it was left", async () => {
    const sidebar = await at("/git");
    expect(sidebar.shown.value).toBe(true);
    sidebar.toggle();
    expect(sidebar.shown.value).toBe(false);
    expect((await at("/git")).shown.value).toBe(false);
  });
});
