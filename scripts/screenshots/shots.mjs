const click = (page, text) => page.getByText(text, { exact: true }).first().click();

/** The pictures: a name, a page, and what to do on it before the shutter. */
export const SHOTS = [
  { name: "overview", route: "/overview" },
  { name: "sites", route: "/sites" },
  { name: "suite", route: "/suite" },
  { name: "server-app", route: "/servers/a1b2c3d4e5/apps/shop/deploy" },
  { name: "vault", route: "/vault/passwords", steps: async (page) => { await click(page, "Shop admin"); await page.mouse.move(900, 780); } },
  {
    name: "terminal",
    route: "/vault/ssh",
    steps: async (page) => {
      await click(page, "Web 1");
      await page.getByTestId("ssh-detail").getByText("Open terminal").click();
      await page.waitForSelector(".xterm-rows", { timeout: 15000 });
      await page.waitForTimeout(1500);
    },
  },
  {
    name: "database",
    route: "/vault/databases",
    steps: async (page) => {
      await click(page, "Shop database");
      await page.getByRole("main").getByRole("button", { name: /^(Open|Connect)$/ }).first().click();
      await page.waitForTimeout(1500);
      await click(page, "orders");
      await page.waitForTimeout(1000);
    },
  },
  {
    name: "toolbox",
    route: "/toolbox/site",
    steps: async (page) => {
      await page.getByLabel("Address of the page").fill("acme.example");
      await page.getByRole("button", { name: "Check", exact: true }).click();
      await page.getByTestId("site-report").waitFor();
    },
  },
  { name: "git", route: "/git", steps: (page) => page.getByRole("main").getByRole("button").first().waitFor() },
];
