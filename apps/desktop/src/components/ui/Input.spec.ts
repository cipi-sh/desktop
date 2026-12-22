import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { nextTick, ref } from "vue";

import DialogFrame from "./DialogFrame.vue";
import Input from "./Input.vue";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("Input", () => {
  it("takes the cursor when it appears, if asked to", async () => {
    const shown = ref(false);
    mount(
      { components: { Input }, setup: () => ({ shown }), template: `<Input id="first" /><Input v-if="shown" id="second" autofocus />` },
      { attachTo: document.body },
    );
    expect(document.activeElement?.id).toBe("");
    shown.value = true;
    await nextTick();
    expect(document.activeElement?.id).toBe("second");
  });

  it("takes it in a dialog too, before the button that closes it", async () => {
    mount(
      { components: { DialogFrame, Input }, template: `<DialogFrame open title="A name"><Input id="name" autofocus /></DialogFrame>` },
      { attachTo: document.body, global: { mocks: { $t: (key: string) => key } } },
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.activeElement?.id).toBe("name");
  });
});
