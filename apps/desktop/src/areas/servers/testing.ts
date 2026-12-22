/** For specs only: a page mounted under a server, over canned answers. */
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, type Component } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";

import { resetResourceCache } from "@/composables/useResource";
import { useToast } from "@/composables/useToast";

import type { Server } from "./api";
import { resetJobs } from "./jobs/useJobs";
import ConfirmHost from "./ui/ConfirmHost.vue";
import { provideServer } from "./useServer";
import { resetServers, useServers } from "./useServers";

export const HERE = "aaaaaaaaaa";
export const THERE = "bbbbbbbbbb";
export const server = (more: Partial<Server> = {}): Server => ({
  id: HERE, name: "web-01", url: "https://web-01.example.com", production: false, paused: false, from_cli: false,
  ip: "203.0.113.10", hostname: null, cipi: "6.1.0", access_client_id: null, last_seen: null, last_error: null, ...more,
});

export interface Asked {
  server: string;
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}
type Reply = unknown | ((asked: Asked) => unknown);

/** Answers `invoke`: the list of servers, and `"METHOD /path"` of any of them.
 *  A reply with a `code` is thrown, as the app does with a refusal. */
export function answering(servers: Server[], replies: Record<string, Reply>): { invoke: (cmd: string, args?: unknown) => Promise<unknown>; asked: Asked[]; changes: () => string[] } {
  const asked: Asked[] = [];
  return {
    asked,
    changes: () => asked.filter((a) => a.method !== "GET").map((a) => `${a.server === HERE ? "here" : "there"} ${a.method} ${a.path}`),
    invoke: async (cmd, args) => {
      if (cmd === "servers_list") return servers;
      if (cmd !== "servers_request") return null;
      const request = args as Asked;
      asked.push(request);
      const reply = replies[`${request.method} ${request.path}`];
      const answer = typeof reply === "function" ? (reply as (a: Asked) => unknown)(request) : reply;
      if (answer === undefined) throw { code: "not_found", message: `No answer for ${request.method} ${request.path}`, errors: {} };
      if (answer && typeof answer === "object" && "code" in answer) throw answer;
      return answer && typeof answer === "object" && "job_id" in answer ? answer : { data: answer };
    },
  };
}

export async function openPage(page: Component, props: Record<string, unknown> = {}, path = "/"): Promise<VueWrapper> {
  resetServers();
  resetResourceCache();
  resetJobs();
  for (const toast of useToast().toasts.value) useToast().dismiss(toast.id);
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:all(.*)*", component: { render: () => null } }] });
  await router.push(path);
  const Frame = defineComponent({
    setup() {
      provideServer(HERE);
      return () => [h(page, props), h(ConfirmHost)];
    },
  });
  useServers();
  await flushPromises();
  const wrapper = mount(Frame, { attachTo: document.body, global: { plugins: [router] } });
  await flushPromises();
  return wrapper;
}

const text = (el: Element): string => (el.textContent ?? "").replace(/\s+/g, " ").trim();
/** The last one: a dialog comes after the page that it covers. */
export const button = (label: string): HTMLButtonElement | undefined => [...document.querySelectorAll("button")].filter((b) => text(b) === label).pop();
export async function press(label: string): Promise<void> {
  const found = button(label);
  if (!found) throw new Error(`No button "${label}"`);
  found.click();
  await flushPromises();
}
function control(label: string): HTMLInputElement {
  const found = [...document.querySelectorAll("label")].filter((l) => text(l).startsWith(label)).pop();
  const at = document.getElementById(found?.getAttribute("for") ?? "") ?? found?.querySelector("input");
  if (!at) throw new Error(`No field "${label}"`);
  return at as HTMLInputElement;
}
export async function fill(label: string, value: string): Promise<void> {
  const at = control(label);
  at.value = value;
  at.dispatchEvent(new Event(at.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  await flushPromises();
}
export async function tick(label: string): Promise<void> {
  control(label).click();
  await flushPromises();
}
export async function submit(): Promise<void> {
  [...document.querySelectorAll("form")].pop()?.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  await flushPromises();
}
export const page = (): string => text(document.body);
export const toasts = (): string[] => useToast().toasts.value.map((t) => t.title);
