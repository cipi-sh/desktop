import { mount } from "@vue/test-utils";
import { expect, it } from "vitest";
import { defineComponent, h, ref } from "vue";

import TagInput from "./TagInput.vue";

function open(start: string[], props: Record<string, unknown> = {}) {
  const values = ref(start);
  const wrapper = mount(defineComponent({ setup: () => () => h(TagInput, { modelValue: values.value, label: "Paths", "onUpdate:modelValue": (next: string[]) => (values.value = next), ...props }) }));
  const input = wrapper.get("input");
  const enter = async (text: string): Promise<void> => {
    await input.setValue(text);
    await input.trigger("keydown", { key: "Enter" });
  };
  return { values, wrapper, input, enter };
}

it("adds what is typed once, and several at a time", async () => {
  const { values, enter } = open(["/a"]);
  await enter("/b, /a /c");
  expect(values.value).toEqual(["/a", "/b", "/c"]);
});

it("keeps a refused value in the field, with the reason", async () => {
  const { values, wrapper, input, enter } = open([], { check: (v: string) => (v.startsWith("/") ? null : `${v} needs a /`), max: 1 });
  await enter("a");
  expect(values.value).toEqual([]);
  expect(wrapper.get("[role=alert]").text()).toBe("a needs a /");
  expect(input.element.value).toBe("a");
  await enter("/a, /b");
  expect(wrapper.get("[role=alert]").text()).toBe("1 at most.");
});

it("takes the last one back with Backspace, and words with spaces whole", async () => {
  const { values, input, enter } = open(["one"], { spaces: true });
  await enter("Mozilla 5, curl");
  expect(values.value).toEqual(["one", "Mozilla 5", "curl"]);
  await input.trigger("keydown", { key: "Backspace" });
  expect(values.value).toEqual(["one", "Mozilla 5"]);
});
