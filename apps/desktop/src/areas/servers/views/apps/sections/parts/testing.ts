import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, type Component } from "vue";
import { createMemoryHistory, createRouter, type Router } from "vue-router";

import { resetResourceCache } from "@/composables/useResource";

import { resetJobs } from "../../../../jobs/useJobs";
import ConfirmHost from "../../../../ui/ConfirmHost.vue";
import { resetDrafts } from "../../../../useDraft";
import { provideServer } from "../../../../useServer";
import type { App } from "../../app";
import AppSection from "../../AppSection.vue";

type Request = { method: string; path: string; body: unknown; query: Record<string, unknown> | null };
type Answers = Record<string, unknown | ((request: Request) => unknown)>;

/** Test-only: a section on a page, with a server behind it that answers from `answers` ("GET /apps/shop/shield"). */
export interface Bench {
  wrapper: VueWrapper;
  router: Router;
  /** What was asked of the server, in order; only the changes with `changes()`. */
  asked: Request[];
  changes: () => Omit<Request, "query">[];
  text: () => string;
  button: (name: string, among?: ParentNode) => HTMLButtonElement;
  click: (name: string, among?: ParentNode) => Promise<void>;
  field: (label: string, nth?: number) => HTMLInputElement;
  type: (label: string, value: string, nth?: number) => Promise<void>;
  press: (label: string, key: string, nth?: number) => Promise<void>;
}

export async function openSection(section: Component, invoke: { mockImplementation: (run: (command: string, args: never) => Promise<unknown>) => unknown }, answers: Answers, options: { app?: Partial<App>; at?: string } = {}): Promise<Bench> {
  resetResourceCache();
  resetJobs();
  resetDrafts();
  localStorage.clear();
  const asked: Request[] = [];
  invoke.mockImplementation(async (command, args) => {
    if (command !== "servers_request") return undefined;
    const request = args as unknown as Request;
    asked.push({ method: request.method, path: request.path, body: request.body, query: request.query });
    const answer = answers[`${request.method} ${request.path}`];
    const reply = typeof answer === "function" ? answer(request) : answer;
    if (reply === undefined && request.method === "GET") throw { code: "not_found", message: `No answer for ${request.path}`, status: 404, errors: {} };
    if (reply && typeof reply === "object" && "refused" in reply) throw (reply as { refused: unknown }).refused;
    return reply ?? {};
  });

  const app = { app: "shop", domain: "shop.example.com", ...options.app } as App;
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/servers/:server/apps/:app/:section?", name: "server-app", component: { template: "<div />" } }, { path: "/:rest(.*)", component: { template: "<div />" } }] });
  await router.push(options.at ?? "/servers/aaaaaaaaaa/apps/shop/section");
  const Host = defineComponent({
    setup() {
      provideServer("aaaaaaaaaa");
      return () => [h(AppSection, { app, name: app.app, dataKey: `apps/${app.app}` }, () => h(section)), h(ConfirmHost)];
    },
  });
  const wrapper = mount(Host, { attachTo: document.body, global: { plugins: [router] } });
  await flushPromises();

  const name = (e: Element): string => (e.getAttribute("aria-label") ?? e.textContent ?? "").replace(/\s+/g, " ").trim();
  const button = (wanted: string, among: ParentNode = document): HTMLButtonElement => {
    const all = [...among.querySelectorAll<HTMLButtonElement>("button, [role=tab], [role=menuitem], [role=radio]")];
    const found = all.find((b) => name(b) === wanted) ?? all.find((b) => name(b).startsWith(wanted));
    if (!found) throw new Error(`No button "${wanted}" among: ${all.map(name).join(" | ")}`);
    return found;
  };
  const field = (label: string, nth = 0): HTMLInputElement => {
    const all = [...document.querySelectorAll<HTMLInputElement>("input, textarea, select")];
    const found = all.filter((i) => i.getAttribute("aria-label") === label || [...(i.labels ?? [])].some((l) => l.textContent?.trim().startsWith(label)));
    if (!found[nth]) throw new Error(`No field "${label}"`);
    return found[nth];
  };
  return {
    wrapper,
    router,
    asked,
    changes: () => asked.filter((r) => r.method !== "GET").map(({ method, path, body }) => ({ method, path, body })),
    text: () => (document.body.textContent ?? "").replace(/\s+/g, " "),
    button,
    field,
    async click(wanted, among) {
      button(wanted, among).click();
      await flushPromises();
    },
    async type(label, value, nth) {
      const input = field(label, nth);
      if (input.type === "checkbox" || input.type === "radio") input.click();
      else {
        input.value = value;
        input.dispatchEvent(new Event(input.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
      }
      await flushPromises();
    },
    async press(label, key, nth) {
      field(label, nth).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      await flushPromises();
    },
  };
}
