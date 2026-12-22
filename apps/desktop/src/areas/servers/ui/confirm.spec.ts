import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";

import { asked, confirm } from "./confirm";
import ConfirmHost from "./ConfirmHost.vue";

let wrapper: VueWrapper;
const press = async (text: string): Promise<void> => {
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text)?.click();
  await flushPromises();
};
afterEach(() => wrapper.unmount());

describe("a question before something destructive", () => {
  const QUESTION = { title: "Remove the key?", body: "It is gone.", action: "Remove key" };

  it("is answered yes by its button, and no by Cancel", async () => {
    wrapper = mount(ConfirmHost, { attachTo: document.body });
    const yes = confirm(QUESTION);
    await flushPromises();
    await press("Remove key");
    expect(await yes).toBe(true);

    const no = confirm(QUESTION);
    await flushPromises();
    await press("Cancel");
    expect(await no).toBe(false);
    expect(asked.value).toBeNull();
  });

  it("keeps the next question open when the last one closes", async () => {
    wrapper = mount(ConfirmHost, { attachTo: document.body });
    let second: Promise<boolean> | null = null;
    void confirm(QUESTION).then(() => (second = confirm({ ...QUESTION, title: "And the other?" })));
    await flushPromises();
    await press("Remove key");
    expect(asked.value?.title).toBe("And the other?");
    await press("Remove key");
    expect(await second).toBe(true);
  });
});
