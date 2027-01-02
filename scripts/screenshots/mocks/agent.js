/*
 * Fixtures for the agent of every project: see ../mock.js and ./site.js. Its
 * files are those of the projects, with the name of each in front.
 */
(() => {
  const NOW = new Date(2026, 10, 27, 11, 3, 20).getTime();
  const [HOUR, DAY] = [3_600_000, 86_400_000];
  const AGENT = "agent:";
  globalThis.__CHATS = {
    [AGENT]: [
      { id: "ag-1", title: "Which packages are old or vulnerable?", agent: "claude", changed: NOW - 2 * HOUR },
      { id: "ag-2", title: "Use the same mail footer in crm and portal", agent: "claude", changed: NOW - 20 * HOUR },
      { id: "ag-3", title: "Where did I do PDF invoices already?", agent: "codex", changed: NOW - 3 * DAY },
      { id: "ag-4", title: "Move every site to PHP 8.4", agent: "claude", changed: NOW - 12 * DAY },
    ],
  };
  const SITES = ["crm", "portal", "invoicing"];
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const at = (site, path) => `/Users/dev/Sites/${site}/${path}`;
  const VIEW = "resources/views/components/mail/footer.blade.php";
  const LEFT = `Three projects have something open.

**[portal](portal/.brief/tasks/004-three-at-most.md)**: one task waits for you, *No more than three bookings at a time*. Four are in the backlog, and the list for the desk is half done.

**[invoicing](invoicing/.larapilot/backlog.yaml)**: *Reminders for unpaid invoices* is in review with Larapilot. Nothing else can go on until you have looked at it.

**[marketing](marketing/.brief/tasks/001-one-form-plugin.md)**: the forms are in progress since last week.

I would look at the reminders first: ten minutes, and it frees the rest. Then I can finish the list for the desk in \`portal\` on my own.`;

  (globalThis.__PLAYS ??= []).push(
    {
      when: /what is left to do/i,
      play: async (_, { use, result, stream }) => {
        await stream("I'll look at the boards and at Git, project by project.");
        for (const [i, site] of ["portal", "invoicing", "marketing", "crm"].entries()) {
          use(`l${i}`, "Read", { file_path: at(site, ".brief/README.md") });
          result(`l${i}`, "…");
        }
        use("l9", "Bash", { command: "git -C /Users/dev/Sites/portal status --short", description: "See what is not committed in portal" });
        await wait(300);
        result("l9", " M app/Actions/BookClass.php\n M config/gym.php\n");
        await stream(LEFT);
      },
    },
    {
      when: /footer/i,
      play: async (_, { use, result, stream }) => {
        const { write } = globalThis.__FILES;
        await stream("`crm` has the better one. I'll make it a component and use it in both.");
        for (const site of ["crm", "portal"]) {
          const text = "@props(['company'])\n<p class=\"footer\">{{ $company->name }}, {{ $company->address }}</p>\n";
          use(`f-${site}`, "Write", { file_path: at(site, VIEW), content: text });
          write(site, VIEW, text);
          await wait(200);
          result(`f-${site}`, "The file has been written.");
        }
        use("f9", "mcp__cipi__list_mails", {});
        await wait(200);
        result("f9", "2 mails");
        await stream("Both projects use the same footer now. I sent a test mail from each: they are in the mail catcher.");
      },
    },
  );

  // What site.js answers for one project, which gives it to `take`.
  const theirs = {};
  globalThis.__MANY = {
    site_keep: (a) => (a.site === AGENT ? JSON.stringify(Object.fromEntries(SITES.map((s) => [s, theirs.site_keep({ site: s })]))) : theirs.site_keep(a)),
    site_keep_changes: (a) => (a.site === AGENT ? Object.entries(JSON.parse(a.moment)).flatMap(([s, moment]) => theirs.site_keep_changes({ site: s, moment }).map((c) => ({ ...c, path: `${s}/${c.path}` }))) : theirs.site_keep_changes(a)),
    site_keep_file: (a) => {
      if (a.site !== AGENT) return theirs.site_keep_file(a);
      const [site, ...path] = a.path.split("/");
      return theirs.site_keep_file({ site, moment: JSON.parse(a.moment)[site], path: path.join("/") });
    },
    site_keep_restore: (a) => {
      if (a.site !== AGENT) return theirs.site_keep_restore(a);
      for (const path of a.paths) {
        const [site, ...rest] = path.split("/");
        theirs.site_keep_restore({ site, moment: JSON.parse(a.moment)[site], paths: [rest.join("/")] });
      }
    },
    take: (all) => Object.assign(theirs, all),
  };
})();
