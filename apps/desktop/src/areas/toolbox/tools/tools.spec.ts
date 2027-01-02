import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createMemoryHistory, createRouter } from "vue-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());
const clipboard = vi.hoisted(() => vi.fn());

vi.mock("@/ipc/client", async (original) => ({
  ...(await original<typeof import("@/ipc/client")>()),
  call,
  sitesAndParked: async () => ({
    sites: [{ name: "blog", document_root: "/srv/blog", php: "8.3", secure: true, kind: "linked" }],
    parked: [],
    groups: { order: [], members: {} },
  }),
  qrSvg: async (text: string) => `<svg data-text="${text}"></svg>`,
}));

import { TOOLS } from "../tools";
import { forgetHandOver, handOver } from "../lib/handover";
import { forgetAll } from "../lib/kept";
import CertificateTool from "./CertificateTool.vue";
import ChmodTool from "./ChmodTool.vue";
import CompareTool from "./CompareTool.vue";
import CronTool from "./CronTool.vue";
import CurlTool from "./CurlTool.vue";
import EncodeTool from "./EncodeTool.vue";
import HashTool from "./HashTool.vue";
import KeysTool from "./KeysTool.vue";
import PasswordTool from "./PasswordTool.vue";
import PortsTool from "./PortsTool.vue";
import ProjectTool from "./ProjectTool.vue";
import RegexTool from "./RegexTool.vue";
import RequestTool from "./RequestTool.vue";
import SiteTool from "./SiteTool.vue";
import TextTool from "./TextTool.vue";

const mounted: VueWrapper[] = [];

async function open(view: Parameters<typeof mount>[0], query: Record<string, string> = {}): Promise<VueWrapper> {
  const router = createRouter({ history: createMemoryHistory(), routes: ["/", "/toolbox/:tool"].map((path) => ({ path, component: { render: () => null } })) });
  await router.push({ path: "/", query });
  const w = mount(view, { global: { plugins: [router] }, attachTo: document.body });
  mounted.push(w);
  await flushPromises();
  return w;
}

const button = (w: VueWrapper, label: string) => w.findAll("button").find((b) => b.text() === label)!;

const page = (url: string, more: object = {}) => ({
  url, hops: [], status: 200, reason: "OK", version: "HTTP/2.0", headers: [["content-type", "text/html"]], body: "<title>Shop</title><h1>Shop</h1>", text: true,
  transferred: 30, size: 30, cut: false, timing: { first_byte: 20, total: 30 }, certificate: null, ...more,
});

beforeEach(() => {
  forgetAll();
  forgetHandOver();
  call.mockReset().mockResolvedValue(null);
  Object.defineProperty(navigator, "clipboard", { value: { writeText: clipboard.mockReset().mockResolvedValue(undefined) }, configurable: true });
});
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

describe("the tools", () => {
  it("each have an address, a line that says what they do, and a page that opens", async () => {
    expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length);
    call.mockImplementation(async (cmd: string) => (cmd === "toolbox_listening" ? [] : null));
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const tool of TOOLS) {
      expect(tool.hint, tool.id).not.toBe("");
      const w = await open((await tool.view()).default);
      expect(w.find("input, textarea").exists(), tool.id).toBe(true);
    }
    expect(warned.mock.calls.map((c) => String(c[0]))).toEqual([]);
    warned.mockRestore();
  });

  it("ask nothing by themselves, other than what listens here", async () => {
    call.mockImplementation(async (cmd: string) => (cmd === "toolbox_listening" ? [] : null));
    for (const tool of TOOLS) await open((await tool.view()).default);
    expect(call.mock.calls.map((c) => c[0] as string).filter((cmd) => cmd.startsWith("toolbox_"))).toEqual(["toolbox_listening"]);
  });
});

describe("the site check", () => {
  it("checks the site another page sent, and copies the report", async () => {
    call.mockImplementation(async (cmd: string, args: { ask: { url: string } }) => (cmd === "toolbox_request" ? page(args.ask.url) : null));
    const w = await open(SiteTool, { url: "https://blog.test" });
    await vi.waitFor(() => expect(w.find('[data-testid="site-report"]').exists()).toBe(true));
    expect(w.text()).toContain("Shop");
    expect(w.text()).toContain("This page is on your computer");
    await button(w, "Copy the report").trigger("click");
    await flushPromises();
    expect(clipboard.mock.calls[0]?.[0]).toContain("https://blog.test");
  });

  it("says why a page could not be read", async () => {
    call.mockRejectedValue({ code: "unreachable_host", message: "There is no address for nowhere.example." });
    const w = await open(SiteTool, { url: "nowhere.example" });
    await vi.waitFor(() => expect(w.text()).toContain("There is no address for nowhere.example."));
  });
});

describe("the project check", () => {
  const found = {
    env: { absent: false, missing: ["STRIPE_SECRET"], unlisted: [], empty: [], repeated: [], exposed: [] },
    versions: [{ product: "laravel", name: "Laravel", version: "10.1.0", from: "composer.lock" }],
    composer: true,
    lockfiles: [],
  };

  it("counts the PHP of the site, and still judges the rest without a connection", async () => {
    call.mockImplementation(async (cmd: string, args: { product?: string }) => {
      if (cmd === "toolbox_project") return found;
      if (cmd === "toolbox_audit") throw { code: "offline", message: "api.osv.dev could not be reached." };
      if (cmd === "toolbox_lifecycle") return args.product === "php" ? [{ cycle: "8.3", eol: "2020-01-01", support: "2020-01-01" }] : [{ cycle: "10", eol: "2020-01-01", support: "2020-01-01" }];
      return null;
    });
    const w = await open(ProjectTool, { path: "/srv/blog", php: "8.3" });
    await vi.waitFor(() => expect(w.find('[data-testid="project-report"]').exists()).toBe(true));
    expect(w.text()).toContain("STRIPE_SECRET");
    expect(w.text()).toContain("PHP 8.3");
    expect(w.text()).toContain("Laravel 10.1.0");
    expect(w.text()).toContain("Known vulnerabilities: api.osv.dev could not be reached.");
  });
});

describe("going from a tool to the next", () => {
  it("takes what is there along", async () => {
    call.mockImplementation(async (cmd: string, args: { ask: { url: string } }) => {
      if (cmd === "toolbox_certificate") throw { code: "no_tls", message: "It does not speak TLS." };
      return cmd === "toolbox_request" ? page(args.ask.url) : null;
    });
    const site = await open(SiteTool, { url: "https://shop.example.com" });
    await vi.waitFor(() => expect(site.find('[data-testid="next"]').exists()).toBe(true));
    await button(site, "Check its certificate").trigger("click");
    await flushPromises();
    site.unmount();
    mounted.length = 0;
    await open(CertificateTool);
    expect(call).toHaveBeenLastCalledWith("toolbox_certificate", { host: "shop.example.com", port: 443 });
    expect(document.body.textContent).toContain("It does not speak TLS.");
  });

  it("looks up the PHP of a folder that is one of the sites", async () => {
    call.mockImplementation(async (cmd: string) => (cmd === "toolbox_project" ? { env: null, versions: [], composer: false, lockfiles: [] } : cmd === "toolbox_lifecycle" ? [] : null));
    handOver("project", "/srv/blog/.env");
    await open(ProjectTool);
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith("toolbox_lifecycle", { product: "php" }));
    expect(call).toHaveBeenCalledWith("toolbox_project", { path: "/srv/blog" });
  });
});

describe("the request", () => {
  it("keeps a curl command on many lines whole when it is pasted", async () => {
    const w = await open(RequestTool);
    const field = w.get<HTMLInputElement>('input[aria-label="Address"]');
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: { getData: () => "curl https://shop.test/api \\\n  -u me:secret \\\n  -d 'a=1'" } });
    field.element.dispatchEvent(event);
    await flushPromises();
    expect(field.element.value).toBe("https://shop.test/api");
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(call).toHaveBeenCalledWith("toolbox_request", { ask: expect.objectContaining({ method: "POST", body: "a=1", headers: expect.arrayContaining([["Authorization", "Basic bWU6c2VjcmV0"]]) }) });
  });

  it("takes a curl command, and shows JSON tidy", async () => {
    call.mockResolvedValue(page("https://shop.test/api", { headers: [["content-type", "application/json"]], body: '{"a":1}' }));
    const w = await open(RequestTool);
    await w.get('input[aria-label="Address"]').setValue(`curl -X POST https://shop.test/api -H 'Accept: application/json' -d 'a=1'`);
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(call).toHaveBeenCalledWith("toolbox_request", {
      ask: { url: "https://shop.test/api", method: "POST", headers: [["Accept", "application/json"], ["Content-Type", "application/x-www-form-urlencoded"]], body: "a=1", follow: true },
    });
    expect(w.text()).toContain('"a": 1');
  });
});

describe("the ports", () => {
  it("asks for the port written with the host", async () => {
    call.mockImplementation(async (cmd: string) => (cmd === "toolbox_listening" ? [] : { state: "open", millis: 9 }));
    const w = await open(PortsTool);
    await w.get('input[aria-label="Host"]').setValue("https://server.example:8443/x");
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(call).toHaveBeenCalledWith("toolbox_knock", { host: "server.example", port: 8443 });
  });

  it("says what a closed port and a silent one mean", async () => {
    const answers = [{ state: "closed" }, { state: "silent" }];
    call.mockImplementation(async (cmd: string) => (cmd === "toolbox_listening" ? [{ port: 3306, pid: 9, program: "mariadbd", addresses: ["127.0.0.1"] }] : answers.shift()));
    const w = await open(PortsTool);
    expect(w.text()).toContain("mariadbd");
    await w.get('input[aria-label="Host"]').setValue("server.example");
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(w.get('[data-testid="knock"]').text()).toContain("nothing listens on that port");
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(w.get('[data-testid="knock"]').text()).toContain("A firewall is in the way");
    await w.get('input[aria-label="Port"]').setValue("70000");
    await w.get("form").trigger("submit");
    expect(w.text()).toContain("A port goes from 1 to 65535.");
  });
});

describe("the tools that work in the page", () => {
  it("offer to decode what is encoded already", async () => {
    const w = await open(EncodeTool);
    await w.get("textarea").setValue("Y2FmZsOoIGUgbGF0dGU=");
    await w.get('[data-testid="offer-decode"]').trigger("click");
    expect(w.text()).toContain("caffè e latte");
  });

  it("put the lines back after changing them", async () => {
    const w = await open(TextTool);
    const text = w.get<HTMLTextAreaElement>("textarea");
    await text.setValue("b\na\nb");
    await button(w, "Sort").trigger("click");
    expect(text.element.value).toBe("a\nb\nb");
    await button(w, "Undo").trigger("click");
    expect(text.element.value).toBe("b\na\nb");
  });

  it("say nothing was removed from an empty text", async () => {
    const w = await open(CompareTool);
    await w.findAll("textarea")[1]!.setValue("one\ntwo");
    expect(w.text()).not.toContain("removed.");
    expect(w.text()).not.toMatch(/\d+ lines? removed/);
  });

  it("write Laravel's schedule with the command of the line", async () => {
    handOver("cron", "30 3 * * * cd /srv/shop && php artisan reports:send >> /dev/null 2>&1");
    const w = await open(CronTool);
    expect(w.get('[data-testid="cron-words"]').text()).toBe("At 03:30, every day");
    expect(w.text()).toContain("Schedule::command('reports:send')->dailyAt('3:30');");
  });

  it("keep the sticky bit when a box is ticked", async () => {
    const w = await open(ChmodTool);
    await w.get("input").setValue("1777");
    await w.get('input[aria-label="Others: Write"]').setValue(false);
    expect(w.get<HTMLInputElement>("input").element.value).toBe("1775");
  });

  it("take the matches out when there is nothing to put in their place", async () => {
    const w = await open(RegexTool);
    await w.get("input").setValue("\\d");
    await w.get("textarea").setValue("a1b2");
    await w.get('[aria-label="Replace the matches"]').trigger("click");
    await vi.waitFor(() => expect(w.text()).toContain("After replacing"));
    await vi.waitFor(() => expect(w.findAll("pre, code, p").some((p) => p.text() === "ab")).toBe(true));
  });

  it("find which hash was pasted, with or without a secret", async () => {
    const w = await open(HashTool);
    await w.get("textarea").setValue("hello");
    const [secret, pasted] = w.findAll("input");
    await pasted!.setValue("SHA256=2CF24DBA5FB0A30E26E83B2AC5B9E29E1B161E5C1FA7425E73043362938B9824");
    expect(w.get('[data-testid="same"]').text()).toBe("Yes: it is the SHA-256");
    await secret!.setValue("key");
    expect(w.get('[data-testid="same"]').text()).toBe("No: it is none of these");
  });

  it("nest the body of a call that is on more than one line", async () => {
    const w = await open(CurlTool);
    await w.get("textarea").setValue(`curl https://a.example -H 'Authorization: Bearer x' -H 'Content-Type: application/json' -d '{"qty":1}'`);
    expect(w.text()).toContain("    ->post('https://a.example', [\n        'qty' => 1,\n    ]);");
  });

  it("show the matches of a pattern", async () => {
    const w = await open(RegexTool);
    await w.get("input").setValue("/(\\w+)@/i");
    await w.get("textarea").setValue("ada@acme, bob@shop");
    await vi.waitFor(() => expect(w.text()).toContain("2 matches"));
    expect(w.findAll("mark").map((m) => m.text())).toEqual(["ada@", "bob@"]);
  });

  it("make other keys each time, and keep none", async () => {
    const first = (await open(KeysTool)).text();
    const second = (await open(KeysTool)).text();
    expect(/base64:\S{44}/.exec(first)?.[0]).not.toBe(/base64:\S{44}/.exec(second)?.[0]);
  });

  it("forget the password when the page is left", async () => {
    call.mockResolvedValue("$2y$12$hash");
    const w = await open(PasswordTool);
    await w.get("input").setValue("secret");
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(w.text()).toContain("$2y$12$hash");
    expect((await open(PasswordTool)).html()).not.toContain("$2y$12$hash");
  });
});
