import { flushPromises, mount } from "@vue/test-utils";
import { expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import SecretsNote from "./SecretsNote.vue";

async function text(store: () => Promise<string>): Promise<string> {
  invoke.mockImplementation(store);
  const note = mount(SecretsNote, { props: { what: "The token" } });
  await flushPromises();
  return note.text();
}

it("says where the secret goes, and warns when it is a plain file", async () => {
  expect(await text(async () => "keychain")).toBe("The token is kept in the macOS Keychain.");
  expect(await text(async () => "secret_service")).toBe("The token is kept in the system keyring.");
  expect(await text(async () => "file")).toContain("the token is kept in a plain file that only your user can open");
});

it("claims nothing when it cannot tell", async () => {
  expect(await text(async () => Promise.reject(new Error("no")))).toBe("");
});
