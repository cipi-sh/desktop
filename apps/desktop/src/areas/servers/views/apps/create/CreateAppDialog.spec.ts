import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("vue-router", async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ push, currentRoute: { value: { name: "server-apps", params: { server: "aaaaaaaaaa" } } } }),
}));

import { button, field, page, refuse, serve, show, submit, type, type Call } from "../../testing";
import CreateAppDialog from "./CreateAppDialog.vue";
import { forget } from "./draft";

const READS = {
  "GET /php": { default: "8.4", installable: ["8.4", "8.5"], versions: [{ version: "8.5" }, { version: "8.4" }, { version: "7.4" }] },
  "GET /node": [{ major: "24", default: true }],
  "GET /dbs/engines": { engines: [{ engine: "mariadb", status: "running", default: true }, { engine: "pgsql", status: "running" }] },
};
let wrapper: VueWrapper;
const open = async (): Promise<void> => {
  wrapper = await show(CreateAppDialog, { props: { open: true, apps: [{ app: "blog", domain: "blog.example.com" }] } });
};
async function choose(kind: string): Promise<void> {
  const radio = document.querySelector<HTMLInputElement>(`input[value="${kind}"]`);
  radio?.dispatchEvent(new Event("change"));
  await flushPromises();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });
  push.mockReset();
  forget("aaaaaaaaaa");
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("creating an app", () => {
  it("suggests a name, starts on the server's own PHP and never offers an old one", async () => {
    serve(invoke, READS);
    await open();
    await type("Git repository", "git@github.com:acme/my-shop.git");
    expect(field("Name").value).toBe("myshop");
    expect(field("PHP").value).toBe("8.4");
    expect(page()).not.toContain("PHP 7.4");
  });

  it("sends nothing until the form is right, and says what is missing", async () => {
    const changes = serve(invoke, READS);
    await open();
    await submit();
    expect(changes).toEqual([]);
    expect(page()).toContain("Every deploy is a release of a repository");
    expect(page()).toContain("Some fields need your attention");
  });

  it("creates it, follows the job and opens the app once it is there", async () => {
    let asked = 0;
    const changes = serve(invoke, {
      ...READS,
      "GET /apps": [],
      "POST /apps": () => ({ job_id: "7", status: "pending" }),
      "GET /jobs/7": () => ({ id: "7", status: (asked += 1) > 1 ? "completed" : "running", output: "Creating", exit_code: 0, result: { ssh_password: "s3cret" } }),
    });
    await open();
    await type("Git repository", "git@github.com:acme/shop.git");
    await type("Domain", "shop.example.com");
    await submit();
    expect(changes).toEqual<Call[]>([
      {
        method: "POST",
        path: "/apps",
        query: {},
        body: { user: "shop", domain: "shop.example.com", env: "production", repository: "git@github.com:acme/shop.git", php: "8.4", custom: false, engine: "mariadb" },
      },
    ]);
    expect(push).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(push).toHaveBeenCalledWith("/servers/aaaaaaaaaa/apps/shop");
  });

  it("puts a refusal beside the field it speaks of, and keeps what was typed", async () => {
    serve(invoke, {
      ...READS,
      "POST /apps": () => {
        throw refuse(409, "conflict", "Domain 'shop.example.com' is already used by an app");
      },
    });
    await open();
    await choose("custom");
    await type("Name", "shop");
    await type("Domain", "shop.example.com");
    await submit();
    expect(document.getElementById(field("Domain").getAttribute("aria-describedby") ?? "")?.textContent).toContain("already used");
    expect(field("Name").value).toBe("shop");
    expect(button("Create app")?.disabled).toBe(false);
  });

  it("asks a Node app for what its mode needs", async () => {
    serve(invoke, READS);
    await open();
    await choose("node");
    expect(page()).toContain("Start command");
    expect(page()).not.toContain("PHP 8.4");
    await type("Framework", "vite");
    expect(page()).toContain("Output folder");
    expect(page()).not.toContain("Start command");
  });
});
