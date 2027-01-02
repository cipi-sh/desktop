/*
 * Fixtures for Docs: see ../mock.js. The pages are among the files of
 * ./site.js. `__SHOT.docs: "none"` starts without any.
 */
(() => {
  const NOW = new Date(2026, 10, 27, 11, 3, 20).getTime();
  const [HOUR, DAY] = [3_600_000, 86_400_000];
  const shot = globalThis.__SHOT || {};
  const none = (shot.docs || new URLSearchParams(location.search).get("docs")) === "none";

  const PORTAL = {
    ".docs/AGENTS.md": "<!-- Written by Cipi for desktop, cipi-docs:1. -->\n",
    ".docs/.order": "set-up\nbookings\nmail\nonline\ndecisions\n",
    ".docs/README.md": `# The gym portal

People book their classes here, and the desk sees who is coming. It takes the place of the paper sheets and of the phone.

## Start here

- [Set it up](set-up.md) on your computer: ten minutes
- [How bookings work](bookings.md), the part that changes most
- [Put it online](online.md)

## The parts

| Part | Where | Who knows it |
| --- | --- | --- |
| Bookings | \`app/Actions\` | Sara |
| Mail | \`app/Notifications\` | Marco |
| The page of the desk | \`resources/views/desk\` | Sara |

> [!NOTE]
> The timetable comes from a spreadsheet, every quarter. See [The timetable](bookings/timetable.md).
`,
    ".docs/set-up.md": `# Set it up

From an empty computer to the site open in the browser.

## What you need

- Cipi for desktop, with PHP 8.5
- Access to the repository

## Steps

\`\`\`bash
git clone git@github.com:acme/portal.git
cd portal
composer install && npm ci
php artisan migrate --seed
\`\`\`

Then open **Set up** in the page of the site: it makes the database and writes the \`.env\`.

- [x] The home page shows this week
- [ ] \`php artisan test\` is green
`,
    ".docs/bookings.md": `# How bookings work

A member books a place in a class. There are never more bookings than places, even when two people tap at the same moment.

\`\`\`mermaid
flowchart TD
  member(["Member"]):::blue --> book["Book a class"]
  book --> free{"A place left?"}
  free -->|yes| saved[("Booking")]:::lime
  free -->|no| wait["Waiting list"]:::amber
  saved --> mail["Mail with the calendar"]
  wait -.->|a place is free| book
\`\`\`

## Two people, one place

\`BookClass\` locks the row of the class before it counts. Who comes second gets the waiting list, not an error.

\`\`\`php
DB::transaction(function () use ($class, $member) {
    $class = GymClass::query()->lockForUpdate()->find($class->id);

    return $class->hasRoom()
        ? $class->bookings()->create(['member_id' => $member->id])
        : WaitingList::join($class, $member);
});
\`\`\`

The code is in \`app/Actions/BookClass.php\`.

> [!WARNING]
> Never make a \`Booking\` from somewhere else: the lock is only here.

## The rules

- No more than three bookings at a time, set in \`config/gym.php\`
- A class can be cancelled until two hours before
- The desk can go past both

See also [The timetable](bookings/timetable.md) and [The mail we send](mail.md#reminders).
`,
    ".docs/bookings/timetable.md": "# The timetable\n\nThe gym sends a spreadsheet every quarter. `php artisan timetable:import` reads it.\n\n## When the import fails\n\nThe columns are checked by name. A new column is ignored, a missing one stops everything and says which.\n",
    ".docs/bookings/waiting-list.md": "# The waiting list\n\nWho is first is told first, and has two hours to take the place. Then it goes to the next one.\n\nBack to [How bookings work](../bookings.md).\n",
    ".docs/mail.md": "# The mail we send\n\nEvery mail is a notification in `app/Notifications`, sent by a queue.\n\n## Reminders\n\n`app/Jobs/RemindMembers.php` runs at 18:00 and writes to who has booked for tomorrow.\n",
    ".docs/online.md": "# Put it online\n\nA push on `main` goes online by itself, with [Cipi](https://cipi.sh). The steps are in `cipi.yml`.\n\n## Going back\n\n`cipi rollback` brings back the version before. The database stays as it is.\n",
    ".docs/decisions.md": "# Decisions\n\nWhat was chosen, and why. The last one first.\n",
    ".docs/decisions/links-instead-of-passwords.md": "# Links instead of passwords\n\n**Decided on 2026-10-02.**\n\nNobody remembers a password for the gym. A link by mail, good for an hour.\n",
    ".docs/decisions/no-app.md": "# No app in the stores\n\n**Decided on 2026-09-18.**\n\nA page on the phone is enough for three taps, and costs nothing to update.\n",
    "docs/api.md": "# API for the door\n\nThe door of the gym asks `GET /api/door/{card}` and opens when it gets `200`.\n",
  };
  const OTHERS = {
    marketing: {
      ".docs/AGENTS.md": "<!-- Written by Cipi for desktop, cipi-docs:1. -->\n",
      ".docs/README.md": "# The marketing site\n\nWordPress with our own theme. The pages are written by the marketing team: here is what they should not have to ask.\n\n- [Make a landing page](landing-page.md)\n",
      ".docs/landing-page.md": "# Make a landing page\n\n1. Copy the page *Template*\n2. Change the address\n3. Ask for a look before you publish\n",
    },
    invoicing: {
      ".docs/AGENTS.md": "<!-- Written by Cipi for desktop, cipi-docs:1. -->\n",
      ".docs/README.md": "# Invoicing\n\nInvoices, reminders and credit notes. What has to be built is in Larapilot; how it works is here.\n\n- [Numbers of the invoices](numbers.md)\n",
      ".docs/numbers.md": "# Numbers of the invoices\n\nOne series for each year, without holes. `app/Services/Numbering.php` takes the next one inside the transaction.\n",
      ".larapilot/docs/PRD.md": "# Product requirements\n\nInvoices that send themselves.\n",
      ".larapilot/docs/handbook/README.md": "# Handbook\n\nKept by `/larapilot-project-docs`.\n",
      ".larapilot/docs/devs/invoices.md": "# Invoices\n\nHow an invoice is numbered, rendered and sent.\n",
      ".larapilot/client-materials/docs.md": "# The docs of this project\n",
    },
  };
  const seeds = (globalThis.__DOCS = { portal: PORTAL, ...OTHERS });
  if (none) for (const s of Object.keys(seeds)) for (const p of Object.keys(seeds[s])) if (p.startsWith(".docs/")) delete seeds[s][p];

  const AGE = { "bookings.md": 9 * DAY, "timetable.md": 2 * HOUR, "mail.md": 21 * DAY, "set-up.md": 30 * DAY, "README.md": 4 * DAY };
  const filled = new Set();
  const was = new Map();
  const files = (site) => {
    const all = globalThis.__FILES.filesOf(site);
    if (!filled.has(site)) {
      filled.add(site);
      for (const [path, body] of Object.entries(seeds[site] ?? {})) {
        if (!all.has(path) || path.startsWith(".larapilot/docs/")) globalThis.__FILES.write(site, path, body);
        if (path.startsWith(".docs/") && !path.endsWith("timetable.md")) was.set(`${site}:${path}`, body);
      }
    }
    return all;
  };
  const same = (site, path, f) => (seeds[site]?.[path] ?? null) === f.body;
  const pieces = (site, folder) => [...files(site)].filter(([p]) => p.startsWith(folder) && !p.split("/").slice(folder.split("/").length - 1).some((s) => s.startsWith(".")))
    .map(([p, f]) => ({ path: p.slice(folder.length), size: f.bytes?.length ?? f.body.length, changed: same(site, p, f) ? NOW - (AGE[p.split("/").pop()] ?? 12 * DAY) : NOW + f.body.length, text: p.endsWith(".md") ? f.body : null }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
  const changedOf = (site) => {
    const all = files(site);
    const ours = (p) => (p.startsWith(".docs/") && !p.endsWith(".gitkeep")) || p === "AGENTS.md" || p === "CLAUDE.md";
    const mine = [...was.keys()].filter((k) => k.startsWith(`${site}:`)).map((k) => k.slice(site.length + 1));
    return [
      ...[...all].filter(([p]) => ours(p)).flatMap(([p, f]) => (was.has(`${site}:${p}`) ? (was.get(`${site}:${p}`) === f.body ? [] : [{ path: p, what: "changed" }]) : [{ path: p, what: "new" }])),
      ...mine.filter((p) => ours(p) && !all.has(p)).map((p) => ({ path: p, what: "removed" })),
    ].sort((a, b) => (a.path < b.path ? -1 : 1));
  };
  const COMMITS = [
    { hash: "4be1c9a", when: NOW - 9 * DAY, who: "Sara Conti", subject: "Bookings: who comes second gets the waiting list" },
    { hash: "91d20fe", when: NOW - 24 * DAY, who: "Marco Villa", subject: "Docs: how bookings work" },
  ];
  const gitOf = (site) => {
    const changed = changedOf(site);
    const open = new Set(changed.map((c) => c.path));
    const last = Object.fromEntries(pieces(site, ".docs/").filter((p) => was.has(`${site}:.docs/${p.path}`)).map((p) => [p.path, { ...COMMITS[p.path === "bookings.md" ? 0 : 1], path: `.docs/${p.path}` }]));
    const behind = site !== "portal" ? {} : Object.fromEntries(Object.entries({
      "bookings.md": [{ path: "app/Actions/BookClass.php", when: NOW - 2 * DAY, gone: false }, { path: "config/gym.php", when: NOW - 2 * DAY, gone: false }],
      "mail.md": [{ path: "app/Jobs/RemindMembers.php", when: NOW - 5 * DAY, gone: true }],
    }).filter(([p]) => !open.has(`.docs/${p}`)));
    return { ignored: false, branch: "main", changed, last, behind };
  };

  (globalThis.__PLAYS ??= []).push({
    when: /Bring `\.docs\/([^`]+)` up to date/,
    play: async (match, { site, root, use, result, stream }) => {
      const path = `.docs/${match[1]}`;
      const before = files(site).get(path)?.body ?? "";
      await stream("I'll look at what changed in the code since the page was written.");
      use("d1", "Bash", { command: `git log --oneline -3 -- ${path}`, description: "Find the last commit of the page" });
      await new Promise((done) => setTimeout(done, 250));
      result("d1", "4be1c9a Bookings: who comes second gets the waiting list\n");
      use("d2", "Read", { file_path: `${root}/config/gym.php` });
      result("d2", "…");
      const [old, now] = ["- No more than three bookings at a time, set in `config/gym.php`", "- No more than three classes still to come, set in `config/gym.php`. Past ones do not count"];
      use("d3", "Edit", { file_path: `${root}/${path}`, old_string: old, new_string: now });
      globalThis.__FILES.write(site, path, before.replace(old, now));
      result("d3", "The file has been updated.");
      await stream("One thing was not true any more: only the bookings **still to come** count towards the three. The rest of the page is right.");
    },
  });

  const noFail = (run) => { try { return run(); } catch { return null; } };
  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    docs_read: ({ sites }) => sites.map((site) => {
      const all = files(site);
      const pages = pieces(site, ".docs/");
      const flow = ["larapilot", "partitura"].find((k) => all.has(`.${k}/config.yaml`)) ?? null;
      const orders = Object.fromEntries([...all].filter(([p]) => /^\.docs\/(.*\/)?\.order$/.test(p)).map(([p, f]) => [p.slice(6).replace(/\/?\.order$/, ""), f.body.split("\n").map((l) => l.trim()).filter(Boolean)]));
      return { site, there: pages.length > 0, pages, orders, flow, flow_told: !!flow && all.has(`.${flow}/client-materials/docs.md`) };
    }),
    docs_beside: ({ site }) => {
      files(site);
      const readme = files(site).get("README.md");
      return [...(readme ? [{ path: "README.md", size: readme.body.length, changed: NOW - 90 * DAY, text: readme.body }] : []), ...["docs/", ".larapilot/docs/", ".partitura/docs/"].flatMap((f) => pieces(site, f).filter((p) => p.text !== null).map((p) => ({ ...p, path: f + p.path })))];
    },
    docs_git: ({ sites }) => Object.fromEntries(sites.map((s) => [s, noFail(() => gitOf(s))]).filter(([, g]) => g)),
    docs_history: ({ page }) => (page.endsWith("timetable.md") ? [] : COMMITS.slice(page === "bookings.md" ? 0 : 1).map((c) => ({ ...c, path: `.docs/${page}` }))),
    docs_version: ({ site, hash, path }) => {
      const now = files(site).get(path)?.body ?? "";
      return hash === "4be1c9a" ? (was.get(`${site}:${path}`) ?? now) : now.replace(/\n## Two people[\s\S]*?(?=\n## The rules)/, "").replace(/\n- The desk can go past both/, "");
    },
    docs_commit: ({ site, paths }) => {
      for (const p of paths) {
        const f = files(site).get(p);
        if (f) was.set(`${site}:${p}`, f.body);
        else was.delete(`${site}:${p}`);
      }
    },
    docs_take: ({ site, paths }) => paths.map((p) => {
      const to = `files/${p.split("/").pop()}`;
      globalThis.__FILES.write(site, `.docs/${to}`, "x");
      return to;
    }),
  };
})();
