// @vitest-environment happy-dom

import { DOMWrapper, mount } from "@vue/test-utils";
import { Trash2 } from "lucide-vue-next";
import { afterEach, expect, it } from "vitest";
import { nextTick } from "vue";

import { i18n } from "@/i18n";
import ConfirmDialog from "./ConfirmDialog.vue";

let wrapper: ReturnType<typeof mount> | null = null;
afterEach(() => wrapper?.unmount());

async function open(): Promise<string[]> {
  const heard: string[] = [];
  wrapper = mount(ConfirmDialog, {
    attachTo: document.body,
    props: {
      open: true,
      title: "Delete shop?",
      confirmLabel: "Delete",
      tone: "danger",
      icon: Trash2,
      onConfirm: () => heard.push("confirm"),
      "onUpdate:open": (value: boolean) => heard.push(`open ${value}`),
    },
    global: { plugins: [i18n] },
  });
  await nextTick();
  return heard;
}

async function press(label: string): Promise<void> {
  const button = [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
  await new DOMWrapper(button as HTMLButtonElement).trigger("click");
}

it("says yes before it closes", async () => {
  const heard = await open();
  await press("Delete");
  expect(heard).toEqual(["confirm", "open false"]);
});

it("only closes on Cancel", async () => {
  const heard = await open();
  await press("Cancel");
  expect(heard).toEqual(["open false"]);
});
