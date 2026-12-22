/**
 * The databases in a test, on the bookshop of `scripts/screenshots/mocks`: the
 * same answers the interface runs on in a browser, with every call kept.
 */
import vaultSource from "../../../../../../scripts/screenshots/mocks/vault.js?raw";
import source from "../../../../../../scripts/screenshots/mocks/db.js?raw";

import { peekVault } from "../useVault";
import { resetRedis } from "./redis/store";
import { resetWorkspaces } from "./workspace";

type Handler = (args: Record<string, unknown>) => unknown;
interface Globals {
  __SHOT?: Record<string, unknown>;
  __MOCK_AREAS?: Record<string, Handler>;
  __VAULT?: { ids: Record<string, string> };
  __TAURI_INTERNALS__?: unknown;
}
const globals = globalThis as Globals;

/** Every command since `startDb`. */
export const calls: { cmd: string; args: Record<string, unknown> }[] = [];
export const called = (cmd: string): Record<string, unknown>[] => calls.filter((c) => c.cmd === cmd).map((c) => c.args);

/** The id of a made-up connection, by its key in the vault's mock. */
export const id = (key: string): string => {
  const found = globals.__VAULT?.ids[key];
  if (!found) throw new Error(`the mock has no item ${key}`);
  return found;
};

/** Starts over. `options` are those of `__SHOT`, `instead` answers in place of
 *  the mock. */
export async function startDb(options: Record<string, unknown> = {}, instead: Record<string, Handler> = {}): Promise<void> {
  globals.__SHOT = options;
  globals.__MOCK_AREAS = {};
  new Function(vaultSource)();
  new Function(source)();
  const handlers: Record<string, Handler> = {
    list_services: () => ({ type: "services", services: [] }),
    ...globals.__MOCK_AREAS,
    ...instead,
  };
  globals.__TAURI_INTERNALS__ = {
    transformCallback: () => 1,
    invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
      if (cmd.startsWith("plugin:")) return null;
      calls.push({ cmd, args: JSON.parse(JSON.stringify(args)) as Record<string, unknown> });
      const handler = handlers[cmd];
      if (!handler) throw { code: "internal", message: `the mock does not answer ${cmd}` };
      return JSON.parse(JSON.stringify((await handler(args)) ?? null)) as unknown;
    },
  };
  localStorage.clear();
  sessionStorage.clear();
  resetWorkspaces();
  resetRedis();
  await peekVault().refresh();
  calls.length = 0;
}
