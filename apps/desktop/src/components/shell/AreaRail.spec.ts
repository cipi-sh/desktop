import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter, type Router } from "vue-router";

const mocks = vi.hoisted(() => ({ cachedUpdateStatus: vi.fn() }));

vi.mock("@/areas", async () => {
  const { computed } = await import("vue");
  const icon = { template: "<i />" };
  const area = (id: string, label: string, home: string) => ({ id, label, home, icon, hint: label, routes: [] });
  return {
    AREAS: [
      area("local", "Local", "/overview"),
      { ...area("servers", "Servers", "/servers"), useSignal: () => computed(() => ({ tone: "count", count: 2, title: "2 jobs" })) },
    ],
  };
});

vi.mock("@/composables/useDaemon", async () => {
  const { ref } = await import("vue");
  const unreachable = ref(false);
  return { useDaemon: () => ({ unreachable }), daemonState: { unreachable } };
});

vi.mock("@/ipc/client", () => ({ cachedUpdateStatus: mocks.cachedUpdateStatus }));

import * as daemonModule from "@/composables/useDaemon";

import AreaRail from "./AreaRail.vue";

const daemon = (daemonModule as unknown as { daemonState: { unreachable: { value: boolean } } }).daemonState;

let wrapper: ReturnType<typeof mount> | null = null;
let router: Router;

async function mountRail(start = "/overview") {
  const component = { template: "<div />" };
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/overview", component },
      { path: "/sites", component },
      { path: "/servers", component, meta: { area: "servers" } },
      { path: "/servers/:id", component, meta: { area: "servers" } },
      { path: "/general", component, meta: { area: "settings" } },
    ],
  });
  await router.push(start);
  wrapper = mount(AreaRail, { global: { plugins: [router], stubs: { TitleBar: { template: "<div><slot /></div>" } } } });
  await flushPromises();
  return wrapper;
}

async function click(w: ReturnType<typeof mount>, area: string) {
  await w.get(`[data-testid="area-${area}"]`).trigger("click");
  await flushPromises();
}

beforeEach(() => {
  daemon.unreachable.value = false;
  mocks.cachedUpdateStatus.mockReset().mockResolvedValue({ available: false });
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe("AreaRail", () => {
  it("marks the area of the current page", async () => {
    const w = await mountRail("/servers/web-1");
    expect(w.get('[data-testid="area-servers"]').attributes("aria-current")).toBe("page");
    expect(w.get('[data-testid="area-local"]').attributes("aria-current")).toBeUndefined();
  });

  it("goes back to the page you left in an area, and to its home when already there", async () => {
    const w = await mountRail();
    await router.push("/sites");
    await click(w, "servers");
    expect(router.currentRoute.value.path).toBe("/servers");
    await click(w, "local");
    expect(router.currentRoute.value.path).toBe("/sites");
    await click(w, "local");
    expect(router.currentRoute.value.path).toBe("/overview");
  });

  it("shows an area's own signal, and an alert on Local while the daemon is down", async () => {
    daemon.unreachable.value = true;
    const w = await mountRail();
    expect(w.get('[data-testid="area-servers"]').text()).toContain("2");
    expect(w.get('[data-testid="area-local"]').text()).toContain("The local environment is not running");
  });

  it("marks Settings when an update is available", async () => {
    mocks.cachedUpdateStatus.mockResolvedValue({ available: true });
    const w = await mountRail();
    expect(w.find('[data-testid="settings-update"]').exists()).toBe(true);
  });
});
