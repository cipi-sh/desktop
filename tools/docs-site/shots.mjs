// The pictures of desktop.cipi.sh, taken by scripts/screenshots/shoot.mjs from the interface on made-up data:
//
//   node scripts/screenshots/shoot.mjs --shots=tools/docs-site/shots.mjs --out=tools/docs-site/.shots
//
// Then media.mjs makes the files of the site out of them.

import { SHOTS as GUIDES } from "../../scripts/screenshots/shots.mjs";

const click = (page, text) => page.getByText(text, { exact: true }).first().click();
const main = (page) => page.getByRole("main");
const guide = (name) => GUIDES.find((shot) => shot.name === name);

/** A service that is down and a newer PHP, in the words of crates/cipi-i18n/locales/en/doctor.ftl. */
const diagnoses = [
  { code: "service_failed", severity: "fail", title: "Service failed", detail: "The postgres service is not running.", remedy: "restart with `cipi-local service restart postgres`" },
  { code: "php_update_available", severity: "ok", title: "PHP update available", detail: "PHP 8.3 can be updated to 8.3.28.", remedy: "cipi-local update php 8.3" },
];

export const SHOTS = [
  { name: "overview", route: "/overview" },
  { name: "sites", route: "/sites" },
  { name: "site", route: "/sites", steps: (page) => main(page).getByText("acme-shop.test", { exact: true }).first().click() },
  { name: "new-site", route: "/sites", steps: (page) => page.getByRole("button", { name: "New site" }).first().click() },
  { name: "php", route: "/php", steps: (page) => main(page).getByText("PHP 8.4", { exact: true }).first().click() },
  { name: "php-terminal", route: "/php", steps: (page) => page.locator('[data-key="terminal"]').click() },
  { name: "node", route: "/node" },
  { name: "tooling", route: "/tooling" },
  { name: "services", route: "/services", steps: (page) => main(page).getByText("MySQL", { exact: true }).first().click() },
  { name: "add-service", route: "/services", steps: (page) => page.getByRole("button", { name: "Add service" }).first().click() },
  { name: "mail", route: "/mail", steps: (page) => click(page, "Your order #AC-10482 is confirmed") },
  { name: "insights", route: "/observe/requests?site=acme-shop", options: { site: "crm" } },
  {
    name: "insights-requests",
    route: "/observe/requests?site=acme-shop",
    options: { site: "crm" },
    steps: async (page) => {
      await main(page).getByRole("button", { name: /^Requests [\d,]+$/ }).click();
      await page.waitForTimeout(500);
      await main(page).getByText("/orders/1042").first().click();
    },
  },
  { name: "insights-issues", route: "/observe/requests?site=acme-shop", options: { site: "crm" }, steps: (page) => main(page).getByRole("button", { name: /^Issues \d+$/ }).click() },
  { name: "proxies", route: "/proxies" },
  { name: "lan", route: "/lan", options: { lan: "1" } },
  { name: "share", route: "/integrations", options: { shares: "1" } },
  { name: "doctor", route: "/doctor", data: { diagnoses } },
  { name: "palette", route: "/sites", steps: async (page) => { await page.keyboard.press("Meta+k"); await page.keyboard.type("shop"); } },
  { name: "welcome", route: "/overview", options: { onboarding: "true" } },
  { name: "site-env", route: "/sites/crm/env", steps: (page) => page.waitForTimeout(900) },
  { name: "setup-wordpress", route: "/sites/blog/setup", steps: (page) => page.getByTestId("setup-start").waitFor() },
  {
    name: "online-database",
    route: "/sites/crm/online",
    steps: async (page) => {
      await page.getByTestId("bring-start").click();
      await page.getByTestId("bring-columns").click();
      await page.waitForTimeout(500);
    },
  },
  {
    name: "security-site",
    route: "/security/crm",
    steps: async (page) => {
      await page.getByText("SQL put together from a variable").first().click();
      await page.getByTestId("open-file").waitFor();
    },
  },
  { name: "drawing", route: "/brief/portal", steps: async (page) => { await page.getByTestId("brief-drawing-card").first().click(); await page.getByTestId("draw-canvas").waitFor(); await page.waitForTimeout(900); } },
  { name: "task", route: "/tasks/portal", steps: async (page) => { await page.getByTestId("task-card").filter({ hasText: "No more than three bookings" }).click(); await page.waitForTimeout(900); } },
  { name: "api-found", route: "/api", steps: (page) => page.getByTestId("add-found").first().waitFor() },
  { name: "images-site", route: "/images/site/crm", steps: (page) => page.waitForTimeout(1500) },
  { name: "ssh", route: "/ssh", steps: async (page) => { await click(page, "Web 1"); await page.getByTestId("ssh-detail").waitFor(); } },
  ...["site-setup", "site-code", "code-editor", "site-online", "agent", "local-models", "mcp", "brief", "tasks", "docs", "api", "security", "images", "vault", "passwords-browsers", "cipi-link", "terminal", "database", "diagram", "observability", "git"].map(guide),
  { name: "toolbox", route: "/toolbox" },
  { ...guide("toolbox"), name: "site-check" },
  guide("suite"),
  { ...guide("server-app"), name: "server" },
];
