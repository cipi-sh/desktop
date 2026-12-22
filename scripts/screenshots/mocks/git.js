/*
 * Fixtures for the Git area: see ../mock.js. Staging, committing, switching and
 * the like change them, so the area can be tried in a browser. `__SHOT.git`
 * picks a variant: "empty", "missing-git".
 */
(() => {
  const shot = globalThis.__SHOT || {};
  const NOW = Math.floor(new Date(2026, 10, 27, 11, 3, 20).getTime() / 1000);
  const [MINUTE, HOUR, DAY] = [60, 3600, 86400];
  const fail = (code, message) => {
    throw { code, message };
  };
  const hash = (seed) => {
    let a = 2166136261;
    for (const c of seed) a = Math.imul(a ^ c.codePointAt(0), 16777619) >>> 0;
    let out = "";
    while (out.length < 40) {
      a = Math.imul(a ^ (a >>> 13), 1540483477) >>> 0;
      out += a.toString(16).padStart(8, "0");
    }
    return out.slice(0, 40);
  };

  const PEOPLE = {
    alex: ["Alex Rossi", "alex@example.com"],
    sam: ["Sam Okafor", "sam@example.com"],
    noa: ["Noa Lindqvist", "noa@example.com"],
  };
  const commit = (who, ago, subject, more = {}) => ({
    hash: hash(subject), parents: [], author: PEOPLE[who][0], email: PEOPLE[who][1], date: NOW - ago, refs: [], subject, body: "",
    committer: null, ...more,
  });
  const chain = (list) => list.map((c, i) => ({ ...c, parents: c.parents.length ? c.parents : list[i + 1] ? [list[i + 1].hash] : [] }));

  const remote = (name) => ({ name: "origin", url: `git@github.com:acme/${name}.git`, normalized: `github.com/acme/${name}` });

  /* A diff written as text: `@@ 12 class Cart` starts a hunk at line 12. */
  const diffOf = (path, change, text, more = {}) => {
    const hunks = [];
    for (const line of text ? text.replace(/^\n/, "").replace(/\n$/, "").split("\n") : []) {
      const head = /^@@ (\d+)(?:\/(\d+))? ?(.*)$/.exec(line);
      if (head) {
        hunks.push({ old_start: Number(head[1]), new_start: Number(head[2] || head[1]), old_lines: 0, new_lines: 0, heading: head[3], lines: [] });
        continue;
      }
      const hunk = hunks[hunks.length - 1];
      const kind = { "+": "added", "-": "removed" }[line[0]] || "context";
      hunk.lines.push({ kind, text: line.slice(1) });
      if (kind !== "added") hunk.old_lines += 1;
      if (kind !== "removed") hunk.new_lines += 1;
    }
    const count = (kind) => hunks.reduce((n, h) => n + h.lines.filter((l) => l.kind === kind).length, 0);
    return { path, from: null, change, mode: null, binary: false, added: count("added"), removed: count("removed"), hunks, cut: false, digest: hash(path + text), ...more };
  };

  const DIFFS = {};
  const add = (diff) => (DIFFS[diff.path] = diff);
  add(diffOf("app/Services/InvoiceMailer.php", "modified", `
@@ 14 class InvoiceMailer
     public function __construct(
         private readonly Mailer $mailer,
         private readonly InvoiceRenderer $renderer,
+        private readonly Clock $clock,
     ) {}
 
     /**
@@ 31/32 public function send(Invoice $invoice): void
         $invoice->loadMissing('customer', 'lines.product');
 
-        $pdf = $this->renderer->render($invoice);
+        $pdf = $this->renderer->render($invoice, locale: $invoice->customer->locale);
 
         $this->mailer
             ->to($invoice->customer->email)
-            ->send(new InvoiceMail($invoice, $pdf));
+            ->cc($invoice->customer->accounting_email)
+            ->queue(new InvoiceMail($invoice, $pdf));
 
-        $invoice->update(['sent_at' => now()]);
+        // The queue may take a while: the date is the one the customer sees.
+        $invoice->update(['sent_at' => $this->clock->now()]);
     }
 
@@ 58/62 public function remind(Invoice $invoice): void
         if ($invoice->isPaid()) {
             return;
         }
 
-        $this->mailer->to($invoice->customer->email)->send(new ReminderMail($invoice));
+        $this->mailer
+            ->to($invoice->customer->email)
+            ->queue(new ReminderMail($invoice, attempt: $invoice->reminders + 1));
+
+        $invoice->increment('reminders');
     }
 }
`));
  add(diffOf("app/Models/Invoice.php", "modified", `
@@ 22 class Invoice extends Model
     protected $casts = [
         'due_at' => 'date',
         'sent_at' => 'datetime',
+        'reminders' => 'integer',
         'total' => MoneyCast::class,
     ];
 
@@ 47/48 public function scopeOverdue(Builder $query): void
-        $query->where('due_at', '<', now())->whereNull('paid_at');
+        $query->whereNull('paid_at')->whereDate('due_at', '<', today());
`));
  add(diffOf("database/migrations/2026_11_27_090312_add_reminders_to_invoices_table.php", "added", `
@@ 0/1
+<?php
+
+use Illuminate\\Database\\Migrations\\Migration;
+use Illuminate\\Database\\Schema\\Blueprint;
+use Illuminate\\Support\\Facades\\Schema;
+
+return new class extends Migration
+{
+    public function up(): void
+    {
+        Schema::table('invoices', function (Blueprint $table) {
+            $table->unsignedTinyInteger('reminders')->default(0)->after('sent_at');
+        });
+    }
+};
`));
  add(diffOf("resources/views/mail/invoice.blade.php", "modified", `
@@ 8 
 <x-mail::message>
 # {{ __('Invoice :number', ['number' => $invoice->number]) }}
 
-Dear {{ $invoice->customer->name }},
+{{ __('Dear :name,', ['name' => $invoice->customer->name]) }}
 
 <x-mail::button :url="$url">
`));
  add(diffOf("tests/Feature/InvoiceMailerTest.php", "untracked", `
@@ 0/1
+<?php
+
+it('queues the invoice in the language of the customer', function () {
+    Mail::fake();
+    $invoice = Invoice::factory()->for(Customer::factory()->italian())->create();
+
+    app(InvoiceMailer::class)->send($invoice);
+
+    Mail::assertQueued(InvoiceMail::class, fn ($mail) => $mail->locale === 'it');
+});
`));
  add(diffOf("app/Services/InvoicePdf.php", "deleted", `
@@ 1/0
-<?php
-
-namespace App\\Services;
-
-/** @deprecated Use InvoiceRenderer */
-class InvoicePdf extends InvoiceRenderer {}
`));
  add(diffOf("public/img/logo-invoice.png", "modified", "", { binary: true, hunks: [], added: 0, removed: 0 }));
  add(diffOf("app/Cart/Totals.php", "modified", `
@@ 18 class Totals
     public function total(): Money
     {
-        return $this->subtotal()->add($this->tax());
+        return $this->subtotal()->subtract($this->discount())->add($this->tax());
     }
`));

  const work = (path, staged, unstaged, more = {}) => ({ path, from: null, staged, unstaged, conflict: null, submodule: false, ...more });
  const status = (more) => ({
    branch: "main", head: hash("head"), upstream: "origin/main", upstream_gone: false, ahead: 0, behind: 0, stashes: 0, files: [], more: false, ...more,
  });

  const CRM_LOG = chain([
    commit("alex", 2 * HOUR, "Send invoices in the language of the customer", {
      body: "The renderer takes a locale now. Mails that go out by cron had always used the one of the application.\n\nCloses #412",
      refs: [{ kind: "branch", name: "feature/reminders", current: true }],
    }),
    commit("alex", 4 * HOUR, "Add a clock, so that tests can say what time it is"),
    commit("noa", 23 * HOUR, "Show unpaid invoices first", { refs: [{ kind: "remote", name: "origin/feature/reminders", current: false }] }),
    commit("sam", 25 * HOUR, "Merge pull request #408 from acme/fix/overdue", {
      refs: [{ kind: "branch", name: "main", current: false }, { kind: "remote", name: "origin/main", current: false }],
      parents: [hash("Do not remind about invoices that are paid"), hash("Count an invoice as overdue from the day after")],
    }),
    commit("sam", 26 * HOUR, "Do not remind about invoices that are paid"),
    commit("noa", 27 * HOUR, "Count an invoice as overdue from the day after"),
    commit("alex", 2 * DAY + HOUR, "Update Laravel to 13.4", { refs: [{ kind: "tag", name: "v4.8.0", current: false }] }),
    commit("noa", 2 * DAY + 3 * HOUR, "Rename the invoice filters after what they show"),
    commit("alex", 5 * DAY, "Import customers from a CSV file", { body: "Up to 50 000 rows, in chunks of 500 on the queue." }),
    commit("sam", 6 * DAY, "Keep the sort order when a page is reloaded"),
    commit("noa", 8 * DAY, "Use the new table component for customers"),
    commit("alex", 9 * DAY, "Remove the old PDF library"),
    commit("sam", 12 * DAY, "Cache the totals of the dashboard for a minute"),
    commit("noa", 13 * DAY, "Fix the date of credit notes"),
    commit("alex", 15 * DAY, "Set up the nightly export"),
  ]);

  const repos = {
    crm: {
      sites: ["crm"], default: "main", log: CRM_LOG, unpushed: 2,
      status: status({
        branch: "feature/reminders", upstream: "origin/feature/reminders", ahead: 2, stashes: 2, head: CRM_LOG[0].hash,
        files: [
          work("app/Models/Invoice.php", "modified", null),
          work("database/migrations/2026_11_27_090312_add_reminders_to_invoices_table.php", "added", null),
          work("app/Services/InvoiceMailer.php", null, "modified"),
          work("app/Services/InvoicePdf.php", null, "deleted"),
          work("public/img/logo-invoice.png", null, "modified"),
          work("resources/views/mail/invoice.blade.php", null, "modified"),
          work("tests/Feature/InvoiceMailerTest.php", null, "untracked"),
        ],
      }),
    },
    marketing: { sites: ["marketing"], log: chain([commit("noa", 3 * DAY, "Prepare the winter campaign"), commit("sam", 4 * DAY, "Compress the hero images")]) },
    blog: { sites: ["blog"], status: status({ behind: 4 }), log: chain([commit("sam", 5 * HOUR, "Add a reading time to every post")]) },
    "acme-shop": {
      sites: ["acme-shop"],
      log: chain([commit("alex", 50 * MINUTE, "Take the discount off before the tax"), commit("noa", DAY, "Add gift cards")]),
      operation: { kind: "merge", branch: "feature/discounts", other: "origin/main", step: null, message: "Merge branch 'main' into feature/discounts" },
      status: status({
        branch: "feature/discounts", upstream: "origin/feature/discounts", ahead: 1,
        files: [
          work("app/Cart/Cart.php", null, null, { conflict: "both_modified" }),
          work("config/tax.php", null, null, { conflict: "deleted_by_them" }),
          work("app/Cart/Totals.php", "modified", null),
        ],
      }),
    },
    api: { sites: ["api"], status: status({ ahead: 3 }), log: chain([commit("alex", 20 * MINUTE, "Document the webhooks")]), unpushed: 3 },
    docs: { sites: ["docs"], log: chain([commit("noa", 9 * DAY, "Describe the new roles")]) },
    invoicing: { sites: ["invoicing"], root: "/Users/dev/Code/invoicing", remotes: [], status: status({ upstream: null }), log: chain([commit("alex", 30 * DAY, "First version")]) },
    portal: { sites: ["portal"], status: status({ branch: "develop", upstream: "origin/develop" }), log: chain([commit("sam", 2 * DAY, "Let customers change their address")]) },
    "legacy-app": { sites: ["legacy-app"], root: "/Users/dev/Code/legacy-app", trouble: ["untrusted", "This folder belongs to another user of the computer, so Git does not read it until you say it is safe."] },
    dotfiles: { added: true, status: status({ files: [work(".zshrc", null, "modified")] }), log: chain([commit("alex", 40 * DAY, "Alias for artisan")]) },
    "design-tokens": { added: true, log: chain([commit("noa", 11 * DAY, "Darken the neutral scale")]) },
    "old-landing": { added: true, missing: true },
  };
  for (const [name, r] of Object.entries(repos)) {
    r.id = hash(name).slice(0, 16);
    r.root ||= `/Users/dev/${r.sites ? "Sites" : "Code"}/${name}`;
    r.name = name;
    r.status ||= status({});
    r.log ||= [];
    r.remotes ||= [remote(name)];
    r.operation ||= null;
    if (r.log[0] && r.name !== "crm") {
      r.status.head = r.log[0].hash;
      r.log[0].refs = [{ kind: "branch", name: r.status.branch, current: true }];
    }
  }
  const at = (id) => Object.values(repos).find((r) => r.id === id) || fail("unknown_repository", "This repository is not in the list any more.");

  const branch = (name, who, ago, subject, more = {}) => ({
    name, remote: null, head: hash(subject), upstream: `origin/${name}`, gone: false, ahead: 0, behind: 0, date: NOW - ago, author: PEOPLE[who][0],
    subject, current: false, elsewhere: null, merged: false, ...more,
  });
  const branchesOf = (r) => {
    const last = r.log[0];
    if (r.name !== "crm") {
      return [branch(r.status.branch, "alex", NOW - last.date, last.subject, { current: true, head: last.hash, upstream: r.status.upstream, ahead: r.status.ahead, behind: r.status.behind })];
    }
    r.branches ||= [
      branch("feature/reminders", "alex", 2 * HOUR, CRM_LOG[0].subject, { head: CRM_LOG[0].hash, ahead: 2 }),
      branch("main", "sam", 25 * HOUR, CRM_LOG[3].subject, { head: CRM_LOG[3].hash }),
      branch("feature/csv-import", "alex", 5 * DAY, CRM_LOG[8].subject, { merged: true, gone: true }),
      branch("fix/sort-order", "sam", 6 * DAY, CRM_LOG[9].subject, { merged: true }),
      branch("spike/vue-tables", "noa", 21 * DAY, "Try the table without a library", { upstream: null }),
      branch("origin/feature/reminders", "noa", 23 * HOUR, CRM_LOG[2].subject, { remote: "origin", upstream: null, head: CRM_LOG[2].hash }),
      branch("origin/main", "sam", 25 * HOUR, CRM_LOG[3].subject, { remote: "origin", upstream: null, head: CRM_LOG[3].hash }),
      branch("origin/fix/sort-order", "sam", 6 * DAY, CRM_LOG[9].subject, { remote: "origin", upstream: null }),
      branch("origin/feature/two-factor", "noa", 3 * HOUR, "Ask for the code after the password", { remote: "origin", upstream: null }),
      branch("origin/feature/credit-notes", "sam", 4 * DAY, "Number credit notes on their own", { remote: "origin", upstream: null }),
      branch("origin/staging", "sam", 2 * DAY, "Merge branch 'main' into staging", { remote: "origin", upstream: null }),
    ];
    return r.branches.map((b) => ({ ...b, current: b.name === r.status.branch }));
  };

  let stashes = [
    { index: 0, hash: hash("stash-1"), date: NOW - 3 * HOUR, branch: "feature/reminders", message: "Half of the reminder settings" },
    { index: 1, hash: hash("stash-2"), date: NOW - 4 * DAY, branch: "main", message: "" },
  ];
  const fileOf = (path) => {
    const { from, change, added, removed, binary } = DIFFS[path];
    return { path, from, change: change === "untracked" ? "added" : change, added, removed, binary };
  };
  const filesOf = (subject) => {
    if (subject.startsWith("Send invoices")) return ["app/Services/InvoiceMailer.php", "resources/views/mail/invoice.blade.php", "tests/Feature/InvoiceMailerTest.php"].map(fileOf);
    if (subject.startsWith("Merge ")) return [];
    if (subject.startsWith("Remove")) return ["app/Services/InvoicePdf.php", "public/img/logo-invoice.png"].map(fileOf);
    return ["app/Models/Invoice.php"].map(fileOf);
  };

  const sync = (r) => {
    r.status = { ...r.status, files: r.status.files.filter((f) => f.staged || f.unstaged || f.conflict) };
  };
  const setFiles = (r, paths, change) => {
    r.status.files = r.status.files.map((f) => (!paths || paths.includes(f.path)) && !f.conflict ? { ...f, ...change(f) } : f);
    sync(r);
  };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const ACT = {
    stage: (r, a) => (setFiles(r, a.paths, (f) => ({ staged: f.unstaged ? (f.unstaged === "untracked" ? "added" : f.unstaged) : f.staged, unstaged: null })), "Staged"),
    unstage: (r, a) => (setFiles(r, a.paths, (f) => ({ unstaged: f.staged === "added" ? "untracked" : f.staged || f.unstaged, staged: null })), "Unstaged"),
    stage_all: (r) => ACT.stage(r, {}),
    unstage_all: (r) => ACT.unstage(r, {}),
    discard: (r, a) => (setFiles(r, a.paths, () => ({ unstaged: null })), a.paths.length === 1 ? "Changes discarded" : `Changes of ${a.paths.length} files discarded`),
    pick: (r, a) => ACT[a.pick](r, a),
    commit: (r, a) => {
      if (a.message.includes("secret") && !a.anyway) fail("secret", "config/services.php holds what looks like a Stripe secret key (line 14). Once pushed, a key counts as leaked and has to be replaced.");
      setFiles(r, null, () => ({ staged: null }));
      const [subject, ...body] = a.message.split("\n\n");
      if (a.amend) r.log = r.log.slice(1);
      r.log = [commit("alex", 0, subject, { body: body.join("\n\n"), parents: r.log[0] ? [r.log[0].hash] : [], refs: r.log[0]?.refs || [] }), ...r.log.map((c) => ({ ...c, refs: c.refs.filter((x) => !x.current) }))];
      r.unpushed = (r.unpushed || 0) + (a.amend ? 0 : 1);
      r.status = { ...r.status, head: r.log[0].hash, ahead: r.status.ahead + (a.amend ? 0 : 1) };
      return `Committed ${r.log[0].hash.slice(0, 7)}`;
    },
    undo: (r) => ((r.log = r.log.slice(1)), (r.unpushed -= 1), (r.status = { ...r.status, head: r.log[0].hash, ahead: r.status.ahead - 1 }), "The commit is undone. Its changes are staged."),
    switch: (r, a) => {
      if (a.branch === "main" && r.status.files.length && !a.stash) fail("in_the_way", "Your changes to app/Services/InvoiceMailer.php would be overwritten by the switch to main. Commit them, or stash them and bring them back later.");
      const name = a.branch.replace(/^origin\//, "");
      r.status = { ...r.status, branch: name, upstream: `origin/${name}`, ahead: 0, behind: 0, files: a.stash ? [] : r.status.files };
      return `On ${name} now`;
    },
    create_branch: (r, a) => {
      r.branches = [branch(a.name, "alex", 0, r.log[0].subject, { upstream: null }), ...branchesOf(r)];
      if (a.switch) r.status = { ...r.status, branch: a.name, upstream: null, ahead: 0, behind: 0 };
      return a.switch ? `Created ${a.name}, and switched to it` : `Created ${a.name}`;
    },
    rename_branch: (r, a) => ((r.branches = branchesOf(r).map((b) => (b.name === a.from ? { ...b, name: a.to } : b))), `Renamed to ${a.to}`),
    delete_branch: (r, a) => {
      const found = branchesOf(r).find((b) => b.name === a.name);
      if (!found.merged && !a.force) fail("not_merged", `${a.name} has commits that are on no other branch. Deleting it loses them.`);
      r.branches = branchesOf(r).filter((b) => b.name !== a.name);
      return `Deleted ${a.name}`;
    },
    delete_remote_branch: (r, a) => ((r.branches = branchesOf(r).filter((b) => b.name !== a.name)), `Deleted ${a.name}`),
    fetch: () => "Nothing new",
    pull: (r) => ((r.status = { ...r.status, behind: 0 }), "Pulled the new commits"),
    push: (r) => {
      if (r.name === "api") fail("credentials", "github.com did not accept your credentials. Sign in once from a terminal (for GitHub: gh auth login), or add your SSH key there, then try again.\n\ngit@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.");
      const n = r.status.ahead;
      r.status = { ...r.status, ahead: 0, upstream: `origin/${r.status.branch}` };
      r.unpushed = 0;
      return `Pushed ${n} commit${n === 1 ? "" : "s"} to origin/${r.status.branch}`;
    },
    promote: (r, a) => `Merged ${a.from} into ${a.to} and pushed it`,
    merge: (r, a) => `Merged ${a.branch}`,
    resolve: (r, a) => {
      r.status.files = r.status.files.map((f) => (f.path === a.path ? { ...f, conflict: null, staged: "modified" } : f));
      sync(r);
      return `${a.path.split("/").pop()} is settled`;
    },
    resolve_blocks: (r, a) => ACT.resolve(r, a),
    continue: (r) => ((r.operation = null), setFiles(r, null, () => ({ staged: null })), "The merge is done"),
    abort: (r) => ((r.operation = null), (r.status = { ...r.status, files: [] }), "The branch is as it was before"),
    stash: (r, a) => {
      stashes = [{ index: 0, hash: hash(`stash ${stashes.length} ${a.message}`), date: NOW, branch: r.status.branch, message: a.message || "" }, ...stashes];
      setFiles(r, a.paths?.length ? a.paths : null, () => ({ staged: null, unstaged: null }));
      r.status = { ...r.status, stashes: stashes.length };
      return "Put aside in a stash";
    },
    stash_apply: (r, a) => (a.drop ? (ACT.stash_drop(r, a), "The changes are back") : "The changes are back, and the stash is kept"),
    stash_drop: (r, a) => ((stashes = stashes.filter((s) => s.hash !== a.hash)), (r.status = { ...r.status, stashes: stashes.length }), "The stash is deleted"),
  };

  const wire = (r) => ({ id: r.id, name: r.name, root: r.root, sites: r.sites || [], added: Boolean(r.added), missing: Boolean(r.missing) });
  const check = (r) => (r.trouble ? fail(...r.trouble) : r);

  /* Two servers with apps of `crm`, until the fixtures of the Servers area answer. */
  const app = (name, env, branch, domain, live, more = {}) => ({ app: name, env, branch, domain, repository: "git@github.com:acme/crm.git", live, ...more });
  const servers = [
    {
      id: "3f9a1c22d0", name: "web-1", production: true, paused: false,
      apps: [app("crm", "production", "main", "crm.example.com", CRM_LOG[6]), app("crm-preview-reminders", "production", "feature/reminders", "reminders.crm.example.com", CRM_LOG[2], { preview_of: "crm" })],
    },
    { id: "8b04e7715c", name: "web-2", production: false, paused: false, apps: [app("crm", "staging", "main", "crm.staging.example.com", CRM_LOG[3])] },
  ];
  const answer = ({ server, method, path }) => {
    const { apps } = servers.find((s) => s.id === server);
    if (method === "POST") return { job_id: "1" };
    if (path.startsWith("/jobs/")) return { status: "completed", output: "" };
    if (path === "/apps") return { data: apps };
    const found = apps.find((a) => path === `/apps/${a.app}/deploy/audit`);
    return { data: { records: found ? [{ event: "published", commit: found.live.hash, subject: found.live.subject, ts: new Date((found.live.date + HOUR) * 1000).toISOString() }] : [] } };
  };

  globalThis.__MOCK_AREAS = {
    servers_list: () => (shot.git === "no-servers" ? [] : servers),
    servers_request: answer,
    ...globalThis.__MOCK_AREAS,
    git_repositories: ({ sites }) => {
      if (shot.git === "missing-git") fail("not_installed", "Git is not installed. On macOS, run xcode-select --install in a terminal, then try again.");
      if (shot.git === "empty") return [];
      const served = new Set(sites.map((s) => s.name));
      return Object.values(repos)
        .filter((r) => r.added || r.sites.some((s) => served.has(s)))
        .map(wire)
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    git_add: ({ path }) => {
      const name = path.split("/").pop();
      repos[name] = { id: hash(name).slice(0, 16), name, root: path, added: true, status: status({}), log: chain([commit("sam", DAY, "First version")]), remotes: [remote(name)], operation: null };
      return wire(repos[name]);
    },
    git_init: (args) => globalThis.__MOCK_AREAS.git_add(args),
    git_clone: async ({ url, parent, name }) => {
      if (url.includes("private")) fail("credentials", "github.com did not accept your credentials. Sign in once from a terminal (for GitHub: gh auth login), or add your SSH key there, then try again.\n\nremote: Repository not found.");
      await sleep(1500);
      return globalThis.__MOCK_AREAS.git_add({ path: `${parent}/${name}` });
    },
    git_forget: ({ repo }) => void delete repos[at(repo).name],
    git_trust: ({ repo }) => ((at(repo).trouble = null), (at(repo).log = chain([commit("noa", DAY, "Keep it running on PHP 7.4")])), null),
    git_summary: ({ repo }) => {
      const r = check(at(repo));
      const s = r.status;
      return {
        branch: s.branch, head: s.head, upstream: s.upstream, ahead: s.ahead, behind: s.behind, changes: s.files.length, more: false,
        conflicts: s.files.filter((f) => f.conflict).length, operation: r.operation?.kind || null, unpublished: 0, last: r.log[0] || null, remotes: r.remotes,
      };
    },
    git_snapshot: ({ repo }) => {
      const r = check(at(repo));
      return structuredClone({
        status: r.status, operation: r.operation, remotes: r.remotes, last: r.log[0] || null, pushed: !r.unpushed, default_branch: "main",
        identity: { name: PEOPLE.alex[0], email: PEOPLE.alex[1] },
      });
    },
    git_branches: ({ repo }) => branchesOf(at(repo)),
    git_log: ({ repo, query }) => {
      const r = at(repo);
      const has = (text, words) => !words || text.toLowerCase().includes(words.toLowerCase());
      const all = r.log.filter((c) => has(c.subject + c.body, query.search) && has(c.author, query.author) && (!query.path || filesOf(c.subject).some((f) => f.path === query.path)));
      const page = all.slice(query.skip || 0, (query.skip || 0) + (query.limit || 50));
      return { commits: page, more: false, unpushed: r.log.slice(0, r.unpushed || 0).map((c) => c.hash) };
    },
    git_commit: ({ repo, hash: wanted }) => {
      const r = at(repo);
      const found = r.log.find((c) => c.hash === wanted) || fail("missing", "This commit is not in the repository any more.");
      return { commit: found, files: filesOf(found.subject), pushed: r.log.indexOf(found) >= (r.unpushed || 0) };
    },
    git_diff: ({ options }) => (options.paths || []).map((p) => DIFFS[p] || diffOf(p, "modified", `\n@@ 12 \n export EDITOR="code --wait"\n-alias a="php artisan"\n+alias a="cipi php artisan"\n+alias t="cipi php artisan test"\n`)),
    git_stashes: () => stashes,
    git_stash_files: () => ["app/Models/Invoice.php", "resources/views/mail/invoice.blade.php"].map(fileOf),
    git_conflict: ({ path }) =>
      path.endsWith("Cart.php")
        ? {
            digest: "c",
            blocks: [
              { kind: "same", lines: ["<?php", "", "namespace App\\Cart;", "", "use App\\Money;", "use Illuminate\\Support\\Collection;", "", "final class Cart", "{", "    /** @param Collection<int, Line> $lines */", "    public function __construct(", "        private Collection $lines,"] },
              { kind: "differs", ours: ["        private ?Discount $discount = null,"], base: null, theirs: ["        private ?GiftCard $giftCard = null,"] },
              { kind: "same", lines: ["    ) {}", "", "    public function subtotal(): Money", "    {", "        return $this->lines->sum(fn (Line $line) => $line->total());", "    }", "", "    public function total(): Money", "    {"] },
              {
                kind: "differs",
                ours: ["        return $this->subtotal()", "            ->subtract($this->discount?->amount() ?? Money::zero());"], base: ["        return $this->subtotal();"],
                theirs: ["        $total = $this->subtotal();", "", "        return $this->giftCard ? $this->giftCard->applyTo($total) : $total;"],
              },
              { kind: "same", lines: ["    }", "}"] },
            ],
          }
        : fail("missing", "This file is not there."),
    git_compare: () => ({
      commits: CRM_LOG.slice(3, 6), more: false, lost: 0, files: ["app/Models/Invoice.php", "app/Services/InvoiceMailer.php", "resources/views/mail/invoice.blade.php"].map(fileOf),
      migrations: ["database/migrations/2026_11_25_140210_add_overdue_index.php"], lockfiles: ["composer.lock"], cipi_yml: false, env_example: true,
    }),
    git_act: async ({ repo, action }) => {
      const r = at(repo);
      if (["push", "pull", "fetch", "promote"].includes(action.do)) await sleep(900);
      const message = (ACT[action.do] || (() => "Done"))(r, action);
      return { message, conflicts: false, link: action.do === "push" && r.status.branch !== "main" ? `https://github.com/acme/${r.name}/pull/new/${r.status.branch}` : null };
    },
    git_cancel: () => null,
    git_open_in_ide: () => null,
  };
})();
