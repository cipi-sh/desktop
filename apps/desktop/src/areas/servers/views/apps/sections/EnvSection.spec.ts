import type { VueWrapper } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("vue-router", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push: vi.fn(), currentRoute: { value: { params: {} } } }) }));

import { button, click, page, refuse, serve, show, submit, type, type Call } from "../../testing";
import type { App } from "../app";
import EnvSection from "./EnvSection.vue";

const app = (name: string): App => ({ app: name, type: "laravel", env: "production", domain: `${name}.example.com` }) as App;
const area = (): HTMLTextAreaElement => document.querySelector("textarea") as HTMLTextAreaElement;
let wrapper: VueWrapper;
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

async function edit(name: string, handlers: Record<string, unknown>, text: string): Promise<Call[]> {
  const changes = serve(invoke, handlers);
  wrapper = await show(EnvSection, { app: app(name) });
  await click("Text");
  await type(area() as unknown as HTMLInputElement, text);
  await click("Review and save");
  return changes;
}

describe("the .env of an app", () => {
  it("shows what changes, with secrets covered, before it writes the file", async () => {
    const before = "# Mail\nAPP_NAME=Shop\nDB_PASSWORD=old-one\n";
    const after = "# Mail\nAPP_NAME=Shop\nDB_PASSWORD=new-one\nCACHE_TTL=60\n";
    const changes = await edit("one", { "GET /apps/one/env/raw": { text: before }, "PUT /apps/one/env/raw": ({ body }: Call) => ({ text: body.text }) }, after);
    expect(document.querySelectorAll("[data-change]")).toHaveLength(2);
    expect(page()).toContain("CACHE_TTL=60");
    expect(document.querySelector("[data-change=changed]")?.textContent).not.toMatch(/old-one|new-one/);
    expect(changes).toEqual([]);

    await submit();
    expect(changes).toMatchObject([{ method: "PUT", path: "/apps/one/env/raw", body: { text: after } }]);
    expect(page()).toContain("The app still runs with the old values");
  });

  it("puts its changes on top of somebody else's instead of over them", async () => {
    let there = "APP_NAME=Shop\n";
    const changes = await edit("two", { "GET /apps/two/env/raw": () => ({ text: there }), "PUT /apps/two/env/raw": ({ body }: Call) => ({ text: body.text }) }, "APP_NAME=Shop\nMINE=1\n");
    there = "APP_NAME=Shop\nTHEIRS=1\n";
    await submit();
    expect(changes).toEqual([]);
    expect(page()).toContain("Somebody changed the file on the server");
    await submit();
    expect(changes[0]?.body.text).toMatch(/THEIRS=1\n[\s\S]*MINE=1/);
  });

  it("sends only the changed variables to a server that cannot write the file", async () => {
    const changes = await edit("three", { "GET /apps/three/env/raw": () => { throw refuse(501, "needs_newer_cipi", "Newer"); }, "GET /apps/three/env": { vars: { A: "1", B: "2" } }, "PUT /apps/three/env": { vars: { A: "3" } } }, "A=3\n");
    await submit();
    expect(changes[0]).toMatchObject({ path: "/apps/three/env", body: { set: { A: "3" }, unset: ["B"] } });
  });

  it("keeps the draft when the server refuses it", async () => {
    await edit("four", { "GET /apps/four/env/raw": { text: "A=1\n" }, "PUT /apps/four/env/raw": () => { throw refuse(422, "validation", "Invalid", { text: ["Line 1 is not a variable."] }); } }, "A=2\n");
    await submit();
    expect(page()).toContain("Line 1 is not a variable.");
    expect(area().value).toBe("A=2\n");
    expect(button("Review and save")).toBeDefined();
  });
});
