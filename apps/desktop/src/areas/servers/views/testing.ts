import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { computed, defineComponent, h, type Component } from "vue";
import type { Mock } from "vitest";

import { resetResourceCache } from "@/composables/useResource";

import { segment, type Server } from "../api";
import { resetJobs } from "../jobs/useJobs";
import { provideServer } from "../useServer";
import { resetServers } from "../useServers";
import type { App } from "./apps/app";
import { provideApp } from "./apps/useApp";

/** For specs: a page of a server, over a made up API. */

export const SERVER: Server = {
  id: "aaaaaaaaaa", name: "web-01", url: "https://web-01.example.com", production: true, paused: false, from_cli: false,
  ip: "203.0.113.10", hostname: null, cipi: "6.1.0", access_client_id: null, last_seen: null, last_error: null,
};

export interface Call {
  method: string;
  path: string;
  query: Record<string, unknown>;
  body: Record<string, unknown>;
}
/** Answers with the `data`, a whole reply when it has a `job_id`, or throws. */
export type Handlers = Record<string, unknown | ((call: Call) => unknown)>;

export const refuse = (status: number, code: string, message: string, errors: Record<string, string[]> = {}): object => ({ status, code, message, errors });

/** Makes `invoke` answer for the API; the list it returns gets every change. */
export function serve(invoke: Mock, handlers: Handlers): Call[] {
  const changes: Call[] = [];
  resetServers();
  resetJobs();
  resetResourceCache();
  localStorage.clear();
  invoke.mockReset();
  invoke.mockImplementation(async (cmd: string, args: Partial<Call> = {}) => {
    if (cmd === "servers_list") return [SERVER];
    if (cmd !== "servers_request") {
      const handler = handlers[cmd];
      return typeof handler === "function" ? handler(args) : handler;
    }
    const call: Call = { method: args.method ?? "GET", path: args.path ?? "", query: args.query ?? {}, body: args.body ?? {} };
    if (call.method !== "GET") changes.push(call);
    const handler = handlers[`${call.method} ${call.path}`];
    if (handler === undefined) throw refuse(404, "needs_newer_cipi", `No ${call.method} ${call.path}`);
    const data = typeof handler === "function" ? handler(call) : handler;
    return data && typeof data === "object" && "job_id" in data ? data : { data };
  });
  return changes;
}

/** Mounts a view inside the server's page, and the app's when there is one. */
export async function show(view: Component, options: { props?: Record<string, unknown>; app?: App; stubs?: Record<string, unknown> } = {}): Promise<VueWrapper> {
  const { app } = options;
  const Inner = defineComponent(() => {
    if (app) {
      const key = `apps/${app.app}`;
      provideApp({ name: app.app, app: computed(() => app), key, path: (...rest) => ["/apps", app.app, ...rest.map(segment)].join("/"), data: (name) => `${key}/${name}` });
    }
    return () => h(view, options.props);
  });
  const Outer = defineComponent(() => {
    provideServer(SERVER.id);
    return () => h(Inner);
  });
  const wrapper = mount(Outer, { attachTo: document.body, global: { stubs: { RouterLink: { template: "<a><slot /></a>" }, ...options.stubs } } });
  await flushPromises();
  return wrapper;
}

export function field(label: string): HTMLInputElement {
  const found = [...document.querySelectorAll("label")].find((l) => l.textContent?.trim().startsWith(label));
  const inside = found?.querySelector<HTMLInputElement>("input");
  return inside ?? (document.getElementById(found?.getAttribute("for") ?? "") as HTMLInputElement) ?? document.querySelector(`[aria-label="${label}"]`);
}

export async function type(target: string | HTMLInputElement, value: string): Promise<void> {
  const input = typeof target === "string" ? field(target) : target;
  input.value = value;
  input.dispatchEvent(new Event(input.tagName === "SELECT" ? "change" : "input"));
  await flushPromises();
}

export const button = (text: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll("button")].filter((b) => b.textContent?.trim().includes(text) || b.getAttribute("aria-label") === text).pop();

export async function click(target: string | HTMLElement | null | undefined): Promise<void> {
  const found = typeof target === "string" ? button(target) : target;
  if (!found) throw new Error(`Nothing to click: ${String(target)}`);
  found.click();
  await flushPromises();
}

export async function submit(): Promise<void> {
  [...document.querySelectorAll("form")].pop()?.dispatchEvent(new Event("submit", { cancelable: true }));
  await flushPromises();
}

export const page = (): string => document.body.textContent ?? "";
