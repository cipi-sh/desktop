import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";

import NavLink from "./NavLink.vue";

const blank = { template: "<div />" };

async function current(path: string, props: Record<string, unknown>): Promise<boolean> {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:all(.*)*", component: blank }] });
  await router.push(path);
  const link = mount(NavLink, { props: { to: "/vault/ssh", label: "SSH", ...props }, global: { plugins: [router], mocks: { $t: (k: string) => k } } });
  return link.get("a").attributes("aria-current") === "page";
}

describe("a sidebar link", () => {
  it.each([
    ["/vault/ssh", {}, true],
    ["/vault/ssh/one", {}, true],
    ["/vault/sshd", {}, false],
    ["/vault/ssh/one", { exact: true }, false],
    ["/vault/ssh/keys", { except: ["/vault/ssh/keys"] }, false],
    ["/vault/ssh/keys/one", { except: ["/vault/ssh/keys"] }, false],
    ["/vault/ssh/one", { except: ["/vault/ssh/keys"] }, true],
  ])("on %s with %o is current: %s", async (path, props, expected) => {
    expect(await current(path, props)).toBe(expected);
  });
});
