import type { Page } from "@playwright/test";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const MOCK = fileURLToPath(new URL("./mock.js", import.meta.url));
const AREA_MOCKS = fileURLToPath(new URL("./mocks/", import.meta.url));

/**
 * Prepares `page` before its first navigation: reports macOS as the browser
 * platform (the GUI picks Command or Control shortcuts from `navigator.platform`,
 * and the mock already claims macOS), sets `window.__SHOT` and injects the mocked IPC.
 */
export async function preparePage(page: Page, shot: Record<string, unknown>): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "platform", { get: () => "MacIntel", configurable: true });
  });
  await page.addInitScript(`window.__SHOT = ${JSON.stringify(shot)};`);
  for (const file of readdirSync(AREA_MOCKS).filter((name) => name.endsWith(".js")).sort()) {
    await page.addInitScript({ path: AREA_MOCKS + file });
  }
  await page.addInitScript({ path: MOCK });
}
