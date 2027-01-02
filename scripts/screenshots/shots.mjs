const click = (page, text) => page.getByText(text, { exact: true }).first().click();

/** The pictures: a name, a page, and what to do on it before the shutter. */
export const SHOTS = [
  { name: "overview", route: "/overview" },
  { name: "sites", route: "/sites" },
  {
    name: "site-code",
    route: "/sites/crm/code?path=app/Services/InvoiceMailer.php",
    steps: async (page) => {
      await page.getByTestId("toggle-dock").click();
      await page.getByTestId("chat-field").fill("Send invoices in copy to the accounting address of the customer");
      await page.getByTestId("chat-send").click();
      await page.getByTestId("allow").click();
      await page.getByTestId("chat-changes").waitFor();
      await page.waitForTimeout(1000);
    },
  },
  {
    name: "code-editor",
    route: "/sites/crm/code?path=app/Http/Controllers/OrderController.php",
    steps: async (page) => {
      // On the class it extends, to see who else does.
      const line = page.locator(".cm-line", { hasText: "class OrderController" });
      await line.click();
      await page.keyboard.press("End");
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("Alt+Shift+KeyH");
      await page.getByTestId("toggle-chat").click();
      // Playwright moves a wide line under the mouse sideways.
      await page.locator(".cm-scroller").evaluate((editor) => (editor.scrollLeft = 0));
      await page.waitForTimeout(1200);
    },
  },
  { name: "site-setup", route: "/sites/crm/setup", steps: (page) => page.getByTestId("setup-start").waitFor() },
  { name: "site-online", route: "/sites/crm/online", steps: (page) => page.getByTestId("bring-start").waitFor() },
  {
    name: "agent",
    route: "/agent",
    steps: async (page) => {
      await page.getByText("What is left to do, project by project?").click();
      await page.getByTestId("chat-send").click();
      await page.waitForTimeout(3000);
    },
  },
  { name: "mcp", route: "/sites/crm/settings?part=mcp", steps: (page) => page.getByTestId("mcp-warehouse").waitFor() },
  { name: "local-models", route: "/general/local-models", steps: (page) => page.getByTestId("this-computer").waitFor() },
  { name: "brief", route: "/brief/portal", steps: (page) => page.waitForTimeout(1200) },
  { name: "tasks", route: "/tasks/portal", steps: async (page) => { await page.getByTestId("board-onward").click(); await page.waitForTimeout(900); } },
  { name: "docs", route: "/docs/portal/bookings", steps: (page) => page.waitForTimeout(1500) },
  { name: "suite", route: "/suite" },
  { name: "server-app", route: "/servers/a1b2c3d4e5/apps/shop/deploy" },
  { name: "vault", route: "/vault/passwords", steps: async (page) => { await click(page, "Shop admin"); await page.mouse.move(900, 780); } },
  {
    name: "cipi-link",
    route: "/ssh",
    steps: async (page) => {
      await click(page, "Paste a Cipi link");
      await page.fill("#cipi-link-text", "cipi://link/1/example");
      await page.fill("#cipi-link-code", "1X5FX-X1801-R0HEY-0AB0M-WWGMH");
      await page.getByTestId("cipi-link-open").click();
      await page.waitForSelector("[data-testid=cipi-link-preview]");
      await page.waitForTimeout(500);
    },
  },
  { name: "passwords-browsers", route: "/vault/browsers", steps: (page) => page.waitForTimeout(900) },
  {
    name: "terminal",
    route: "/ssh",
    steps: async (page) => {
      await click(page, "Web 1");
      await page.getByTestId("ssh-detail").getByText("Open terminal").click();
      await page.waitForSelector(".xterm-rows", { timeout: 15000 });
      await page.waitForTimeout(1500);
    },
  },
  {
    name: "database",
    route: "/databases",
    steps: async (page) => {
      await click(page, "Shop database");
      await page.getByRole("main").getByRole("button", { name: /^(Open|Connect)$/ }).first().click();
      await page.waitForTimeout(1500);
      await click(page, "orders");
      await page.waitForTimeout(1000);
    },
  },
  {
    name: "diagram",
    route: "/sites/crm/database",
    steps: async (page) => {
      await page.getByText("Diagram", { exact: true }).first().click();
      await page.getByTestId("diagram").waitFor();
      await page.waitForTimeout(1500);
    },
  },
  { name: "observability", route: "/observe/now", steps: (page) => page.waitForTimeout(2500) },
  {
    name: "toolbox",
    route: "/toolbox/site",
    steps: async (page) => {
      await page.getByLabel("Address of the page").fill("acme.example");
      await page.getByRole("button", { name: "Check the page", exact: true }).click();
      await page.getByTestId("site-report").waitFor();
    },
  },
  {
    name: "api",
    route: "/api/r/r-customers",
    steps: async (page) => {
      await page.getByTestId("send").click();
      await page.waitForTimeout(1200);
    },
  },
  { name: "security", route: "/security", steps: (page) => page.waitForTimeout(1800) },
  {
    name: "images",
    route: "/images?site=crm&path=storage/app/public/products/mug-green.jpg",
    steps: async (page) => {
      await page.getByTestId("tab-cut").click();
      await page.getByTestId("cut").click();
      await page.getByTestId("put-back").waitFor();
      await page.waitForTimeout(600);
    },
  },
  { name: "git", route: "/git", steps: (page) => page.getByRole("main").getByRole("button").first().waitFor() },
];
