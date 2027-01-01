import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

const vault = await vi.hoisted(async () => {
  const { computed, ref } = await import("vue");
  const items = ref<{ id: string; name: string }[]>([]);
  return { items, open: ref(true), projects: computed(() => []) };
});
const api = vi.hoisted(() => ({ sshBook: vi.fn() }));
vi.mock("@/areas/vault/useVault", () => ({ useVault: () => vault, peekVault: () => vault }));
vi.mock("./api", () => api);

import { useSsh } from "./useSsh";

const Page = defineComponent({
  setup() {
    useSsh();
    return () => h("p");
  },
});
const details = (...ids: string[]) => ({
  connections: ids.map((id) => ({ id, host: `${id}.example.com`, port: 22, username: "cipi" })),
  keys: [],
  known_hosts: [],
  snippets: [],
});

beforeEach(() => api.sshBook.mockReset());

describe("useSsh", () => {
  it("keeps up with the vault after the page that asked first has closed", async () => {
    vault.items.value = [{ id: "web", name: "Web" }];
    api.sshBook.mockResolvedValue(details("web"));
    const first = mount(Page);
    await flushPromises();
    expect(useSsh().connections.value.map((c) => c.name)).toEqual(["Web"]);

    first.unmount();
    api.sshBook.mockResolvedValue(details("web", "db"));
    vault.items.value = [...vault.items.value, { id: "db", name: "Database" }];
    await flushPromises();
    expect(useSsh().connections.value.map((c) => c.name)).toEqual(["Web", "Database"]);
    expect(useSsh().connection("db")?.name).toBe("Database");
  });
});
