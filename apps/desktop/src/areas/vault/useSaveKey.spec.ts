import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

import { useSaveKey } from "./useSaveKey";

function press(init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { cancelable: true, ...init });
  window.dispatchEvent(event);
  return event;
}

describe("useSaveKey", () => {
  it("saves with the shortcut only, and only while the form is there", () => {
    const save = vi.fn();
    const form = mount(defineComponent({ setup: () => (useSaveKey(save), () => h("form")) }));
    expect(press({ key: "s", ctrlKey: true }).defaultPrevented).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    press({ key: "s" });
    press({ key: "s", ctrlKey: true, shiftKey: true });
    expect(save).toHaveBeenCalledTimes(1);
    form.unmount();
    press({ key: "s", ctrlKey: true });
    expect(save).toHaveBeenCalledTimes(1);
  });
});
