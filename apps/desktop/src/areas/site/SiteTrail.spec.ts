import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { computed } from "vue";

const push = vi.hoisted(() => vi.fn());
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/composables/useLocalNav", () => ({ useLocalNav: () => computed(() => [{ id: "sites", items: [{ to: "/overview", label: "Overview" }] }, { id: "stack", label: "Stack", items: [{ to: "/php", label: "PHP", badge: 2 }] }]) }));
vi.mock("@/composables/useDaemon", async () => {
  const { ref } = await import("vue");
  return { useDaemon: () => ({ report: ref(null), connected: ref(true) }) };
});

import type { SiteEntry } from "@/ipc/types";

import SiteTrail from "./SiteTrail.vue";

const sites = ["zoo", "crm", "Blog"].map((name) => ({ name, document_root: `/Sites/${name}` }) as SiteEntry);
const show = () => mount(SiteTrail, { props: { name: "crm", title: "crm.test", sites }, attachTo: document.body });
const open = async (w: ReturnType<typeof show>, id: string): Promise<HTMLElement[]> => {
  w.get(`[data-testid="${id}"]`).element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await flushPromises();
  return [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
};
beforeEach(() => push.mockReset());
afterEach(() => void (document.body.innerHTML = ""));

it("leads to every page of Local, and to the sites", async () => {
  const w = show();
  const pages = await open(w, "trail-local");
  expect(pages.map((p) => p.textContent?.trim())).toEqual(["Overview", "PHP2"]);
  pages[1]!.click();
  expect(push).toHaveBeenCalledWith("/php");
  await w.get('[data-testid="trail-sites"]').trigger("click");
  expect(push).toHaveBeenCalledWith("/sites");
  w.unmount();
});

it("goes to another site, all of them in order", async () => {
  const w = show();
  const list = await open(w, "switch-site");
  expect(list.map((p) => p.textContent?.trim().split(".")[0])).toEqual(["Blog", "crm", "zoo"]);
  list[2]!.click();
  expect(w.emitted("site")).toEqual([["zoo"]]);
  w.unmount();
});
