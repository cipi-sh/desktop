/*
 * Fixtures for the pages of a site: see ../mock.js. Files live in memory and
 * can be changed; terminals answer a few commands; the assistant says the same
 * thing whatever it is asked. `__SHOT.assistant` picks a variant: "none" (none
 * is installed), "asks" (it waits for a yes).
 */
(() => {
  const shot = globalThis.__SHOT || {};
  const assistant = shot.assistant || new URLSearchParams(location.search).get("assistant");
  const fail = (code, message) => {
    throw { code, message };
  };
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const NOW = new Date(2026, 10, 27, 11, 3, 20).getTime();

  const LARAVEL = (name) => ({
    "app/Http/Controllers/Controller.php": "<?php\n\nnamespace App\\Http\\Controllers;\n\nabstract class Controller\n{\n    //\n}\n",
    "app/Http/Controllers/OrderController.php": `<?php

namespace App\\Http\\Controllers;

use App\\Http\\Requests\\StoreOrderRequest;
use App\\Models\\Order;
use App\\Services\\InvoiceMailer;
use Illuminate\\Http\\RedirectResponse;
use Illuminate\\View\\View;

class OrderController extends Controller
{
    public function __construct(
        private readonly InvoiceMailer $invoices,
    ) {}

    /** The orders of the customer, newest first. */
    public function index(): View
    {
        $orders = Order::query()
            ->whereBelongsTo(auth()->user()->customer)
            ->latest()
            ->paginate(20);

        return view('orders.index', compact('orders'));
    }

    public function store(StoreOrderRequest $request): RedirectResponse
    {
        $order = $request->user()->customer->orders()->create($request->validated());

        $this->invoices->send($order->invoice);

        return to_route('orders.show', $order)
            ->with('status', 'Thank you! Your order is on its way.');
    }

    public function show(Order $order): View
    {
        $this->authorize('view', $order);

        return view('orders.show', [
            'order' => $order->load('lines.product', 'invoice'),
        ]);
    }
}
`,
    "app/Http/Controllers/Api/OrderController.php": `<?php

namespace App\\Http\\Controllers\\Api;

use App\\Http\\Controllers\\Controller;
use App\\Models\\Order;
use App\\Services\\InvoiceMailer;
use Illuminate\\Http\\JsonResponse;

class OrderController extends Controller
{
    public function __construct(private readonly InvoiceMailer $invoices) {}

    public function update(Order $order): JsonResponse
    {
        $order->update(request()->validate(['status' => 'required']));

        $this->invoices->send($order->invoice);

        return response()->json($order);
    }
}
`,
    "app/Models/Order.php": `<?php

namespace App\\Models;

use App\\Enums\\OrderStatus;
use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsTo;
use Illuminate\\Database\\Eloquent\\Relations\\HasMany;

class Order extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return ['status' => OrderStatus::class, 'shipped_at' => 'datetime'];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function lines(): HasMany
    {
        return $this->hasMany(OrderLine::class);
    }
}
`,
    "app/Models/User.php": "<?php\n\nnamespace App\\Models;\n\nuse Illuminate\\Foundation\\Auth\\User as Authenticatable;\nuse Illuminate\\Notifications\\Notifiable;\n\nclass User extends Authenticatable\n{\n    use Notifiable;\n\n    protected $fillable = ['name', 'email', 'password'];\n\n    protected $hidden = ['password', 'remember_token'];\n}\n",
    "app/Services/InvoiceMailer.php": "<?php\n\nnamespace App\\Services;\n\nuse App\\Mail\\InvoiceMail;\nuse App\\Models\\Invoice;\nuse Illuminate\\Contracts\\Mail\\Mailer;\n\nclass InvoiceMailer\n{\n    public function __construct(\n        private readonly Mailer $mailer,\n        private readonly InvoiceRenderer $renderer,\n    ) {}\n\n    public function send(Invoice $invoice): void\n    {\n        $invoice->loadMissing('customer', 'lines.product');\n\n        $pdf = $this->renderer->render($invoice, locale: $invoice->customer->locale);\n\n        $this->mailer\n            ->to($invoice->customer->email)\n            ->queue(new InvoiceMail($invoice, $pdf));\n    }\n}\n",
    "bootstrap/app.php": "<?php\n\nuse Illuminate\\Foundation\\Application;\n\nreturn Application::configure(basePath: dirname(__DIR__))->create();\n",
    "config/app.php": "<?php\n\nreturn [\n    'name' => env('APP_NAME', 'Laravel'),\n    'debug' => (bool) env('APP_DEBUG', false),\n];\n",
    "database/migrations/2026_09_02_090000_create_orders_table.php": "<?php\n\nuse Illuminate\\Database\\Migrations\\Migration;\n\nreturn new class extends Migration\n{\n    public function up(): void {}\n};\n",
    "public/index.php": "<?php\n\nrequire __DIR__.'/../vendor/autoload.php';\n",
    "public/images/hero.png": "",
    "public/robots.txt": "User-agent: *\nDisallow:\n",
    "resources/css/app.css": "@import 'tailwindcss';\n\n:root {\n  --brand: #1f6feb;\n}\n",
    "resources/js/app.js": "import './bootstrap';\n\ndocument.querySelectorAll('[data-confirm]').forEach((form) => {\n  form.addEventListener('submit', (event) => {\n    if (!confirm(form.dataset.confirm)) event.preventDefault();\n  });\n});\n",
    "resources/views/orders/index.blade.php": "<x-layout title=\"Your orders\">\n    @forelse ($orders as $order)\n        <x-order-row :$order />\n    @empty\n        <p>No order yet.</p>\n    @endforelse\n</x-layout>\n",
    "routes/api.php": "<?php\n\nuse App\\Http\\Controllers\\Api\\OrderController;\nuse Illuminate\\Support\\Facades\\Route;\n\nRoute::apiResource('orders', OrderController::class);\n",
    "routes/web.php": "<?php\n\nuse App\\Http\\Controllers\\OrderController;\nuse Illuminate\\Support\\Facades\\Route;\n\nRoute::view('/', 'welcome');\n\nRoute::middleware('auth')->group(function () {\n    Route::resource('orders', OrderController::class)->only(['index', 'store', 'show']);\n});\n",
    "storage/logs/laravel.log": "[2026-11-27 09:41:12] local.ERROR: Attempt to read property \"locale\" on null\n",
    "tests/Feature/OrderTest.php": "<?php\n\nit('lists the orders of the customer', function () {\n    //\n});\n",
    ".env": `APP_NAME=${name[0].toUpperCase()}${name.slice(1)}\nAPP_ENV=local\nAPP_KEY=base64:Zm9yIHRoZSBwaWN0dXJlcyBvZiB0aGUgZ3VpZGUgMQ==\nAPP_DEBUG=true\nAPP_URL=http://localhost\n\nDB_CONNECTION=mysql\nDB_HOST=127.0.0.1\nDB_PORT=3306\nDB_DATABASE=${name.replace(/-/g, "_")}\nDB_USERNAME=root\nDB_PASSWORD=\n\nQUEUE_CONNECTION=database\nCACHE_STORE=redis\nSESSION_DRIVER=redis\n\nMAIL_MAILER=log\nMAIL_FROM_ADDRESS=hello@example.com\n`,
    ".env.example": "APP_NAME=Laravel\nAPP_ENV=local\nAPP_KEY=\nAPP_DEBUG=true\nAPP_URL=http://localhost\nDB_CONNECTION=mysql\nDB_HOST=127.0.0.1\nDB_PORT=3306\nDB_DATABASE=laravel\nDB_USERNAME=root\nDB_PASSWORD=\nMAIL_MAILER=log\nMAIL_FROM_ADDRESS=hello@example.com\nSTRIPE_KEY=\nSTRIPE_SECRET=\n",
    ".gitignore": "/vendor\n/node_modules\n.env\n",
    artisan: "#!/usr/bin/env php\n<?php\n",
    "composer.json": '{\n    "name": "acme/acme",\n    "type": "project",\n    "require": {\n        "php": "^8.3",\n        "laravel/framework": "^13.0"\n    },\n    "scripts": {\n        "dev": "Composer\\\\Config::disableProcessTimeout",\n        "test": "@php artisan test",\n        "post-autoload-dump": "@php artisan package:discover"\n    }\n}\n',
    "package.json": '{\n    "private": true,\n    "scripts": {\n        "dev": "vite",\n        "build": "vite build"\n    }\n}\n',
    "README.md": `# ${name}\n\nThe shop of Acme.\n`,
    "vite.config.js": "import laravel from 'laravel-vite-plugin';\nimport { defineConfig } from 'vite';\n\nexport default defineConfig({\n  plugins: [laravel(['resources/css/app.css', 'resources/js/app.js'])],\n});\n",
  });
  const WORDPRESS = (name) => ({
    "wp-content/themes/acme/style.css": "/*\nTheme Name: Acme\n*/\nbody { font-family: system-ui; }\n",
    "wp-content/themes/acme/functions.php": "<?php\n\nadd_action( 'after_setup_theme', function () {\n\tadd_theme_support( 'post-thumbnails' );\n} );\n",
    "wp-content/uploads/2026/11/team.png": "",
    "wp-admin/index.php": "<?php\n",
    "wp-includes/version.php": "<?php\n$wp_version = '6.9';\n",
    "index.php": "<?php\ndefine( 'WP_USE_THEMES', true );\nrequire __DIR__ . '/wp-blog-header.php';\n",
    "wp-config.php": `<?php\ndefine( 'DB_NAME', '${name}' );\ndefine( 'DB_USER', 'root' );\ndefine( 'DB_PASSWORD', '' );\ndefine( 'DB_HOST', '127.0.0.1' );\ndefine( 'DB_CHARSET', 'utf8mb4' );\n\n$table_prefix = 'wp_';\n\ndefine( 'WP_DEBUG', false );\n\n/* That's all, stop editing! Happy publishing. */\nrequire_once ABSPATH . 'wp-settings.php';\n`,
  });
  const PLAIN = { "index.php": "<?php\n\nphpinfo();\n", "README.md": "# Site\n" };

  const sites = new Map();
  const filesOf = (site) => {
    if (!sites.has(site)) {
      const text = site.startsWith("brief:") ? {} : ["blog", "marketing"].includes(site) ? WORDPRESS(site) : ["status", "wiki"].includes(site) ? PLAIN : LARAVEL(site);
      // Those of ./brief.js are among them.
      sites.set(site, new Map(Object.entries({ ...text, ...globalThis.__SEEDS?.[site] }).map(([path, body]) => [path, { body, stamp: 1 }])));
    }
    return sites.get(site);
  };
  const file = (site, path) => filesOf(site).get(path) || fail("not_found", `${path} is not there any more.`);
  const stampOf = (f) => `v${f.stamp}`;
  const list = (site, folder) => {
    const start = folder ? `${folder}/` : "";
    const seen = new Map();
    for (const [path, f] of filesOf(site)) {
      if (!path.startsWith(start)) continue;
      const [name, ...more] = path.slice(start.length).split("/");
      if (name) seen.set(name, { name, path: start + name, kind: more.length ? "folder" : "file", size: f.body.length });
    }
    if (!folder && ![..."blog marketing status wiki".split(" ")].includes(site)) seen.set("vendor", { name: "vendor", path: "vendor", kind: "folder", size: 0 });
    return seen.size || !folder ? [...seen.values()].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1)) : null;
  };
  const write = (site, path, body) => {
    const files = filesOf(site);
    const now = files.get(path);
    if (now) Object.assign(now, { body, stamp: now.stamp + 1 });
    else files.set(path, { body, stamp: 1 });
    return stampOf(files.get(path));
  };
  globalThis.__FILES = { filesOf, write };
  const patternOf = (query) => {
    const source = query.regex ? query.text : query.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(query.word ? `\\b(?:${source})\\b` : source, query.case ? "g" : "gi");
  };

  // A picture for the files that are one.
  const picture = async () => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 1200, height: 675 });
    const c = canvas.getContext("2d");
    const sky = c.createLinearGradient(0, 0, 0, 675);
    sky.addColorStop(0, "#f7c873");
    sky.addColorStop(0.6, "#ef8b6b");
    sky.addColorStop(1, "#5b4b8a");
    c.fillStyle = sky;
    c.fillRect(0, 0, 1200, 675);
    c.fillStyle = "#fff3d6";
    c.beginPath();
    c.arc(820, 260, 84, 0, 7);
    c.fill();
    for (const [color, base, height] of [["#4a3f75", 430, 150], ["#352d5a", 520, 120], ["#221d3f", 600, 90]]) {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, 675);
      for (let x = 0; x <= 1200; x += 20) c.lineTo(x, base - Math.abs(Math.sin(x / 170 + base)) * height);
      c.lineTo(1200, 675);
      c.fill();
    }
    const blob = await new Promise((done) => canvas.toBlob(done, "image/png"));
    return blob.arrayBuffer();
  };

  // ── terminals ──
  const shells = new Map();
  let shellId = 0;
  const encoder = new TextEncoder();
  const ANSWERS = {
    ls: "app  artisan  bootstrap  composer.json  config  database  package.json  public  resources  routes  storage  tests  vendor\r\n",
    "php -v": "PHP 8.5.1 (cli) (built: Nov 20 2026 09:12:44) (NTS)\r\n",
    "php artisan migrate": "\r\n   \x1b[44m INFO \x1b[0m Nothing to migrate.\r\n\r\n",
    "git status": "On branch main\r\nYour branch is ahead of 'origin/main' by 2 commits.\r\n",
  };
  const openShell = ({ ask, output }) => {
    const id = `local-${(shellId += 1)}`;
    const print = (text) => output.onmessage(encoder.encode(text).buffer);
    const prompt = `\x1b[32m${ask.site || "~"}${ask.folder ? `/${ask.folder}` : ""}\x1b[0m % `;
    const run = (line) => {
      if (line === "exit") return output.onmessage({ event: "exit", status: 0, signal: null });
      if (line) print(ANSWERS[line] ?? (ask.env || line.startsWith("curl") ? "" : `\x1b[2m(${line})\x1b[0m\r\n`));
      print(prompt);
    };
    let typed = "";
    shells.set(id, {
      write: (text) => {
        for (const c of text) {
          if (c === "\r") {
            print("\r\n");
            run(typed.trim());
            typed = "";
          } else if (c === "\x7f") {
            if (typed) print("\b \b");
            typed = typed.slice(0, -1);
          } else {
            typed += c;
            print(c);
          }
        }
      },
    });
    setTimeout(() => {
      print(prompt);
      if (ask.run) {
        print(`${ask.run}\r\n`);
        run(ask.run);
      }
    }, 50);
    return id;
  };

  // ── assistants ──
  const installed = assistant !== "none";
  const accounts = [
    { id: "claude", agent: "claude", pays: "subscription", name: "Claude Code", usual: true, ready: installed, who: installed ? "alex@example.com, Max" : null },
    ...(installed ? [{ id: "k1", agent: "claude", pays: "key", name: "Client work", ready: true, who: null }] : []),
    { id: "codex", agent: "codex", pays: "subscription", name: "Codex", usual: true, ready: installed, who: installed ? "Signed in with ChatGPT" : null },
    { id: "cursor", agent: "cursor", pays: "subscription", name: "Cursor", usual: true, ready: false, who: null },
  ];
  const INSTALL = { claude: "curl -fsSL https://claude.ai/install.sh | bash", codex: "npm install -g @openai/codex", cursor: "curl https://cursor.com/install -fsS | bash" };
  const overview = () => ({
    assistants: ["claude", "codex", "cursor"].map((agent) => {
      const here = installed && agent !== "cursor";
      return { agent, installed: here, version: here ? { claude: "2.3.14", codex: "0.98.0" }[agent] : null, install: INSTALL[agent] };
    }),
    accounts: accounts.flatMap((a, i) => {
      // The computer itself comes after the other accounts of an assistant.
      const last = accounts.slice(i + 1).every((b) => b.agent !== a.agent);
      const models = globalThis.__LOCAL_ABLE?.().length ?? 0;
      const own = { id: `${a.agent}-local`, agent: a.agent, pays: "local", name: "This computer", usual: true, ready: models > 0, who: models ? (models === 1 ? "One model" : `${models} models`) : null };
      return last && a.agent !== "cursor" ? [a, own] : [a];
    }),
  });
  const chats = new Map();
  const runs = new Map();
  const BEFORE = "            ->to($invoice->customer->email)\n            ->queue(new InvoiceMail($invoice, $pdf));\n";
  const AFTER = "            ->to($invoice->customer->email)\n            ->cc($invoice->customer->accounting_email)\n            ->queue(new InvoiceMail($invoice, $pdf));\n";
  const MAILER = "app/Services/InvoiceMailer.php";
  const startRun = ({ turn, output }) => {
    const id = `run-${runs.size + 1}`;
    const root = turn.site === "agent:" ? "/Users/dev/Library/Application Support/cipi/agent" : turn.site.startsWith("brief:") ? `/Users/dev/Briefs/${turn.site.slice(6)}` : `/Users/dev/Sites/${turn.site}`;
    const say = (event) => output.onmessage({ event: "line", line: JSON.stringify(event) });
    const use = (tool, name, input) => say({ type: "assistant", message: { content: [{ type: "tool_use", id: tool, name, input }], usage: { input_tokens: 400, cache_read_input_tokens: 41_200, output_tokens: 180 } } });
    const result = (tool, content) => say({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: tool, content }] } });
    const stream = async (text) => {
      for (const piece of text.match(/.{1,14}/gs)) {
        say({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: piece } } });
        await wait(12);
      }
      say({ type: "assistant", message: { content: [{ type: "text", text }] } });
    };
    const edit = { file_path: `${root}/${MAILER}`, old_string: BEFORE, new_string: AFTER };
    let answered;
    const play = async (asked = turn.prompt) => {
      say({ type: "system", subtype: "init", session_id: "demo", slash_commands: ["compact", "init", "review", "security-review"] });
      for (const { when, play: act } of globalThis.__PLAYS ?? []) {
        const match = when.exec(asked ?? "");
        if (!match) continue;
        await act(match, { site: turn.site, root, use, result, stream, turn });
        return over();
      }
      await stream("I'll look at how invoices are sent first.");
      use("t1", "Read", { file_path: `${root}/${MAILER}` });
      result("t1", "…");
      use("t2", "Grep", { pattern: "accounting_email" });
      result("t2", "app/Models/Customer.php");
      use("t3", "Edit", edit);
      if (turn.mode === "ask") {
        say({ type: "control_request", request_id: "q1", request: { subtype: "can_use_tool", tool_name: "Edit", input: edit, tool_use_id: "t3", permission_suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }] } });
        if (assistant === "asks") return;
        if (!(await new Promise((done) => (answered = done)))) return over();
      }
      const body = file(turn.site, MAILER).body;
      write(turn.site, MAILER, body.replace(BEFORE, AFTER));
      result("t3", "The file has been updated.");
      use("t4", "Bash", { command: "php artisan test --filter=Invoice", description: "Run the tests of the invoices" });
      await wait(500);
      result("t4", "\n   PASS  Tests\\Feature\\InvoiceTest\n  ✓ it sends the invoice to the customer\n  ✓ it sends a copy to the accounting address\n\n  Tests:    2 passed (5 assertions)\n");
      await stream("Invoices now go to the customer **and** in copy to their accounting address, when they have one.\n\n- The change is in [InvoiceMailer.php](app/Services/InvoiceMailer.php:22), a line in `send()`.\n- The tests of the invoices pass.\n\nCustomers without an `accounting_email` get the same mail as before.");
      over();
    };
    const over = () => say({ type: "result", is_error: false, session_id: "demo", total_cost_usd: 0.08, modelUsage: { m: { contextWindow: 200_000 } } });
    runs.set(id, {
      tell: (line) => {
        if (line.type === "user") void play(JSON.stringify(line.message.content));
        if (line.type === "control_response") answered?.(line.response.response.behavior === "allow");
        if (line.type === "control_request" && line.request.subtype === "interrupt") over();
      },
      end: () => output.onmessage({ event: "end", status: 0, complaint: "" }),
    });
    // Claude Code waits to be told what is asked.
    const agent = accounts.find((a) => a.id === turn.account)?.agent ?? turn.account.replace("-local", "");
    if (agent !== "claude") setTimeout(() => play(), 50);
    return id;
  };

  // ── how the files were ──
  const moments = new Map();
  const put = (options) => JSON.parse(decodeURIComponent(options.headers.put));
  const count = (text) => text.split("\n").length;
  const changes = ({ site, moment }) => {
    const was = moments.get(moment);
    return [...filesOf(site)].flatMap(([path, f]) => {
      const before = was?.get(path);
      if (before === f.body) return [];
      return [{ path, what: before === undefined ? "added" : "changed", added: Math.max(1, count(f.body) - count(before ?? "")), removed: 0, binary: false }];
    });
  };

  // ── one command, until it ends ──
  const SAYS = [
    [/^wp option get home/, ["https://www.acme-journal.com"]],
    [/^wp user list/, ["editor", "alex"]],
    [/^composer install/, ["Installing dependencies from lock file (including require-dev)", "Package operations: 112 installs, 0 updates, 0 removals", "  - Installing laravel/framework (v12.40.1): Extracting archive", "  - Installing laravel/horizon (v5.41.0): Extracting archive", "Generating optimized autoload files"]],
    [/artisan migrate/, ["   INFO  Running migrations.", "  2026_01_01_000000_create_users_table ......... 12.31ms DONE", "  2026_02_11_090000_create_orders_table ........ 18.02ms DONE"]],
    [/search-replace/, ["Success: Made 1843 replacements."]],
    [/install$/, ["added 214 packages in 6s"]],
    [/build$/, ["vite v7.2.4 building for production...", "public/build/manifest.json  0.33 kB", "✓ built in 1.42s"]],
  ];
  const runCommand = async ({ site: name, command, output }) => {
    const said = globalThis.__OBSERVE?.said(name, command.join(" ")) ?? SAYS.find(([pattern]) => pattern.test(command.join(" ")))?.[1] ?? [];
    for (const line of said) {
      await wait(shot.fast ? 0 : 120);
      output.onmessage(line);
    }
    await wait(shot.fast ? 0 : 250);
    return 0;
  };

  const areas = {
    ...globalThis.__MOCK_AREAS,
    site_run: runCommand,
    site_run_stop: () => null,
    site_files_look: ({ site, folders, files }) => ({
      folders: Object.fromEntries(folders.map((f) => [f, list(site, f)])),
      files: Object.fromEntries(files.map((p) => [p, filesOf(site).has(p) ? stampOf(filesOf(site).get(p)) : null])),
    }),
    site_files_all: ({ site }) => ({ paths: [...filesOf(site).keys()], more: false }),
    site_files_search: async ({ site, query }) => {
      await wait(80);
      const pattern = patternOf(query);
      const files = [...filesOf(site)].flatMap(([path, { body }]) => {
        if (query.only?.length && !query.only.some((o) => path.startsWith(o) || path.endsWith(o.replace(/^\*/, "")))) return [];
        const hits = body.split("\n").flatMap((text, i) => [...text.matchAll(pattern)].map((m) => ({ line: i + 1, column: m.index + 1, length: m[0].length, text, at: m.index })));
        return hits.length ? [{ path, hits }] : [];
      });
      return { files, hits: files.reduce((n, f) => n + f.hits.length, 0), more: false };
    },
    site_files_replace: ({ site, query, with: put, files }) => {
      let n = 0;
      for (const path of files) write(site, path, file(site, path).body.replace(patternOf(query), () => ((n += 1), put)));
      return n;
    },
    site_file_read: ({ site, path }) => {
      const f = file(site, path);
      if (/\.(png|jpe?g|webp)$/.test(path)) fail("binary", "This is not a text file.");
      return { text: f.body, stamp: stampOf(f) };
    },
    site_file_bytes: ({ site, path }) => filesOf(site).get(path)?.bytes?.slice().buffer ?? globalThis.__PICTURE?.(site, path) ?? (file(site, path), picture()),
    site_file_write: ({ site, path, text, stamp }) => {
      const now = filesOf(site).get(path);
      if (stamp && now && stampOf(now) !== stamp) fail("changed", "Something else changed this file.");
      return write(site, path, text);
    },
    site_file_put: (bytes, _, options) => {
      const { site, path, replace } = put(options);
      let to = path;
      for (let n = 2; !replace && filesOf(site).has(to); n += 1) to = path.replace(/(\.[^.]+)$/, `-${n}$1`);
      write(site, to, "");
      filesOf(site).get(to).bytes = bytes;
      return to;
    },
    site_file_make: ({ site, path, folder }) => {
      if (filesOf(site).has(path)) fail("exists", `There is a ${path} already.`);
      write(site, folder ? `${path}/.gitkeep` : path, "");
    },
    site_file_rename: ({ site, from, to }) => {
      const files = filesOf(site);
      for (const [path, f] of [...files]) {
        if (path !== from && !path.startsWith(`${from}/`)) continue;
        files.delete(path);
        files.set(to + path.slice(from.length), f);
      }
    },
    site_file_trash: ({ site, path }) => {
      for (const p of [...filesOf(site).keys()]) if (p === path || p.startsWith(`${path}/`)) filesOf(site).delete(p);
    },
    site_php_check: ({ site, path }) => {
      const { body } = file(site, path);
      const open = (body.match(/\{/g) || []).length - (body.match(/\}/g) || []).length;
      return open ? { line: count(body) - 1, message: "syntax error, unexpected end of file" } : null;
    },
    site_file_format: ({ path, text }) => {
      if (!path.endsWith(".php")) fail("no_tool", "Nothing here lays out this kind of file. Add Prettier with: npm install --save-dev prettier");
      return { tool: "Laravel Pint", text: text.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n"), mistake: null };
    },
    site_formatters: ({ site }) => [
      ["goimports", "goimports", ["go"], null, "go install golang.org/x/tools/cmd/goimports@latest"],
      ["gofmt", "gofmt", ["go"], "computer", ""],
      ["gofumpt", "gofumpt", ["go"], null, "go install mvdan.cc/gofumpt@latest"],
      ["rustfmt", "rustfmt", ["rust"], "computer", "rustup component add rustfmt"],
      ["pint", "Laravel Pint", ["php"], site && "project", "composer require laravel/pint --dev"],
      ["php-cs-fixer", "PHP CS Fixer", ["php"], null, "composer require friendsofphp/php-cs-fixer --dev"],
      ["phpcbf", "PHP CodeSniffer", ["php"], null, "composer require squizlabs/php_codesniffer --dev"],
      ["twig-cs-fixer", "Twig CS Fixer", ["twig"], null, "composer require vincentlanglet/twig-cs-fixer --dev"],
      ["biome", "Biome", ["javascript", "typescript", "css", "json"], null, "npm install --save-dev @biomejs/biome"],
      ["prettier", "Prettier", ["javascript", "typescript", "vue", "css", "html", "json", "yaml", "markdown", "blade", "twig"], site && "project", "npm install --save-dev prettier"],
      ["ruff", "Ruff", ["python"], null, "pip install ruff"],
      ["black", "Black", ["python"], null, "pip install black"],
      ["rubocop", "RuboCop", ["ruby"], null, "gem install rubocop"],
      ["google-java-format", "google-java-format", ["java"], null, "brew install google-java-format"],
      ["shfmt", "shfmt", ["shell"], null, "go install mvdan.cc/sh/v3/cmd/shfmt@latest"],
    ].map(([id, name, languages, place, install]) => ({ id, name, languages, place: place || null, config: site && id === "prettier" ? ".prettierrc" : null, install })),
    local_shell_open: openShell,
    local_shell_write: ({ shell, text }) => shells.get(shell)?.write(text),
    local_shell_resize: () => null,
    local_shell_ack: () => null,
    local_shell_close: ({ shell }) => void shells.delete(shell),
    site_keep: ({ site }) => {
      const id = `m${moments.size}`.padEnd(40, "0");
      moments.set(id, new Map([...filesOf(site)].map(([p, f]) => [p, f.body])));
      return id;
    },
    site_keep_changes: changes,
    site_keep_file: ({ site, moment, path }) => ({ before: moments.get(moment)?.get(path) ?? null, after: filesOf(site).get(path)?.body ?? null }),
    site_keep_restore: ({ site, moment, paths }) => {
      for (const path of paths) {
        const before = moments.get(moment)?.get(path);
        if (before === undefined) filesOf(site).delete(path);
        else write(site, path, before);
      }
    },
    assistants_overview: async () => {
      await wait(60);
      return overview();
    },
    assistant_account_add: ({ agent, name, key }) => {
      const account = { id: `a${accounts.length}`, agent, pays: key ? "key" : "subscription", name, ready: Boolean(key), who: null };
      accounts.push(account);
      return account;
    },
    assistant_account_remove: ({ id }) => void accounts.splice(accounts.findIndex((a) => a.id === id), 1),
    assistant_sign: ({ id }) => ({ run: `${accounts.find((a) => a.id === id)?.agent} login`, env: {} }),
    assistant_models: ({ id }) => (id?.endsWith("-local") ? globalThis.__LOCAL_ABLE?.() ?? [] : ["auto", "composer-2", "gpt-5.5"]),
    assistant_start: startRun,
    assistant_tell: ({ run, line }) => runs.get(run)?.tell(line),
    assistant_done: ({ run }) => setTimeout(() => runs.get(run)?.end(), 30) && null,
    assistant_stop: ({ run }) => runs.get(run)?.end(),
    assistant_chats: ({ site }) => [
      ...(chats.get(site)?.values() ?? []),
      ...(site === "crm" ? [
        { id: "old-1", title: "Add a filter by status to the orders", agent: "claude", changed: NOW - 26 * 3_600_000 },
        { id: "old-2", title: "Why is the dashboard slow?", agent: "codex", changed: NOW - 4 * 86_400_000 },
      ] : []),
      ...(globalThis.__CHATS?.[site] ?? []),
    ].map(({ id, title, agent, changed }) => ({ id, title, agent, changed })),
    assistant_chat: ({ site, id }) => chats.get(site)?.get(id) ?? {
      id, title: "Add a filter by status to the orders", agent: "claude", account: "claude", mode: "ask", model: null, effort: null, session: "old", changed: NOW,
      items: [{ kind: "user", id: "u", text: "Add a filter by status to the orders", files: [], moment: null }, { kind: "text", id: "t", text: "The list of orders has a **Status** filter now.", live: false }],
      state: "idle", ask: null, next: null, memory: null, cost: 0,
    },
    assistant_chat_save: ({ site, id, chat }) => {
      if (!chats.has(site)) chats.set(site, new Map());
      chats.get(site).set(id, structuredClone(chat));
    },
    assistant_chat_remove: ({ site, id }) => void chats.get(site)?.delete(id),
    assistant_attach: (_, __, options) => `/Users/dev/Library/Application Support/cipi/${put(options).name}`,
  };
  // The agent of every project keeps the files of many: see ./agent.js.
  const { take, ...many } = globalThis.__MANY ?? {};
  take?.(areas);
  globalThis.__MOCK_AREAS = { ...areas, ...many };
})();
