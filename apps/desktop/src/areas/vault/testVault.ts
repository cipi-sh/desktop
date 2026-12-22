/**
 * The vault's pages in a test, on the vault of `scripts/screenshots/mocks`:
 * the same commands the interface runs on in a browser, with every call kept.
 */
import { flushPromises, mount, type DOMWrapper, type VueWrapper } from "@vue/test-utils";
import { createMemoryHistory, createRouter, RouterView, type Router } from "vue-router";

import source from "../../../../../scripts/screenshots/mocks/vault.js?raw";

import { forgetLists } from "./listState";
import { routes } from "./routes";
import { useUnsaved } from "./unsaved";
import { peekVault } from "./useVault";

type Handler = (args: Record<string, unknown>) => unknown;
interface Globals {
  __SHOT?: Record<string, string>;
  __MOCK_AREAS?: Record<string, Handler>;
  __VAULT?: { ids: Record<string, string> };
  __TAURI_INTERNALS__?: unknown;
}
const globals = globalThis as Globals;

export interface Call {
  cmd: string;
  args: Record<string, unknown>;
}
/** Every command since `startVault`. */
export const calls: Call[] = [];
export const called = (cmd: string): Call[] => calls.filter((call) => call.cmd === cmd);

/** The id of a made-up item, by its key in the mock: `harbourAdmin`. */
export const id = (key: string): string => {
  const found = globals.__VAULT?.ids[key];
  if (!found) throw new Error(`the mock has no item ${key}`);
  return found;
};

let page: VueWrapper | null = null;

/** A fresh vault. `options` are those of `__SHOT`: see the mock. */
export async function startVault(options: Record<string, string> = {}): Promise<void> {
  globals.__SHOT = options;
  globals.__MOCK_AREAS = {};
  new Function(source)();
  const handlers = globals.__MOCK_AREAS;
  globals.__TAURI_INTERNALS__ = {
    transformCallback: () => 1,
    invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
      if (cmd === "plugin:dialog|open") return options.file ?? null;
      if (cmd.startsWith("plugin:")) return null;
      calls.push({ cmd, args: JSON.parse(JSON.stringify(args)) as Record<string, unknown> });
      const handler = handlers[cmd];
      if (!handler) throw { code: "internal", message: `the mock does not answer ${cmd}` };
      return JSON.parse(JSON.stringify((await handler(args)) ?? null)) as unknown;
    },
  };
  calls.length = 0;
  localStorage.clear();
  forgetLists();
  useUnsaved().dirty.value = false;
  await peekVault().refresh();
}

/** Loads the pages ahead of the tests, so that none of them waits for it. */
export async function loadPages(): Promise<void> {
  await Promise.all(routes.map(({ component }) => (typeof component === "function" ? (component as () => Promise<unknown>)() : null)));
}

export async function openPage(path: string): Promise<{ page: VueWrapper; router: Router }> {
  const router = createRouter({ history: createMemoryHistory(), routes });
  await router.push(path);
  page = mount(RouterView, { global: { plugins: [router] }, attachTo: document.body });
  await flushPromises();
  return { page, router };
}

export function closePage(): void {
  page?.unmount();
  page = null;
  document.body.innerHTML = "";
}

/** The dialog that is open: those are drawn outside the page. */
export function dialog(): HTMLElement {
  const found = document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]');
  if (!found) throw new Error("no dialog is open");
  return found;
}
export const dialogOpen = (): boolean => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;

/** Presses the button of `root` that says `text`. */
export async function press(root: HTMLElement, text: string): Promise<void> {
  const button = [...root.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
  if (!button) throw new Error(`no button says ${text}`);
  button.click();
  await flushPromises();
}

/** The field with this label. */
export function field(root: VueWrapper, label: string): Omit<DOMWrapper<HTMLInputElement>, "exists"> {
  const found = root.findAll("label").find((l) => l.text() === label);
  if (!found) throw new Error(`no field is called ${label}`);
  return root.get<HTMLInputElement>(`[id="${found.attributes("for")}"]`);
}
