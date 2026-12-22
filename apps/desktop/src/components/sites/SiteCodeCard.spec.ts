import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, expect, it, vi } from "vitest";

const { invoke, push } = vi.hoisted(() => ({ invoke: vi.fn(), push: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));

import { resetSiteCode } from "@/areas/git/lib/useSiteCode";
import { resetRepositories } from "@/areas/git/store";
import type { SiteEntry } from "@/ipc/types";
import SiteCodeCard from "./SiteCodeCard.vue";

const REMOTE = { name: "origin", url: "", normalized: "github.com/acme/shop" };
const SUMMARY = { branch: "main", head: "bbb2222", upstream: "origin/main", ahead: 0, behind: 0, changes: 2, more: false, conflicts: 0, operation: null, unpublished: 0, last: null, remotes: [REMOTE] };
const app = (over: object) => ({ app: "shop", repository: "git@github.com:acme/shop.git", branch: "main", env: "production", domain: "shop.example.com", ...over });

let live = "aaa1111";
let calls: string[] = [];
beforeEach(() => {
  resetRepositories();
  resetSiteCode();
  push.mockReset();
  calls = [];
  live = "aaa1111";
  invoke.mockReset().mockImplementation(async (cmd: string, args?: { path?: string }) => {
    calls.push(args?.path ?? cmd);
    if (cmd === "git_repositories") return [{ id: "r1", name: "shop", root: "/code/shop", sites: ["shop"], added: false, missing: false }];
    if (cmd === "git_summary") return SUMMARY;
    if (cmd === "git_branches") return [{ name: "origin/main", remote: "origin", head: "bbb2222", upstream: null }];
    if (cmd === "servers_list") return [{ id: "s1", name: "web-1", production: true, paused: false }];
    if (args?.path === "/apps") return { data: [app({}), app({ app: "shop-pr-4", preview_of: "shop" }), app({ app: "blog", repository: "git@github.com:acme/blog.git" })] };
    if (args?.path?.endsWith("/deploy/audit")) return { data: { records: [{ commit: live, subject: "First", ts: "2026-11-01T10:00:00Z", event: "published" }] } };
    return { type: "sites", sites: [], parked: [] };
  });
});

const show = async (name = "shop") => {
  const card = mount(SiteCodeCard, { props: { site: { name } as SiteEntry } });
  await flushPromises();
  return card;
};

it("shows the branch, and the apps that run the site without their previews", async () => {
  const card = await show();
  expect(card.get('[data-testid="code-states"]').text()).toBe("2 changed files");
  const apps = card.findAll('[data-testid="code-app"]');
  expect(apps).toHaveLength(1);
  expect(apps[0]!.text()).toContain("shop on web-1");
  expect(apps[0]!.text()).toContain("Behind its branch · shop.example.com");
});

it("opens the review of a deploy, the app and the repository", async () => {
  const card = await show();
  await card.get('[data-testid="code-deploy"]').trigger("click");
  expect(push).toHaveBeenLastCalledWith({ path: "/git/r1/servers", query: { deploy: "s1/shop" } });
  await card.get('[data-testid="code-open-app"]').trigger("click");
  expect(push).toHaveBeenLastCalledWith("/servers/s1/apps/shop");
  await card.get('[data-testid="code-open-git"]').trigger("click");
  expect(push).toHaveBeenLastCalledWith("/git/r1");
});

it("offers no deploy when the app is up to date", async () => {
  live = "bbb2222";
  const card = await show();
  expect(card.text()).toContain("Up to date");
  expect(card.find('[data-testid="code-deploy"]').exists()).toBe(false);
});

it("is not there for a site without a repository", async () => {
  const card = await show("plain");
  expect(card.find('[data-testid="code-card"]').exists()).toBe(false);
});

it("asks the servers once while going back and forth", async () => {
  const card = await show();
  await card.setProps({ site: { name: "plain" } as SiteEntry });
  await flushPromises();
  await card.setProps({ site: { name: "shop" } as SiteEntry });
  await flushPromises();
  expect(card.findAll('[data-testid="code-app"]')).toHaveLength(1);
  expect(calls.filter((c) => c === "/apps")).toHaveLength(1);
});

it("keeps the branch when no server answers", async () => {
  const before = invoke.getMockImplementation()!;
  invoke.mockImplementation(async (cmd: string, args?: { path?: string }) => {
    if (cmd === "servers_list") throw { code: "internal", message: "no" };
    return before(cmd, args);
  });
  const card = await show();
  expect(card.get('[data-testid="code-card"]').text()).toContain("main");
  expect(card.findAll('[data-testid="code-app"]')).toHaveLength(0);
});
