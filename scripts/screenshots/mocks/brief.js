/*
 * Fixtures for Brief and Tasks: see ../mock.js. The files are among those of
 * site.js, which takes `__SEEDS`; what the assistant does when it is given a
 * task, or asked for some, is in `__PLAYS`. `__SHOT.briefs: "none"` starts
 * without any.
 */
(() => {
  const shot = globalThis.__SHOT || {};
  const none = (shot.briefs || new URLSearchParams(location.search).get("briefs")) === "none";
  const NOW = new Date(2026, 10, 27, 11, 3, 20).getTime();
  const [HOUR, DAY] = [3_600_000, 86_400_000];

  const task = (status, order, title, { text = "", from = [], checks = [], rest = "", finished } = {}) => `---
status: ${status}
order: ${order}
${from.length ? `from: [${from.join(", ")}]\n` : ""}${finished ? `finished: ${finished}\n` : ""}---

# ${title}
${text ? `\n${text}\n` : ""}${checks.length ? `\n## Done when\n\n${checks.map((c) => `- [${c.startsWith("x ") ? "x" : " "}] ${c.replace(/^x /, "")}`).join("\n")}\n` : ""}${rest ? `\n${rest}\n` : ""}`;

  const s = (id, kind, x, y, w, h, text, colour = "plain") => ({ id, kind, x, y, w, h, text, colour });
  const e = (id, from, to, text = "", more = {}) => ({ id, from, to, text, dashed: false, heads: "end", ...more });
  const BOOKING = {
    version: 1,
    shapes: [
      s("n1", "area", 210, 120, 620, 320, "The portal"),
      s("n2", "person", 0, 190, 150, 48, "Member"), s("n3", "person", 0, 350, 150, 48, "Front desk"),
      s("n4", "screen", 250, 170, 180, 90, "Classes of the week", "blue"), s("n5", "screen", 250, 325, 180, 90, "Who is coming", "blue"),
      s("n6", "decision", 500, 163, 150, 104, "Is there a place?", "amber"), s("n7", "database", 690, 325, 120, 90, "Bookings", "lime"),
      s("n8", "box", 690, 183, 120, 64, "Waiting list"), s("n9", "box", 880, 338, 150, 64, "Reminder at 18:00", "violet"),
      s("n10", "note", 880, 150, 190, 84, "One message only, by email. Text messages later."),
    ],
    arrows: [e("e1", "n2", "n4"), e("e2", "n3", "n5"), e("e3", "n4", "n6", "books"), e("e4", "n6", "n7", "yes"), e("e5", "n6", "n8", "no"), e("e6", "n7", "n5", "", { heads: "both" }), e("e7", "n7", "n9"), e("e8", "n9", "n10", "", { dashed: true, heads: "none" })],
    strokes: [],
  };
  const WORDS = `flowchart LR
  subgraph n1["The portal"]
    n4[["Classes of the week"]]:::blue
    n5[["Who is coming"]]:::blue
    n6{"Is there a place?"}:::amber
    n7[("Bookings")]:::lime
    n8["Waiting list"]
  end
  n2(["Member"])
  n3(["Front desk"])
  n9["Reminder at 18:00"]:::violet
  n10>"One message only, by email. Text messages later."]:::amber
  n2 --> n4
  n3 --> n5
  n4 -->|"books"| n6
  n6 -->|"yes"| n7
  n6 -->|"no"| n8
  n7 <--> n5
  n7 --> n9
  n9 -.- n10`;
  BOOKING.shapes[9].colour = "amber";

  const PORTAL = {
    ".brief/README.md": "<!-- Written by Cipi for desktop, cipi-brief:1. -->\n",
    ".brief/BRIEF.md": `# Bookings for the gym

## What it is

A page where members book their classes in three taps, and the front desk sees who is coming.

## Who it is for

Members, on their phone, often on the way to work. Whoever is at the desk, on the computer they have today.

Now they call, and the desk writes on a sheet of paper. On Mondays nobody can get through.

## What it must do

- Show the classes of the week and how many places are left
- Book and cancel without calling
- Put who comes too late on a waiting list, and tell them when a place is free
- Remind people the evening before

## What it must not do

- Payments: they stay at the desk
- An app for the stores

## How we know it works

Half of the bookings are made on the page within two months, and the Monday queue is gone.
`,
    ".brief/notes/2026-11-27-what-if-the-trainer-is-ill.md": "# What if the trainer is ill?\n\nEveryone who booked has to know at once, not the evening before. One button for the desk: *cancel the class*, and a line that says why.\n",
    ".brief/notes/2026-11-25-three-classes-at-most.md": "# Three classes at most\n\nNobody may hold more than three bookings at a time. Otherwise the same ten people take the whole week on Sunday night.\n\n- Counted on classes that are still to come\n- The desk can go past it\n",
    ".brief/notes/2026-11-24-call-with-giulia-at-the-desk.md": "# Call with Giulia, at the desk\n\n- On paper she writes the name and nothing else\n- Who does not come three times gets a call\n- She prints the list at 8 and keeps it by the phone\n\nShe would like the list on a screen, as long as it updates by itself.\n",
    ".brief/drawings/how-a-booking-works.md": `# How a booking works\n\n\`\`\`mermaid\n${WORDS}\n\`\`\`\n`,
    ".brief/drawings/how-a-booking-works.json": JSON.stringify(BOOKING),
    ".brief/drawings/what-the-desk-sees.md": "# What the desk sees\n\n```mermaid\nflowchart TD\n  today[[\"Today\"]]:::blue --> class[[\"One class\"]]:::blue\n  class --> came[\"Mark who came\"]:::lime\n  class --> cancel[\"Cancel the class\"]:::red\n  cancel --> mail[\"Tell everyone\"]\n```\n",
    ".brief/documents/Timetable winter 2026.xlsx": "x".repeat(18_400),
    ".brief/documents/Offer signed.pdf": "x".repeat(241_000),
    ".brief/documents/The sheet on the desk.jpg": "x".repeat(1_320_000),
    ".brief/tasks/001-classes-and-places.md": task("done", 10, "Classes of the week, with the places left", { finished: "2026-11-25", checks: ["x The page shows seven days", "x A full class says so"] }),
    ".brief/tasks/002-sign-in-with-a-link.md": task("done", 20, "Sign in with a link by email", { finished: "2026-11-25", checks: ["x No password anywhere", "x The link works once, for an hour"] }),
    ".brief/tasks/003-book-a-class.md": task("done", 30, "Book and cancel a class", { finished: "2026-11-26", checks: ["x Booking takes three taps", "x Cancelling frees the place", "x Two people cannot take the last place"] }),
    ".brief/tasks/004-three-at-most.md": task("review", 40, "No more than three bookings at a time", {
      text: "The same ten people take the whole week on Sunday night.", from: ["notes/2026-11-25-three-classes-at-most.md"],
      checks: ["x A fourth booking is refused, and says why", "x Classes of the past do not count", "x The desk can go past it"],
      rest: "## What was done\n\nA check in `BookClass`, and a switch for the desk. The number is in `config/gym.php`.\n\nHave a look at the words of the message: *You hold three bookings already. Cancel one to book this.*",
    }),
    ".brief/tasks/005-list-for-the-desk.md": task("doing", 50, "Who is coming, for the desk", { text: "It takes the place of the printed list: it has to update by itself.", from: ["BRIEF.md", "notes/2026-11-24-call-with-giulia-at-the-desk.md"], checks: ["x The next class is open when the page is", "A new booking shows within ten seconds", "It can still be printed"] }),
    ".brief/tasks/006-waiting-list.md": task("backlog", 60, "Waiting list, and a message when a place is free", { text: "Who comes too late should not have to look again every hour.", from: ["BRIEF.md", "drawings/how-a-booking-works.md"], checks: ["Who is first on the list is told first", "The place is kept for two hours", "Then it goes to the next one"] }),
    ".brief/tasks/007-remind-the-evening-before.md": task("backlog", 70, "Remind people the evening before, at 18:00", { from: ["BRIEF.md"], checks: ["Who booked for tomorrow gets one mail", "Who cancels before 18:00 gets none"] }),
    ".brief/tasks/008-cancel-a-class.md": task("backlog", 80, "Cancel a class and tell everyone at once", { from: ["notes/2026-11-27-what-if-the-trainer-is-ill.md"], checks: ["One button, and a line that says why", "Everyone who booked gets a mail within a minute"] }),
    ".brief/tasks/009-privacy-page.md": task("backlog", 90, "Ask the gym for the privacy text"),
  };
  const STORY = (code, title, status, priority = "P2", acs = []) => `  - code: ${code}\n    title: ${title}\n    status: ${status}\n    priority: ${priority}\n    body: |\n      As someone at the office I want this so that invoices go out the same day.\n\n      ### Acceptance criteria\n${acs.map((a, i) => `      - [ ] **AC-${i + 1}**: ${a}`).join("\n")}\n`;
  const SEEDS = {
    portal: PORTAL,
    marketing: {
      ".brief/README.md": "<!-- Written by Cipi for desktop, cipi-brief:1. -->\n",
      ".brief/BRIEF.md": "# A faster marketing site\n\n## What it is\n\nThe same site, with half of the plugins and pages that open in a second.\n",
      ".brief/notes/2026-11-20-which-plugins.md": "# Which plugins can go\n\nThree do the same thing with forms.\n",
      ".brief/tasks/001-one-form-plugin.md": task("doing", 10, "Keep one plugin for the forms", { checks: ["The contact form still sends"] }),
      ".brief/tasks/002-pictures.md": task("backlog", 20, "Lighten the pictures of the home page"),
    },
    invoicing: {
      ".larapilot/config.yaml": "version: 1\n", ".larapilot/docs/PRD.md": "# PRD\n",
      ".larapilot/client-materials/brief.md": "# The brief of this project\n",
      ".larapilot/backlog.yaml": `specs:\n${STORY("US-001", "Send an invoice by email", "DONE", "P0")}${STORY("US-002", "Reminders for unpaid invoices", "REVIEW", "P1", ["a reminder leaves after 15 days", "one that was paid gets none"])}${STORY("US-003", "Credit notes", "IN PROGRESS", "P1")}${STORY("US-004", "Export for the accountant", "PLANNED", "P1", ["one file for each month", "it opens in Excel"])}${STORY("US-005", "Recurring invoices", "TODO")}`,
      ".brief/README.md": "<!-- Written by Cipi for desktop, cipi-brief:1. -->\n",
      ".brief/BRIEF.md": "# Invoices that send themselves\n\n## What it is\n\nInvoices, reminders and credit notes without opening a spreadsheet.\n",
      ".brief/tasks/001-logo.md": task("backlog", 10, "Put the new logo on the PDF"),
    },
    "brief:a-club-for-runners": {
      ".brief/README.md": "<!-- Written by Cipi for desktop, cipi-brief:1. -->\n",
      ".brief/BRIEF.md": "# A club for runners\n\n## What it is\n\nSunday runs in the city: who leads, where from, and who comes. Nothing to install.\n",
      ".brief/notes/2026-11-22-names.md": "# Names\n\nSundays, The long way, Out at eight.\n",
    },
  };
  globalThis.__SEEDS = none ? {} : SEEDS;
  const loose = none ? [] : [{ site: "brief:a-club-for-runners", root: "/Users/dev/Briefs/a-club-for-runners" }];

  const AGE = { "BRIEF.md": 2 * HOUR, "2026-11-27": 40 * 60_000, "2026-11-25": 2 * DAY, "2026-11-24": 3 * DAY, "2026-11-2": 6 * DAY };
  const changed = (site, path, f) => (f.stamp > 1 ? Date.now() + f.stamp : NOW - (Object.entries(AGE).find(([k]) => path.includes(k))?.[1] ?? DAY) - (site === "portal" ? 0 : 3 * DAY));
  const read = (site) => {
    const files = globalThis.__FILES.filesOf(site);
    const flow = ["larapilot", "partitura"].find((k) => files.has(`.${k}/config.yaml`));
    const pieces = [...files].filter(([p]) => p.startsWith(".brief/") && !p.endsWith(".gitkeep"))
      .map(([p, f]) => ({ path: p.slice(7), size: f.bytes?.length ?? f.body.length, changed: changed(site, p, f), text: p.endsWith(".md") ? f.body : null }));
    return {
      site, there: pieces.length > 0 || files.has(".brief/.gitkeep"), pieces: pieces.sort((a, b) => (a.path < b.path ? -1 : 1)),
      flow: flow ? { kind: flow, backlog: files.get(`.${flow}/backlog.yaml`)?.body ?? null, prd: files.has(`.${flow}/docs/PRD.md`), told: files.has(`.${flow}/client-materials/brief.md`) } : null,
    };
  };
  const git = new Map();
  const gitOf = (site) => (site.startsWith("brief:") ? "nowhere" : (git.get(site) ?? "shared"));

  // ── what the assistant does when it is about the brief ──
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  (globalThis.__PLAYS ??= []).push(
    {
      when: /task in `(\.brief\/tasks\/[^`]+)`/,
      play: async ([, path], { site, root, use, result, stream }) => {
        const { filesOf, write } = globalThis.__FILES;
        await stream("I'll read the task, and what it comes from.");
        use("b1", "Read", { file_path: `${root}/${path}` });
        result("b1", "…");
        use("b2", "Edit", { file_path: `${root}/${path}`, old_string: "status: backlog", new_string: "status: doing" });
        result("b2", "The file has been updated.");
        await wait(shot.slow ? 600_000 : 900);
        use("b3", "Bash", { command: "php artisan test", description: "Run the tests" });
        await wait(500);
        result("b3", "  Tests:    41 passed (118 assertions)\n");
        const now = filesOf(site).get(path)?.body;
        if (now) write(site, path, `${now.replace(/status: \w+/, "status: review").replace(/- \[ \]/g, "- [x]").trimEnd()}\n\n## What was done\n\nIt works, and two tests cover it. Have a look at the words of the message.\n`);
        await stream("It is done, and waits for you under **To check**. The tests pass.");
      },
    },
    {
      when: /Write the tasks|Add the tasks that are missing/,
      play: async (_, { site, root, use, result, stream }) => {
        const { filesOf, write } = globalThis.__FILES;
        await stream("I'll read the brief first, then the code.");
        use("c1", "Read", { file_path: `${root}/.brief/BRIEF.md` });
        result("c1", "…");
        const from = [...filesOf(site).keys()].filter((p) => p.startsWith(".brief/tasks/")).length;
        for (const [i, title] of ["A page with the runs of the month", "Say that you are coming", "Tell everyone when a run is moved"].entries()) {
          const path = `.brief/tasks/${String(from + i + 1).padStart(3, "0")}-${title.toLowerCase().replace(/[^a-z]+/g, "-")}.md`;
          use(`c${i + 2}`, "Write", { file_path: `${root}/${path}`, content: title });
          write(site, path, task("backlog", (from + i + 1) * 10, title, { from: ["BRIEF.md"], checks: ["It works on a phone"] }));
          result(`c${i + 2}`, "The file has been written.");
          await wait(200);
        }
        await stream("Three tasks are in the backlog. The page with the runs comes first: the others need it.");
      },
    },
  );

  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    briefs_read: ({ sites }) => sites.map(read),
    briefs_loose: () => loose,
    brief_new: ({ title }) => {
      const name = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const made = { site: `brief:${name}`, root: `/Users/dev/Briefs/${name}` };
      loose.push(made);
      globalThis.__FILES.filesOf(made.site).clear();
      return made;
    },
    brief_give: ({ from, to }) => {
      const files = globalThis.__FILES.filesOf(from);
      for (const [p, f] of files) globalThis.__FILES.filesOf(to).set(p, f);
      loose.splice(loose.findIndex((l) => l.site === from), 1);
    },
    brief_trash: ({ site }) => {
      const files = globalThis.__FILES.filesOf(site);
      for (const p of [...files.keys()]) if (p.startsWith(".brief/")) files.delete(p);
      if (site.startsWith("brief:")) loose.splice(loose.findIndex((l) => l.site === site), 1);
    },
    brief_take: ({ site, paths }) => paths.map((p) => {
      const to = `documents/${p.split("/").pop()}`;
      globalThis.__FILES.write(site, `.brief/${to}`, "x".repeat(4_000));
      return to;
    }),
    brief_git: ({ site }) => gitOf(site),
    brief_git_set: ({ site, private: priv }) => (git.set(site, priv ? "private" : "shared"), gitOf(site)),
  };
})();
