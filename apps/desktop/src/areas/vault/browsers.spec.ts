import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { forgetBrowsers } from "./browsers";
import BrowserAsks from "./components/BrowserAsks.vue";
import { called, closePage, dialog, dialogOpen, loadPages, openPage, press, startVault } from "./testVault";

beforeAll(loadPages, 60_000);
beforeEach(forgetBrowsers);
afterEach(closePage);

describe("the page of the browsers", () => {
  it("says how to add the extension to each browser that is here", async () => {
    await startVault();
    const { page } = await openPage("/vault/browsers");
    expect(page.findAll('[role="tab"]').map((t) => t.text())).toEqual(["Google Chrome", "Brave", "Firefox"]);
    expect(page.get('[data-testid="browser-steps"]').text()).toContain("Developer mode");

    await page.findAll('[role="tab"]')[2].trigger("click");
    expect(page.get('[data-testid="browser-steps"]').text()).toContain("Load Temporary Add-on");
    expect(page.text()).toContain("forgets a temporary add-on when it closes");
    await press(page.element as HTMLElement, "Open Firefox");
    expect(called("browsers_open")[0].args).toEqual({ id: "firefox" });
  });

  it("is one switch when it is off", async () => {
    await startVault({ browsers: "off" });
    const { page } = await openPage("/vault/browsers");
    expect(page.find('[data-testid="browser-steps"]').exists()).toBe(false);
    await page.get('[role="switch"]').trigger("click");
    await flushPromises();
    expect(called("browsers_turn")[0].args).toEqual({ on: true });
    expect(page.find('[data-testid="browser-steps"]').exists()).toBe(true);
  });

  it("disconnects a browser", async () => {
    await startVault();
    const { page } = await openPage("/vault/browsers");
    expect(page.findAll('[data-testid="browser-pair"]')).toHaveLength(1);
    await press(page.element as HTMLElement, "Disconnect");
    expect(called("browsers_remove")).toHaveLength(1);
    expect(page.find('[data-testid="browser-pair"]').exists()).toBe(false);
  });
});

describe("a browser that asks to be let in", () => {
  let asks: VueWrapper;
  beforeEach(async () => {
    await startVault({ browsers: "asks" });
    asks = mount(BrowserAsks, { attachTo: document.body });
    await flushPromises();
  });
  afterEach(() => asks.unmount());

  it("shows its number, and is let in once the user says so", async () => {
    expect(dialog().textContent).toContain("Let Brave use your passwords?");
    expect(document.querySelector('[data-testid="browser-number"]')?.textContent).toBe("4172");
    await press(dialog(), "Allow");
    expect(called("browsers_decide").map((c) => c.args)).toEqual([{ number: "4172", allow: true }]);
    expect(dialogOpen()).toBe(false);
  });

  it("stays out when the user closes the question", async () => {
    await press(dialog(), "Cancel");
    expect(called("browsers_decide").map((c) => c.args)).toEqual([{ number: "4172", allow: false }]);
  });
});
