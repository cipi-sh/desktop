/*
 * Fixtures for the databases of the Vault area: see ../mock.js.
 *
 * A bookshop: the same tables behind every SQL connection, in the words of its
 * engine, and a Redis with its cache and queues. Rows are made from their
 * number, so they are the same in every run. Filters, sorting, pages, changes
 * and simple SELECTs work on them until the page reloads.
 *
 * The connections are the vault mock's, found at call time in
 * `globalThis.__VAULT`; without it this file brings its own.
 *
 * `__SHOT.db`: "refused" (no server), "empty" (no tables), "slow" (never
 * answers), "host_key" (an SSH server nobody has seen yet), "needs_answer" (one that asks for a password), "lost" (the same, once open), "refuse_change" (a save fails) or "test_fails"; `__SHOT.dbJobs`
 * shows exports under way and done.
 */
(() => {
  const shot = globalThis.__SHOT || {};
  const NOW = 1795777400;
  const clone = (value) => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
  const fail = (code, message) => { throw { code, message }; };
  const pad = (n, size = 2) => String(n).padStart(size, "0");
  const stamp = (secs) => new Date(secs * 1000).toISOString().slice(0, 19).replace("T", " ");

  /* A number from 0 to 1 that depends on what it is asked about. */
  const roll = (...seed) => {
    let h = 2166136261;
    for (const c of seed.join("/")) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const pick = (list, ...seed) => list[Math.floor(roll(...seed) * list.length)];
  const whole = (from, to, ...seed) => from + Math.floor(roll(...seed) * (to - from + 1));

  const FIRST = ["Ada", "Bruno", "Carla", "Devon", "Elena", "Farid", "Greta", "Hugo", "Ines", "Jonas", "Kira", "Luca", "Mira", "Noor", "Oscar", "Priya", "Rosa", "Sami", "Tessa", "Yann"];
  const LAST = ["Abbott", "Bianchi", "Castell", "Dahl", "Eriksen", "Fontaine", "Garnier", "Haddad", "Ito", "Jansen", "Keller", "Lindqvist", "Moreau", "Novak", "Okafor", "Petrov", "Quist", "Rossi", "Sato", "Varga"];
  const CITIES = [["Lisbon", "PT"], ["Turin", "IT"], ["Ghent", "BE"], ["Aarhus", "DK"], ["Lyon", "FR"], ["Graz", "AT"], ["Porto", "PT"], ["Utrecht", "NL"], ["Bilbao", "ES"], ["Cork", "IE"]];
  const TITLES = ["The Salt Road", "A Lamp in the Orchard", "Winter Cartography", "Notes on Rivers", "The Glass Harbour", "Seven Quiet Rooms", "An Atlas of Small Islands", "The Bee Ledger", "Tomorrow's Bread", "Under the Copper Roof", "The Last Tram Home", "Letters to a Lighthouse", "Common Birds, Uncommon Days", "The Paper Bridge", "Where the Ferry Stops", "A Field Guide to Fog"];
  const FORMATS = ["paperback", "hardcover", "ebook", "audio"];
  const NOTES = ["Leave it with the neighbour at number 12.", "Gift wrap, please.", "Ring twice, the bell is slow.\nIf nobody answers, the bakery next door takes parcels.", "Second attempt after the 3rd."];

  const T = {
    id: { mysql: "bigint unsigned", postgres: "bigint", sqlite: "INTEGER" },
    text: { mysql: "varchar(255)", postgres: "varchar(255)", sqlite: "TEXT" },
    long: { mysql: "text", postgres: "text", sqlite: "TEXT" },
    int: { mysql: "int", postgres: "integer", sqlite: "INTEGER" },
    money: { mysql: "decimal(10,2)", postgres: "numeric(10,2)", sqlite: "NUMERIC" },
    time: { mysql: "timestamp", postgres: "timestamp without time zone", sqlite: "DATETIME" },
    json: { mysql: "json", postgres: "jsonb", sqlite: "TEXT" },
    bool: { mysql: "tinyint(1)", postgres: "boolean", sqlite: "BOOLEAN" },
  };
  const KIND = { id: "integer", text: "text", long: "text", int: "integer", money: "number", time: "time", json: "json", bool: "bool" };

  /* name, kind, then: "?" may be NULL, "#" numbered by the server, `=` a default. */
  const col = (name, kind, value, more = {}) => ({ name, kind, value, nullable: false, auto: false, default: null, options: [], comment: "", ...more });
  const N = { nullable: true };
  const ident = col("id", "id", (n) => n, { auto: true });
  const dates = (base) => [
    col("created_at", "time", (n) => stamp(base(n)), N),
    col("updated_at", "time", (n) => stamp(Math.min(NOW - 60, base(n) + whole(0, 90_000, "u", n))), N),
  ];
  const orderTime = (n) => NOW - (12_480 - n) * 640 - whole(0, 500, "ot", n);
  const orderStatus = (n) => (n > 12_440 ? pick(["pending", "pending", "paid", "paid", "cancelled"], "st", n) : pick(["shipped", "shipped", "shipped", "paid", "delivered", "delivered", "refunded", "cancelled"], "st", n));
  const customer = (n) => {
    const first = pick(FIRST, "f", n);
    const last = pick(LAST, "l", n);
    return { first, last, email: `${first}.${last}${n % 7 ? "" : n}@example.com`.toLowerCase() };
  };
  const isbn = (n) => `978-1-${pad(whole(100, 999, "i", n), 3)}-${pad(n * 37 % 100_000, 5)}-${n % 10}`;

  const TABLES = {
    cache: { count: 42, size: 180_224, comment: "", columns: [col("key", "text", (n) => `harbour:${pick(["shelf", "price", "menu"], "k", n)}:${n}`), col("value", "long", (n) => `s:${40 + n}:"${"x".repeat(12)}"`), col("expiration", "int", (n) => NOW + n * 60)], primary: ["key"] },
    categories: {
      count: 14, size: 32_768, comment: "Shelves of the shop",
      columns: [ident, col("name", "text", (n) => ["Fiction", "Poetry", "Travel", "Nature", "Cooking", "History", "Children", "Comics", "Essays", "Crime", "Art", "Music", "Maps", "Second hand"][n - 1]), col("slug", "text", (n) => ["fiction", "poetry", "travel", "nature", "cooking", "history", "children", "comics", "essays", "crime", "art", "music", "maps", "second-hand"][n - 1]), col("parent_id", "id", (n) => (n === 10 ? 1 : n === 13 ? 3 : null), N), col("position", "int", (n) => n * 10, { default: "0" })],
      unique: [["categories_slug_unique", ["slug"]]], keys: [["parent_id", "categories", "SET NULL"]],
    },
    coupons: {
      count: 38, size: 49_152, comment: "",
      columns: [ident, col("code", "text", (n) => `${pick(["SPRING", "READER", "HELLO", "HARBOUR"], "c", n)}${n * 5}`), col("percent", "int", (n) => (n % 6) * 5 + 5), col("expires_at", "time", (n) => stamp(NOW + (n - 14) * 604_800), N), col("used", "int", (n) => whole(0, 240, "cu", n), { default: "0" })],
      unique: [["coupons_code_unique", ["code"]]],
    },
    customers: {
      count: 3_214, size: 1_458_176, comment: "",
      columns: [
        ident, col("first_name", "text", (n) => customer(n).first), col("last_name", "text", (n) => customer(n).last), col("email", "text", (n) => customer(n).email),
        col("phone", "text", (n) => (n % 3 ? null : `+44 1632 960${pad(n % 1000, 3)}`), N), col("city", "text", (n) => pick(CITIES, "ci", n)[0]), col("country", "text", (n) => pick(CITIES, "ci", n)[1], { comment: "ISO 3166, two letters" }),
        col("newsletter", "bool", (n) => n % 4 !== 0, { default: "1" }), col("preferences", "json", (n) => (n % 5 ? `{"language": "${pick(["en", "it", "fr", "pt"], "lg", n)}", "shelves": [${whole(1, 7, "s1", n)}, ${whole(8, 14, "s2", n)}], "gift_wrap": ${n % 2 === 0}}` : null), N),
        ...dates((n) => NOW - (3_214 - n) * 21_600 - 7_200),
      ],
      unique: [["customers_email_unique", ["email"]]], indexes: [["customers_country_city_index", ["country", "city"]]],
    },
    failed_jobs: {
      count: 7, size: 81_920, comment: "",
      columns: [ident, col("queue", "text", () => "mail"), col("payload", "long", (n) => `{"displayName":"App\\\\Jobs\\\\SendReceipt","order":${12_300 + n},"attempts":3}`), col("exception", "long", (n) => `Symfony\\Component\\Mailer\\Exception\\TransportException: Connection to "smtp.example.com:587" timed out.\n${Array.from({ length: 30 }, (_, i) => `#${i} /var/www/harbour/vendor/laravel/framework/src/Illuminate/Mail/Mailer.php(${300 + i * n})`).join("\n")}`), col("failed_at", "time", (n) => stamp(NOW - n * 5_400), { default: "CURRENT_TIMESTAMP" })],
    },
    jobs: { count: 0, size: 16_384, comment: "", columns: [ident, col("queue", "text", () => ""), col("payload", "long", () => ""), col("attempts", "int", () => 0), col("available_at", "int", () => 0)], indexes: [["jobs_queue_index", ["queue"]]] },
    migrations: { count: 31, size: 16_384, comment: "", columns: [ident, col("migration", "text", (n) => `2026_${pad(1 + (n % 11))}_${pad(1 + (n * 3) % 27)}_0000${pad(n)}_${pick(["create_orders_table", "add_status_to_orders", "create_coupons_table", "index_customers"], "m", n)}`), col("batch", "int", (n) => Math.ceil(n / 6))] },
    order_items: {
      count: 28_934, size: 3_686_400, comment: "",
      columns: [ident, col("order_id", "id", (n) => Math.min(12_480, Math.ceil(n / 2.32))), col("product_id", "id", (n) => whole(1, 486, "op", n)), col("quantity", "int", (n) => (n % 9 ? 1 : whole(2, 4, "q", n)), { default: "1" }), col("price", "money", (n) => (whole(790, 3_890, "pr", whole(1, 486, "op", n)) / 100).toFixed(2))],
      indexes: [["order_items_order_id_index", ["order_id"]]], keys: [["order_id", "orders", "CASCADE"], ["product_id", "products", "RESTRICT"]],
    },
    orders: {
      count: 12_480, size: 5_783_552, comment: "One for each checkout, paid or not",
      columns: [
        ident, col("number", "text", (n) => `HB-${20_000 + n}`), col("customer_id", "id", (n) => whole(1, 3_214, "oc", n)),
        col("status", "text", orderStatus, { default: "'pending'", options: ["pending", "paid", "shipped", "delivered", "refunded", "cancelled"] }),
        col("total", "money", (n) => (whole(990, 14_900, "to", n) / 100).toFixed(2), { default: "0.00" }), col("currency", "text", () => "EUR", { default: "'EUR'" }),
        col("coupon_id", "id", (n) => (n % 8 ? null : whole(1, 38, "co", n)), N), col("notes", "long", (n) => (n % 11 ? null : pick(NOTES, "no", n)), N),
        col("address", "json", (n) => { const [city, country] = pick(CITIES, "ci", whole(1, 3_214, "oc", n)); return `{"street": "${whole(1, 180, "sn", n)} ${pick(["Harbour Street", "Mill Lane", "Orchard Row", "Station Road"], "sr", n)}", "city": "${city}", "postcode": "${whole(1000, 9999, "pc", n)}", "country": "${country}"}`; }),
        col("paid_at", "time", (n) => (["pending", "cancelled"].includes(orderStatus(n)) ? null : stamp(orderTime(n) + 95)), N), ...dates(orderTime),
      ],
      unique: [["orders_number_unique", ["number"]]], indexes: [["orders_status_created_at_index", ["status", "created_at"]]],
      keys: [["customer_id", "customers", "RESTRICT"], ["coupon_id", "coupons", "SET NULL"]],
    },
    payments: {
      count: 11_902, size: 2_146_304, comment: "",
      columns: [ident, col("order_id", "id", (n) => n + 340), col("provider", "text", (n) => pick(["card", "card", "bank", "wallet"], "pv", n)), col("reference", "text", (n) => `py_${(n * 7919).toString(36)}${(n * 104_729).toString(36)}`), col("amount", "money", (n) => (whole(990, 14_900, "to", n + 340) / 100).toFixed(2)), col("captured", "bool", (n) => n % 19 !== 0, { default: "0" }), ...dates((n) => orderTime(n + 340) + 90)],
      unique: [["payments_reference_unique", ["reference"]]], keys: [["order_id", "orders", "CASCADE"]],
    },
    products: {
      count: 486, size: 786_432, comment: "",
      columns: [
        ident, col("isbn", "text", isbn), col("title", "text", (n) => TITLES[n % 16] + (n > 16 ? `, vol. ${Math.ceil(n / 16)}` : "")), col("author", "text", (n) => `${pick(FIRST, "a1", n % 60)} ${pick(LAST, "a2", n % 60)}`),
        col("category_id", "id", (n) => whole(1, 14, "pc", n), N), col("format", "text", (n) => pick(FORMATS, "fo", n), { options: FORMATS }), col("price", "money", (n) => (whole(790, 3_890, "pr", n) / 100).toFixed(2)), col("stock", "int", (n) => (n % 13 ? whole(1, 90, "sk", n) : 0), { default: "0" }),
        col("description", "long", (n) => (n % 6 === 0 ? { text: "A quiet book about the people who keep a small harbour working through the winter, told by the woman who runs its only shop. ".repeat(4).slice(0, 400), size: 48_212 } : `${TITLES[n % 16]} follows ${pick(FIRST, "h", n)} through one long year by the sea.`), N),
        col("cover", "text", (n) => `covers/${pad(n, 4)}.webp`, N), ...dates((n) => NOW - (486 - n) * 90_000 - 4_000),
      ],
      unique: [["products_isbn_unique", ["isbn"]]], indexes: [["products_category_id_index", ["category_id"]]], keys: [["category_id", "categories", "SET NULL"]],
    },
    reviews: {
      count: 1_873, size: 606_208, comment: "",
      columns: [ident, col("product_id", "id", (n) => whole(1, 486, "rp", n)), col("customer_id", "id", (n) => whole(1, 3_214, "rc", n)), col("stars", "int", (n) => pick([5, 5, 4, 4, 4, 3, 2, 1], "rs", n)), col("body", "long", (n) => (n % 4 ? pick(["Read it in one night.", "The maps alone are worth it.", "Slow start, lovely end.", "Arrived with a bent corner, but the shop sent another."], "rb", n) : ""), N), ...dates((n) => NOW - (1_873 - n) * 14_000 - 900)],
      keys: [["product_id", "products", "CASCADE"], ["customer_id", "customers", "CASCADE"]],
    },
    daily_sales: { count: 96, size: null, view: true, comment: "", columns: [col("day", "text", (n) => stamp(NOW - n * 86_400).slice(0, 10)), col("orders", "int", (n) => whole(80, 190, "ds", n)), col("revenue", "money", (n) => (whole(400_000, 1_250_000, "dr", n) / 100).toFixed(2))], primary: [] },
    low_stock: { count: 41, size: null, view: true, comment: "", columns: [col("id", "id", (n) => n * 11), col("title", "text", (n) => TITLES[n % 16]), col("stock", "int", (n) => n % 5)], primary: [] },
  };

  const FALLBACK = [
    ["a1b2c3d4", "Shop database", "mysql", "harbour@127.0.0.1/harbour_production", "production", "harbour", { read_only: false, ssh: true, last: 48 }],
    ["a1b2c3d5", "Shop staging", "mysql", "harbour@127.0.0.1/harbour_staging", "staging", "harbour", { ssh: true, last: 240 }],
    ["a1b2c3d6", "Cache and queues", "redis", "127.0.0.1", "production", "harbour", { ssh: true }],
    ["a1b2c3d7", "Patients", "postgres", "portal_ro@10.20.0.31/portal", "production", "meadow", { read_only: true }],
    ["a1b2c3d8", "Portal staging", "postgres", "portal@staging.meadowclinic.example.com/portal_staging", "staging", "meadow", {}],
    ["a1b2c3d9", "Time tracking", "sqlite", "~/Documents/timesheet.sqlite", "none", null, {}],
  ];
  const connection = (id) => {
    const local = /^local:(\w+):(\d+)(?::.+)?$/.exec(id);
    if (local) {
      const label = { mysql: "MySQL", mariadb: "MariaDB", postgres: "PostgreSQL", redis: "Redis" }[local[1]];
      return { name: `Local ${label}`, engine: local[1], environment: "none", read_only: false, ssh: false, address: `127.0.0.1:${local[2]}`, database: "" };
    }
    const item = globalThis.__VAULT?.items?.find((i) => i.id === id);
    if (item) {
      const { data } = item;
      return {
        name: item.name, engine: data.engine, environment: data.environment, read_only: data.read_only && !shot.dbWritable, ssh: Boolean(data.ssh_id),
        address: data.engine === "sqlite" ? data.path : `${data.host}:${data.port}`, database: data.engine === "redis" ? "0" : data.database,
      };
    }
    const own = FALLBACK.find(([own]) => own === id) ?? fail("not_found", "This connection is not in the vault any more.");
    const [, name, engine, detail, environment, , more] = own;
    return { name, engine, environment, read_only: Boolean(more.read_only), ssh: Boolean(more.ssh), address: engine === "sqlite" ? detail : `${detail.replace(/^.*@|\/.*$/g, "")}:3306`, database: detail.split("/")[1] ?? "" };
  };
  const family = (engine) => (engine === "mariadb" ? "mysql" : engine);
  const VERSION = { mysql: "8.4.7", mariadb: "11.8.4", postgres: "17.6", sqlite: "3.50.4", redis: "8.2.1" };
  const schemaOf = (engine) => (engine === "postgres" ? "public" : "");

  /* Changes made in this page, by table: values by row, deleted rows, new rows. */
  const changed = {};
  const own = (table) => (changed[table] ??= { edits: {}, gone: new Set(), added: [] });
  const known = (name) => TABLES[name] ?? fail("server", `Table '${name}' doesn't exist`);

  const cellOf = (value, engine, kind) => {
    if (value === null || value === undefined) return null;
    if (typeof value === "boolean") return engine === "postgres" || kind !== "bool" ? String(value) : value ? "1" : "0";
    return typeof value === "object" ? value : String(value);
  };
  const rowAt = (table, n, engine) => {
    const t = known(table);
    const edits = own(table).edits[n] ?? {};
    return t.columns.map((c) => (c.name in edits ? edits[c.name] : cellOf(c.value(n), engine, c.kind)));
  };
  const numbers = (table) => {
    const t = known(table);
    const { gone } = own(table);
    return Array.from({ length: t.count }, (_, i) => i + 1).filter((n) => !gone.has(n));
  };
  const textOf = (cell) => (cell === null ? null : typeof cell === "string" ? cell : (cell.text ?? cell.hex));
  const passes = (cell, { op, value }) => {
    const text = textOf(cell);
    if (op === "null") return text === null;
    if (op === "not_null") return text !== null;
    if (text === null) return false;
    const [a, b] = [text.toLowerCase(), String(value).toLowerCase()];
    const both = a !== "" && b !== "" && !Number.isNaN(Number(a)) && !Number.isNaN(Number(b));
    const order = both ? Number(a) - Number(b) : a < b ? -1 : a > b ? 1 : 0;
    return {
      is: () => a === b, is_not: () => a !== b, contains: () => a.includes(b), not_contains: () => !a.includes(b), starts: () => a.startsWith(b), ends: () => a.endsWith(b),
      less: () => order < 0, at_most: () => order <= 0, more: () => order > 0, at_least: () => order >= 0,
      in: () => b.split(",").map((s) => s.trim()).includes(a), not_in: () => !b.split(",").map((s) => s.trim()).includes(a), empty: () => a === "", not_empty: () => a !== "",
    }[op]();
  };
  const matching = (table, query, engine) => {
    const t = known(table);
    const at = (name) => t.columns.findIndex((c) => c.name === name);
    if (query.raw && /\b(selct|totl|foo)\b/i.test(query.raw)) fail("server", `Unknown column '${/\b(selct|totl|foo)\b/i.exec(query.raw)[0]}' in 'where clause'`);
    const raw = [...(query.raw ?? "").matchAll(/(\w+)\s*(>=|<=|<>|=|>|<)\s*'?([^'\s)]+)'?/g)].map(([, column, op, value]) => ({ column, op: { ">": "more", "<": "less", "=": "is", ">=": "at_least", "<=": "at_most", "<>": "is_not" }[op], value }));
    const { added } = own(table);
    let rows = [...numbers(table).map((n) => ({ n, cells: null })), ...added.map((cells, i) => ({ n: t.count + i + 1, cells }))];
    const cells = (r) => (r.cells ??= rowAt(table, r.n, engine));
    const filters = query.filters ?? [];
    if (filters.length) rows = rows.filter((r) => filters[query.any ? "some" : "every"]((f) => passes(cells(r)[at(f.column)], f)));
    if (raw.length) rows = rows.filter((r) => raw.every((f) => passes(cells(r)[at(f.column)], f)));
    for (const s of [...(query.sort ?? [])].reverse()) {
      const i = at(s.column);
      rows.sort((x, y) => {
        const [a, b] = [textOf(cells(x)[i]) ?? "", textOf(cells(y)[i]) ?? ""];
        const order = a !== "" && b !== "" && !Number.isNaN(Number(a)) && !Number.isNaN(Number(b)) ? Number(a) - Number(b) : a.localeCompare(b);
        return s.descending ? -order : order;
      });
    }
    return { rows, cells };
  };

  const describe = (name, engine) => {
    const t = known(name);
    const e = family(engine);
    const schema = schemaOf(engine);
    const primary = t.primary ?? ["id"];
    const index = (key, columns, unique, isPrimary = false) => ({ name: key, columns, unique, primary: isPrimary, method: e === "sqlite" ? "" : "BTREE", condition: null });
    const foreign = (from, [column, to, on_delete]) => ({
      name: `${from}_${column}_foreign`, schema, table: from, columns: [column], to_schema: schema, to_table: to, to_columns: ["id"], on_update: "NO ACTION", on_delete,
    });
    return {
      schema, name, kind: t.view ? "view" : "table",
      columns: t.columns.map((c) => ({
        name: c.name, kind: c.options.length && e === "mysql" ? "text" : KIND[c.kind],
        type_name: c.options.length && e === "mysql" ? `enum(${c.options.map((o) => `'${o}'`).join(",")})` : T[c.kind][e],
        nullable: c.nullable, default: c.default, auto: c.auto, generated: null, options: e === "sqlite" ? [] : c.options, collation: "", comment: e === "sqlite" ? "" : c.comment,
      })),
      key: primary.length ? { kind: "columns", columns: primary } : { kind: "none" },
      indexes: t.view ? [] : [
        ...(primary.length ? [index(e === "postgres" ? `${name}_pkey` : "PRIMARY", primary, true, true)] : []),
        ...(t.unique ?? []).map(([key, columns]) => index(key, columns, true)), ...(t.indexes ?? []).map(([key, columns]) => index(key, columns, false)),
      ],
      foreign_keys: (t.keys ?? []).map((k) => foreign(name, k)),
      referenced_by: Object.entries(TABLES).flatMap(([from, other]) => (other.keys ?? []).filter(([, to]) => to === name).map((k) => foreign(from, k))),
      triggers: name === "orders" ? [{ schema, table: "orders", name: "orders_number_before_insert", timing: "BEFORE INSERT" }] : [],
      checks: name === "reviews" ? ["stars between 1 and 5"] : [],
    };
  };
  const quote = (engine, name) => (family(engine) === "mysql" ? `\`${name}\`` : `"${name}"`);
  const literal = (value) => (value === null ? "NULL" : typeof value === "object" ? ("hex" in value ? `X'${value.hex}'` : "DEFAULT") : /^-?\d+(\.\d+)?$/.test(value) ? value : `'${value.replace(/'/g, "''")}'`);
  const definition = (name, engine) => {
    const t = describe(name, engine);
    if (t.kind === "view") return `CREATE VIEW ${quote(engine, name)} AS\nSELECT DATE(created_at) AS day, COUNT(*) AS orders, SUM(total) AS revenue\nFROM orders\nWHERE status <> 'cancelled'\nGROUP BY DATE(created_at);`;
    const lines = t.columns.map((c) => `  ${quote(engine, c.name)} ${c.type_name}${c.nullable ? "" : " NOT NULL"}${c.auto ? (family(engine) === "mysql" ? " AUTO_INCREMENT" : engine === "postgres" ? " GENERATED BY DEFAULT AS IDENTITY" : "") : ""}${c.default === null ? "" : ` DEFAULT ${c.default}`}`);
    const list = (columns) => columns.map((c) => quote(engine, c)).join(", ");
    for (const i of t.indexes) if (i.primary) lines.push(`  PRIMARY KEY (${list(i.columns)})`);
    for (const i of t.indexes) if (!i.primary && family(engine) === "mysql") lines.push(`  ${i.unique ? "UNIQUE " : ""}KEY ${quote(engine, i.name)} (${list(i.columns)})`);
    for (const k of t.foreign_keys) lines.push(`  CONSTRAINT ${quote(engine, k.name)} FOREIGN KEY (${list(k.columns)}) REFERENCES ${quote(engine, k.to_table)} (${list(k.to_columns)}) ON DELETE ${k.on_delete}`);
    return `CREATE TABLE ${quote(engine, name)} (\n${lines.join(",\n")}\n)${family(engine) === "mysql" ? " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci" : ""};`;
  };

  const sqlOf = (place, engine, change) => {
    const t = known(place.table);
    const primary = t.primary ?? ["id"];
    const where = () => primary.map((c, i) => `${quote(engine, c)} = ${literal(change.key[i])}`).join(" AND ");
    const name = quote(engine, place.table);
    if (change.type === "delete") return `DELETE FROM ${name} WHERE ${where()}`;
    if (change.type === "update") return `UPDATE ${name} SET ${change.values.map(([c, v]) => `${quote(engine, c)} = ${literal(v)}`).join(", ")} WHERE ${where()}`;
    return change.values.length ? `INSERT INTO ${name} (${change.values.map(([c]) => quote(engine, c)).join(", ")}) VALUES (${change.values.map(([, v]) => literal(v)).join(", ")})` : `INSERT INTO ${name} () VALUES ()`;
  };

  /* Splits at semicolons outside quotes, and says what each statement does. */
  const statements = (text) => {
    const found = [];
    let start = 0;
    let quoteChar = "";
    const add = (end) => {
      const raw = text.slice(start, end);
      const lead = /^(\s|--[^\n]*(\n|$)|\/\*[\s\S]*?\*\/)*/.exec(raw)[0].length;
      const sql = raw.slice(lead).trimEnd();
      if (sql) found.push({ sql, start: start + lead, end: start + lead + sql.length });
      start = end + 1;
    };
    for (let i = 0; i < text.length; i += 1) {
      const c = text[i];
      if (quoteChar) quoteChar = c === quoteChar ? "" : quoteChar;
      else if (c === "'" || c === '"' || c === "`") quoteChar = c;
      else if (c === "-" && text[i + 1] === "-") i = (text.indexOf("\n", i) + 1 || text.length + 1) - 1;
      else if (c === ";") add(i);
    }
    add(text.length);
    return found.map((s) => {
      const verb = /^\w+/.exec(s.sql)?.[0].toUpperCase() ?? "";
      const table = /(?:from|update|table|into)\s+(?:if\s+exists\s+)?[`"]?(\w+)/i.exec(s.sql)?.[1] ?? "";
      const all = !/\bwhere\b/i.test(s.sql);
      const effect = /^(SELECT|WITH|SHOW|EXPLAIN|VALUES|DESCRIBE)$/.test(verb) ? "read" : /^(SET|USE)$/.test(verb) ? "session" : /^(BEGIN|START|COMMIT|ROLLBACK)$/.test(verb) ? "transaction" : /^(CREATE|ALTER|DROP|TRUNCATE|RENAME)$/.test(verb) ? "schema" : "write";
      const danger = verb === "DROP" ? `drops the table ${table}` : verb === "TRUNCATE" ? `deletes every row of ${table}` : verb === "DELETE" && all ? `deletes every row of ${table}` : verb === "UPDATE" && all ? `changes every row of ${table}` : null;
      return { ...s, line: text.slice(0, s.start).split("\n").length, effect, verb, danger };
    });
  };

  const result = (columns, rows, more = false) => ({ columns: columns.map(([name, kind, type_name]) => ({ name, kind, type_name: type_name ?? kind })), rows, more });
  const done = (affected = null, notes = []) => ({ affected, last_id: null, notes, stopped: false });
  let transaction = "none";
  const runOne = (sql, engine, limit) => {
    const took_ms = Math.round(4 + roll("t", sql) * 60);
    const ok = (sets, d = done()) => ({ sql, sets, done: d, error: null, took_ms });
    const wrong = (code, message, position = null, hint = null) => ({ sql, sets: [], done: done(), error: { code: "server", message, server: { message, code, position, detail: null, hint } }, took_ms: 2 });
    const verb = /^\w+/.exec(sql)?.[0].toUpperCase();
    if (verb === "EXPLAIN") {
      if (engine === "postgres") return ok([result([["QUERY PLAN", "text"]], [["Limit  (cost=0.29..18.44 rows=100 width=88) (actual time=0.031..0.212 rows=100 loops=1)"], ["  ->  Index Scan Backward using orders_pkey on orders  (cost=0.29..2265.18 rows=12480 width=88)"], ["        Filter: ((status)::text = 'paid'::text)"], ["Planning Time: 0.142 ms"], ["Execution Time: 0.241 ms"]])]);
      return ok([result([["id", "integer"], ["select_type", "text"], ["table", "text"], ["type", "text"], ["possible_keys", "text"], ["key", "text"], ["rows", "integer"], ["Extra", "text"]], [["1", "SIMPLE", "orders", "ref", "orders_status_created_at_index", "orders_status_created_at_index", "2496", "Using where"], ["1", "SIMPLE", "customers", "eq_ref", "PRIMARY", "PRIMARY", "1", null]])]);
    }
    if (["BEGIN", "START"].includes(verb)) { transaction = "open"; return ok([]); }
    if (["COMMIT", "ROLLBACK"].includes(verb)) { transaction = "none"; return ok([]); }
    if (/\bstatsu\b/i.test(sql)) return wrong(engine === "postgres" ? "42703" : "1054 (42S22)", engine === "postgres" ? 'column "statsu" does not exist' : "Unknown column 'statsu' in 'field list'", sql.search(/\bstatsu\b/i) + 1, engine === "postgres" ? 'Perhaps you meant to reference the column "orders.status".' : null);
    if (verb === "SELECT" || verb === "WITH") {
      if (/group by/i.test(sql) && /customers/i.test(sql)) {
        const rows = Array.from({ length: 10 }, (_, i) => { const c = customer(i * 173 + 41); return [`${c.first} ${c.last}`, c.email, String(31 - i * 2), (2_140.6 - i * 163.35).toFixed(2), stamp(orderTime(12_470 - i * 37))]; });
        return ok([result([["customer", "text"], ["email", "text", "varchar(255)"], ["orders", "integer", "bigint"], ["spent", "number", "decimal(32,2)"], ["last_order", "time", "timestamp"]], rows)]);
      }
      if (/group by/i.test(sql)) return ok([result([["status", "text", "enum"], ["orders", "integer", "bigint"], ["revenue", "number", "decimal(32,2)"]], [["delivered", "3042", "241876.30"], ["shipped", "4698", "372014.95"], ["paid", "1603", "127330.10"], ["refunded", "1549", "120984.55"], ["cancelled", "1561", "124031.72"], ["pending", "27", "1934.80"]])]);
      if (/count\(/i.test(sql)) return ok([result([["count", "integer", "bigint"]], [["12480"]])]);
      const table = /from\s+[`"]?(\w+)/i.exec(sql)?.[1];
      if (table && !TABLES[table]) return wrong("1146 (42S02)", `Table 'harbour.${table}' doesn't exist`, sql.indexOf(table) + 1);
      if (!table) return ok([result([["1", "integer"]], [["1"]])]);
      const t = describe(table, engine);
      const limited = Math.min(limit, Number(/limit\s+(\d+)/i.exec(sql)?.[1] ?? Infinity));
      const { rows, cells } = matching(table, { sort: /order by\s+\w+\s+desc/i.test(sql) ? [{ column: "id", descending: true }] : [] }, engine);
      const picked = /^select\s+\*/i.test(sql) ? t.columns.map((_, i) => i) : /^select\s+([\s\S]*?)\s+from/i.exec(sql)[1].split(",").map((name) => t.columns.findIndex((c) => c.name === name.trim().replace(/[`"]/g, ""))).filter((i) => i >= 0);
      return ok([result(picked.map((i) => [t.columns[i].name, t.columns[i].kind, t.columns[i].type_name]), rows.slice(0, limited).map((r) => picked.map((i) => cells(r)[i])), limited === limit && rows.length > limit)]);
    }
    if (["UPDATE", "DELETE", "INSERT"].includes(verb)) return ok([], done(/where/i.test(sql) ? 27 : 1, verb === "UPDATE" ? ["Rows matched: 27  Changed: 27  Warnings: 0"] : []));
    return ok([], done());
  };

  const queries = () => [
    { id: "q1", connection_id: null, name: "Orders by status", text: "SELECT status, COUNT(*) AS orders, SUM(total) AS revenue\nFROM orders\nGROUP BY status\nORDER BY orders DESC;\n", updated_at: NOW - 86_400 },
    { id: "q2", connection_id: "x", name: "Best customers", text: "SELECT CONCAT(c.first_name, ' ', c.last_name) AS customer, c.email,\n       COUNT(*) AS orders, SUM(o.total) AS spent, MAX(o.created_at) AS last_order\nFROM orders o\nJOIN customers c ON c.id = o.customer_id\nWHERE o.status <> 'cancelled'\nGROUP BY c.id\nORDER BY spent DESC\nLIMIT 10;\n", updated_at: NOW - 3 * 86_400 },
    { id: "q3", connection_id: "x", name: "Waiting for payment", text: "SELECT id, number, total, created_at\nFROM orders\nWHERE status = 'pending'\nORDER BY id DESC;\n", updated_at: NOW - 9 * 86_400 },
  ];
  let saved = queries();

  const plan = ({ engine, action: a }) => {
    const q = (name) => quote(engine, name);
    const column = (c) => `${q(c.name)} ${c.type_name}${c.nullable ? "" : " NOT NULL"}${c.auto ? (family(engine) === "mysql" ? " AUTO_INCREMENT" : engine === "postgres" ? " GENERATED BY DEFAULT AS IDENTITY" : "") : ""}${c.default ? ` DEFAULT ${c.default}` : ""}`;
    switch (a.type) {
      case "create_table": return [`CREATE TABLE ${q(a.name)} (\n${[...a.columns.map((c) => `  ${column(c)}`), ...(a.primary.length ? [`  PRIMARY KEY (${a.primary.map(q).join(", ")})`] : [])].join(",\n")}\n)`];
      case "rename_table": return [`ALTER TABLE ${q(a.name)} RENAME TO ${q(a.to)}`];
      case "truncate": return [`TRUNCATE TABLE ${q(a.name)}`];
      case "drop": return [`DROP ${a.kind === "view" ? "VIEW" : "TABLE"} ${q(a.name)}`];
      case "add_column": return [`ALTER TABLE ${q(a.table)} ADD COLUMN ${column(a.column)}`];
      case "change_column": return [`ALTER TABLE ${q(a.table)} CHANGE COLUMN ${q(a.before.name)} ${column(a.column)}`];
      case "drop_column": return [`ALTER TABLE ${q(a.table)} DROP COLUMN ${q(a.name)}`];
      case "create_index": return [`CREATE ${a.unique ? "UNIQUE " : ""}INDEX ${q(a.name)} ON ${q(a.table)} (${a.columns.map(q).join(", ")})`];
      case "drop_index": return [`DROP INDEX ${q(a.name)} ON ${q(a.table)}`];
      case "add_foreign_key": return [`ALTER TABLE ${q(a.table)} ADD CONSTRAINT ${q(`${a.table}_${a.columns[0]}_foreign`)} FOREIGN KEY (${a.columns.map(q).join(", ")}) REFERENCES ${q(a.to_table)} (${a.to_columns.map(q).join(", ")}) ON DELETE ${a.on_delete}`];
      case "drop_foreign_key": return [`ALTER TABLE ${q(a.table)} DROP FOREIGN KEY ${q(a.name)}`];
      case "create_database": return [`CREATE DATABASE ${q(a.name)}`];
      case "drop_database": return [`DROP DATABASE ${q(a.name)}`];
      case "create_schema": return [`CREATE SCHEMA ${q(a.name)}`];
      default: return [`DROP SCHEMA ${q(a.name)}`];
    }
  };

  /* Redis: names, kinds, seconds to live and what they hold. */
  const session = (n) => `harbour:session:${(n * 2_654_435_761 % 4_294_967_296).toString(16)}${(n * 40_503 % 65_536).toString(16)}`;
  const KEYS = [
    ["harbour:cart:1184", "hash", 5_400, { customer_id: "1184", currency: "EUR", items: '[{"product":42,"quantity":1},{"product":317,"quantity":2}]', coupon: "READER25", updated_at: "2026-11-27T10:58:41Z" }],
    ["harbour:cart:2071", "hash", 3_120, { customer_id: "2071", currency: "EUR", items: '[{"product":9,"quantity":1}]', updated_at: "2026-11-27T10:41:07Z" }],
    ["harbour:cache:shelf:fiction", "string", 840, '{"category":"fiction","count":128,"featured":[42,317,9,88],"generated_at":"2026-11-27T10:49:20Z","filters":{"format":["paperback","hardcover"],"in_stock":true}}'],
    ["harbour:cache:shelf:travel", "string", 312, '{"category":"travel","count":41,"featured":[12,77]}'],
    ["harbour:cache:rates", "string", 21_600, '{"base":"EUR","USD":1.0841,"GBP":0.8312,"DKK":7.4586}'],
    ["harbour:bestsellers:2026-11", "zset", null, [["The Glass Harbour", "412"], ["The Salt Road", "388"], ["Winter Cartography", "301"], ["A Field Guide to Fog", "266"], ["The Bee Ledger", "219"], ["Notes on Rivers", "174"]]],
    ["harbour:counter:orders", "string", null, "32480"],
    ["harbour:events", "stream", null, [["1795777361204-0", [["type", "order.paid"], ["order", "HB-32478"]]], ["1795777342117-0", [["type", "stock.low"], ["product", "88"], ["left", "2"]]], ["1795777301990-0", [["type", "order.created"], ["order", "HB-32480"]]]]],
    ["harbour:online", "set", null, ["1184", "2071", "644", "2930", "17", "1502"]],
    ["queues:default", "list", null, Array.from({ length: 23 }, (_, i) => `{"uuid":"${(i * 7_919).toString(16).padStart(8, "0")}","displayName":"App\\\\Jobs\\\\${pick(["SendReceipt", "SyncStock", "ResizeCover"], "j", i)}","attempts":0,"order":${32_480 - i}}`)],
    ["queues:default:reserved", "zset", null, [['{"displayName":"App\\\\Jobs\\\\SyncStock","attempts":1}', "1795777490"]]],
    ["queues:mail", "list", null, ['{"displayName":"App\\\\Jobs\\\\SendNewsletter","attempts":0}']],
    ...Array.from({ length: 140 }, (_, i) => [session(i + 1), "string", 7_200 - i * 31, `a:4:{s:6:"_token";s:40:"${"k".repeat(12)}";s:9:"_previous";a:1:{s:3:"url";s:44:"https://harbourbooks.example.com/shelves/${i}";}}`]),
  ].map(([name, kind, ttl, value]) => ({ name, kind, ttl, value }));
  const keyInfo = (k) => ({ name: k.name, kind: k.kind, ttl_ms: k.ttl === null ? null : k.ttl * 1000 });
  const glob = (pattern) => new RegExp(`^${pattern.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "i");
  const keyNamed = (name) => KEYS.find((k) => k.name === name) ?? fail("server", "This key is gone. It expired, or something deleted it.");
  const entriesOf = (k) => {
    const entry = (id, value, score = null, fields = []) => ({ id, value, score, fields });
    switch (k.kind) {
      case "hash": return Object.entries(k.value).map(([f, v]) => entry(f, v));
      case "list": return k.value.map((v, i) => entry(String(i), v));
      case "set": return k.value.map((v) => entry(v, v));
      case "zset": return k.value.map(([m, s]) => entry(m, m, s));
      case "stream": return k.value.map(([i, fields]) => entry(i, null, null, fields));
      default: return [entry(null, k.value)];
    }
  };
  const answer = (line, database) => {
    const [command, ...args] = line.trim().split(/\s+/);
    const say = (text, kind = "string", place = "") => ({ kind, place, text });
    const key = KEYS.find((k) => k.name === args[0]);
    switch (command.toUpperCase()) {
      case "PING": return [say("PONG", "status")];
      case "DBSIZE": return [say(String(database ? 0 : KEYS.length), "integer")];
      case "TTL": return [say(String(key ? (key.ttl ?? -1) : -2), "integer")];
      case "TYPE": return [say(key?.kind ?? "none", "status")];
      case "GET": return [key ? say(JSON.stringify(key.value)) : say("(nil)", "nil")];
      case "HGETALL": return key ? Object.entries(key.value).flatMap(([f, v], i) => [say(f, "string", `${i * 2 + 1})`), say(v, "string", `${i * 2 + 2})`)]) : [say("(empty array)", "empty")];
      case "ZREVRANGE": return (key?.value ?? []).slice(0, 5).flatMap(([m, s], i) => [say(m, "string", `${i * 2 + 1})`), say(s, "string", `${i * 2 + 2})`)]);
      case "LLEN": return [say(String(key?.value.length ?? 0), "integer")];
      case "SET": case "DEL": case "EXPIRE": return [say(command.toUpperCase() === "SET" ? "OK" : "1", command.toUpperCase() === "SET" ? "status" : "integer")];
      default: return [say(`ERR unknown command '${command}'`, "error")];
    }
  };

  const REFUSED = "Nothing answers at 127.0.0.1:3306. Check that the server runs and listens on this port, and that a firewall does not keep it closed.";
  const HOST_KEY = "This is the first connection to deploy@web-1.harbourbooks.example.com. Check that its key is the one you expect.";
  const NEEDS_ANSWER = "web-1.harbourbooks.example.com asks for something only you can give: \"Password\". Connect to it in a terminal. Leave it open and come back: the database goes through that same connection.";
  const job = (id, state, kind, title, more) => ({
    id, connection: "x", connection_name: "Shop database", database: "harbour_production", kind, title, path: kind === "export" ? `/Users/dev/Desktop/${title}.csv` : null, state,
    progress: { item: "", done: 0, total: null }, outcome: null, failure: null, started_at: NOW - 40, took_ms: 0, ...more,
  });
  const mask = (table, column, kind, confidence = "sure") => ({ rule: { schema: "", table, column, mask: kind }, confidence });
  const PEOPLE = {
    suggestions: [
      mask("customers", "name", "name"), mask("customers", "email", "email"), mask("customers", "phone", "phone"), mask("customers", "password", "password"), mask("customers", "remember_token", "token"),
      mask("addresses", "street", "address"), mask("addresses", "city", "city"), mask("addresses", "postcode", "postcode"),
      mask("orders", "billing_email", "email"), mask("orders", "notes", "text", "maybe"),
    ],
    skip: [{ schema: "", table: "sessions", reason: "Who is signed in now." }, { schema: "", table: "jobs", reason: "Work that would be done again here." }, { schema: "", table: "telescope_entries", reason: "A log." }],
    blocked: [{ schema: "", table: "webhook_calls", column: "payload", reason: "It holds JSON, which is not looked into." }],
    tables: [["customers", 3214], ["addresses", 4105], ["orders", 21480], ["order_items", 58200], ["products", 940], ["webhook_calls", 12044], ["sessions", 312], ["jobs", 18], ["telescope_entries", 164000]].map(([name, rows]) => ({ schema: "", name, rows })),
  };
  const report = (failed) => ({
    steps: failed === "key"
      ? [{ stage: "find", ok: false, detail: HOST_KEY }]
      : failed
      ? [{ stage: "find", ok: true, detail: "10.20.0.31" }, { stage: "reach", ok: true, detail: "port 5432" }, { stage: "encrypt", ok: true, detail: "TLS 1.3, certificate verified" }, { stage: "sign_in", ok: false, detail: 'password authentication failed for user "portal_ro"' }]
      : [{ stage: "find", ok: true, detail: "10.20.0.31" }, { stage: "reach", ok: true, detail: "port 3306" }, { stage: "encrypt", ok: true, detail: "TLS 1.3, certificate not checked" }, { stage: "sign_in", ok: true, detail: "harbour" }, { stage: "database", ok: true, detail: "harbour_production, 11 tables" }],
    server: failed ? null : { engine: "mysql", version: "8.4.7", user: "harbour", database: "harbour_production", encrypted: true },
    ssh_code: failed === "key" ? "host_key_unknown" : null,
    advice: failed === true ? "The username or the password is not the one the server knows. Check both, and that this user may sign in from this address." : null, took_ms: 184,
  });
  const forever = () => new Promise(() => {});
  let stop = () => {};

  const handlers = {
    db_open: ({ connection: id }) => {
      if (shot.db === "slow") return forever();
      if (shot.db === "refused") fail("connect", REFUSED);
      if (shot.db === "host_key") fail("host_key_unknown", HOST_KEY);
      if (shot.db === "needs_answer") fail("needs_answer", NEEDS_ANSWER);
      const c = connection(id);
      const server = { engine: c.engine, version: VERSION[c.engine], user: "harbour", database: c.database, encrypted: !c.ssh && !id.startsWith("local:") && c.engine !== "sqlite" };
      return { id, name: c.name, engine: c.engine, environment: c.environment, read_only: c.read_only, through_ssh: c.ssh, address: c.address, database: c.database, server };
    },
    db_close: () => null,
    db_test: () => report(shot.db === "host_key" ? "key" : shot.db === "test_fails"),
    db_ssh: ({ connection: id }) => globalThis.__VAULT?.items?.find((i) => i.id === id)?.data.ssh_id ?? null,
    db_link: () => "mysql://harbour@127.0.0.1/harbour_production",
    db_copy_link: () => 30,
    db_databases: ({ connection: id, sizes }) => {
      const c = connection(id);
      if (c.engine === "sqlite") return [{ name: "main", size: null, system: false, encoding: "UTF-8" }];
      const encoding = c.engine === "postgres" ? "UTF8, en_US.UTF-8" : "utf8mb4_unicode_ci";
      const system = c.engine === "postgres" ? ["postgres"] : ["information_schema", "mysql", "performance_schema", "sys"];
      // Here, the databases of the sites: the one of the site it is for with them.
      const mine = id.startsWith("local:") ? ["acme", "acme_shop", "crm", "invoicing", (id.split(":")[3] ?? "crm").replace(/-/g, "_")].sort() : [c.database, "harbour_archive", "warehouse", "analytics"];
      return [...new Set(mine.filter(Boolean)), ...system].map((name) => ({ name, size: sizes ? whole(900_000, 48_000_000, "dbs", name) : null, system: system.includes(name), encoding }));
    },
    db_objects: ({ connection: id }) => {
      const { engine } = connection(id);
      const schema = schemaOf(engine);
      if (shot.db === "empty") return { schemas: schema ? [schema] : [], tables: [], routines: [], triggers: [] };
      return {
        schemas: engine === "postgres" ? (shot.dbSchemas ? ["billing", "public"] : ["public"]) : [],
        tables: Object.entries(TABLES).map(([name, t]) => ({ schema: shot.dbSchemas && ["payments", "coupons"].includes(name) ? "billing" : schema, name, kind: t.view ? "view" : "table", rows: t.view || engine === "sqlite" ? null : t.count, size: engine === "sqlite" ? null : t.size, comment: engine === "sqlite" ? "" : t.comment })),
        routines: engine === "sqlite" ? [] : [{ schema, name: "next_order_number", kind: "function", arguments: "" }, { schema, name: "archive_orders", kind: "procedure", arguments: "older_than date" }],
        triggers: [{ schema, table: "orders", name: "orders_number_before_insert", timing: "BEFORE INSERT" }],
      };
    },
    db_names: ({ connection: id }) => Object.entries(TABLES).map(([table, t]) => ({ schema: schemaOf(connection(id).engine), table, columns: t.columns.map((c) => c.name) })),
    db_diagram: ({ connection: id }) => {
      const { engine } = connection(id);
      const all = Object.keys(TABLES).map((name) => describe(name, engine)).sort((a, b) => a.name.localeCompare(b.name));
      return {
        tables: all.map((t) => ({ schema: t.schema, name: t.name, kind: t.kind, comment: engine === "sqlite" ? "" : (TABLES[t.name].comment ?? ""), columns: t.columns.map((c) => ({ name: c.name, type_name: c.type_name, nullable: c.nullable, comment: c.comment, primary: t.indexes.some((i) => i.primary && i.columns.includes(c.name)), unique: t.indexes.some((i) => i.unique && !i.primary && i.columns.length === 1 && i.columns[0] === c.name) })) })),
        links: all.flatMap((t) => t.foreign_keys), cut: false,
      };
    },
    db_users: ({ connection: id }) => (connection(id).engine === "postgres"
      ? [{ name: "portal", host: "", superuser: false, login: true, notes: ["create databases"] }, { name: "portal_ro", host: "", superuser: false, login: true, notes: [] }, { name: "postgres", host: "", superuser: true, login: true, notes: [] }, { name: "reporting", host: "", superuser: false, login: false, notes: [] }]
      : [{ name: "backup", host: "10.0.4.%", superuser: false, login: true, notes: [] }, { name: "harbour", host: "%", superuser: false, login: true, notes: [] }, { name: "root", host: "localhost", superuser: true, login: true, notes: [] }]),
    db_table: ({ connection: id, table }) => describe(table, connection(id).engine),
    db_definition: ({ connection: id, object }) => {
      const { engine } = connection(id);
      if (object.type === "table") return definition(object.name, engine);
      if (object.type === "trigger") return "CREATE TRIGGER orders_number_before_insert\nBEFORE INSERT ON orders\nFOR EACH ROW\nSET NEW.number = CONCAT('HB-', next_order_number());";
      return `CREATE ${object.kind.toUpperCase()} ${object.name}(${object.arguments})\nBEGIN\n  DELETE FROM orders\n  WHERE created_at < older_than AND status = 'delivered';\nEND;`;
    },
    db_page: async ({ connection: id, table, query }) => {
      if (shot.db === "slow_rows") return forever();
      if (shot.db === "lost") fail("needs_answer", NEEDS_ANSWER);
      const { engine } = connection(id);
      const { rows, cells } = matching(table, query, engine);
      const t = describe(table, engine);
      const page = rows.slice(query.offset, query.offset + query.limit);
      const at = t.key.kind === "none" ? [] : t.key.columns.map((c) => t.columns.findIndex((x) => x.name === c));
      return clone({ table: t, page: { rows: page.map(cells), keys: page.map((r) => at.map((i) => cells(r)[i])), more: rows.length > query.offset + query.limit, sql: `SELECT * FROM ${quote(engine, table)}` } });
    },
    db_count: ({ connection: id, table, query }) => ({ rows: matching(table, query, connection(id).engine).rows.length, capped: false }),
    db_cell: ({ table, column }) => (table === "products" && column === "description" ? "A quiet book about the people who keep a small harbour working through the winter, told by the woman who runs its only shop. ".repeat(12) : "The whole value."),
    db_review: ({ connection: id, changes, ...place }) => changes.map((c) => sqlOf(place, connection(id).engine, c)),
    db_change: ({ table, changes }) => {
      if (shot.db === "refuse_change") return { change: 0, message: "Cannot delete or update a parent row: a foreign key constraint fails (`harbour`.`order_items`, CONSTRAINT `order_items_order_id_foreign`)" };
      const t = known(table);
      const mine = own(table);
      for (const c of changes) {
        const n = c.key && Number(c.key[0]);
        if (c.type === "delete") mine.gone.add(n);
        else if (c.type === "update") mine.edits[n] = { ...mine.edits[n], ...Object.fromEntries(c.values) };
        else mine.added.push(t.columns.map((column) => new Map(c.values).get(column.name) ?? (column.auto ? String(t.count + mine.added.length + 1) : (column.default?.replace(/^'|'$/g, "") ?? null))));
      }
      return null;
    },
    db_plan: plan,
    db_read_script: ({ text }) => statements(text),
    db_explain: ({ engine, sql, measure }) => `EXPLAIN ${measure ? "ANALYZE " : ""}${engine === "postgres" ? "" : ""}${sql}`,
    db_run: ({ connection: id, lane, statements: list, limit }) => {
      if (lane.startsWith("observe:")) return globalThis.__OBSERVE.rows(lane, list[0]);
      if (shot.db === "slow_query") {
        return new Promise((resolve) => {
          stop = () => resolve({ outcomes: [{ sql: list[0], sets: [], done: done(), error: { code: "cancelled", message: "Stopped.", server: null }, took_ms: 1500 }], transaction, database: null });
        });
      }
      const { engine } = connection(id);
      const outcomes = [];
      for (const sql of list) {
        outcomes.push(runOne(sql, engine, limit));
        if (outcomes[outcomes.length - 1].error) break;
      }
      return { outcomes, transaction, database: null };
    },
    db_cancel: () => stop(),
    db_close_lane: () => null,
    db_queries: () => (shot.db === "empty" ? [] : clone(saved)),
    db_save_query: ({ query }) => {
      const id = query.id || `q${saved.length + 10}`;
      saved = [...saved.filter((q) => q.id !== id), { ...query, id, updated_at: NOW }].sort((a, b) => a.name.localeCompare(b.name));
      return id;
    },
    db_delete_query: ({ id }) => { saved = saved.filter((q) => q.id !== id); return null; },
    db_suggest_masks: () => (shot.db === "nobody" ? { suggestions: [], skip: [], blocked: [], tables: [] } : clone(PEOPLE)),
    db_start: async ({ connection: id, database, task }) => {
      const copy = task.type === "copy";
      const at = { ...job(`job-${Date.now()}`, "running", task.type, copy ? database : "copy"), connection: id, database, path: null };
      const total = 264_310;
      for (const [i, item] of ["customers", "orders", "order_items", "order_items", "products"].entries()) setTimeout(() => globalThis.__EMIT("db-job", { ...at, progress: { item, done: Math.round((total * (i + 1)) / 6), total } }), 250 + i * 450);
      const failed = shot.db === "copy_fails";
      setTimeout(() => globalThis.__EMIT("db-job", {
        ...at, state: failed ? "failed" : "done", took_ms: 2900,
        outcome: failed ? null : { count: total, unit: "row", skipped: [], failed: 0, problems: [], masked: copy && task.options.masks?.length ? 31_480 : 0, notes: [] },
        failure: failed ? { message: "The connection was lost while reading order_items.", line: null, statement: null } : null,
      }), 2900);
      return at.id;
    },
    db_jobs: () => (shot.dbJobs
      ? [
        job("j1", "done", "export", "customers", { outcome: { count: 3_214, unit: "row", skipped: [], failed: 0, problems: [] }, took_ms: 640 }),
        job("j2", "failed", "import", "stock-november.csv", { failure: { message: "Incorrect integer value: 'n/a' for column 'stock'", line: 212, statement: null } }),
        job("j3", "running", "export", "harbour_production", { progress: { item: "order_items", done: 21_600, total: 58_200 } }),
      ]
      : []),
    db_stop_job: () => null,
    db_forget_job: () => null,
    db_inspect: () => ({ size: 18_402_113, first: ["DROP TABLE IF EXISTS `categories`", "CREATE TABLE `categories` (`id` bigint unsigned NOT NULL AUTO_INCREMENT, ...)", "INSERT INTO `categories` VALUES (1,'Fiction','fiction',NULL,10), ..."], database: "harbour", drops: ["drops the table categories", "drops the table customers", "drops the table orders", "drops the table products"] }),
    db_preview_csv: () => ({ delimiter: ",", rows: [["isbn", "title", "author", "price", "in stock"], ["978-1-420-00037-1", "The Salt Road", "Mira Castell", "14.90", "12"], ["978-1-388-00074-2", "Winter Cartography", "Hugo Dahl", "18.50", "4"], ["978-1-771-00111-3", "Notes on Rivers", "Ines Moreau", "11.00", "31"]] }),

    redis_databases: () => [{ index: 0, keys: KEYS.length }, { index: 1, keys: 1_204 }],
    redis_info: () => [
      ["Server", [["redis_version", "8.2.1"], ["redis_mode", "standalone"], ["os", "Linux 6.8.0 x86_64"], ["tcp_port", "6379"], ["uptime_in_seconds", "3715200"]]],
      ["Clients", [["connected_clients", "18"], ["blocked_clients", "2"]]],
      ["Memory", [["used_memory", "48721920"], ["used_memory_peak", "61865984"], ["maxmemory", "268435456"], ["maxmemory_policy", "allkeys-lru"]]],
      ["Stats", [["total_commands_processed", "88120455"], ["instantaneous_ops_per_sec", "214"], ["keyspace_hits", "5120931"], ["keyspace_misses", "402118"], ["evicted_keys", "0"], ["expired_keys", "91022"]]],
      ["Keyspace", [["db0", `keys=${KEYS.length},expires=145,avg_ttl=4120331`], ["db1", "keys=1204,expires=0,avg_ttl=0"]]],
    ],
    redis_scan: ({ database, scan }) => {
      if (shot.db === "empty") return { keys: [], cursor: null };
      const test = glob(scan.pattern);
      const list = database ? [] : KEYS.filter((k) => test.test(k.name) && (!scan.kind || k.kind === scan.kind));
      return { keys: list.map(keyInfo), cursor: null };
    },
    redis_entries: ({ key, page }) => {
      const k = keyNamed(key);
      const test = glob(page.pattern || "*");
      const entries = entriesOf(k).filter((e) => !page.pattern || test.test(e.id ?? ""));
      const length = k.kind === "string" ? k.value.length : entriesOf(k).length;
      return clone({ key: keyInfo(k), length, memory: 96 + JSON.stringify(k.value).length, encoding: { string: /^\d+$/.test(k.value) ? "int" : "raw", hash: "listpack", list: "quicklist", set: "intset", zset: "listpack", stream: "stream" }[k.kind], entries, cursor: null });
    },
    redis_entry: ({ key, id }) => entriesOf(keyNamed(key)).find((e) => e.id === id)?.value ?? null,
    redis_edit: ({ key, edit }) => {
      const put = (k, v) => {
        if (v.kind === "string" || v.kind === "json") k.value = v.value;
        else if (v.kind === "hash") k.value[v.field] = v.value;
        else if (v.kind === "list") k.value.splice(v.front ? 0 : k.value.length, 0, v.value);
        else if (v.kind === "set") k.value.push(v.member);
        else if (v.kind === "zset") k.value.push([v.member, v.score]);
        else k.value.unshift(["1795777400000-0", v.fields]);
      };
      if (edit.type === "create") {
        const empty = { string: "", hash: {} }[edit.value.kind] ?? [];
        const made = { name: key, kind: edit.value.kind, ttl: edit.ttl_ms === null ? null : edit.ttl_ms / 1000, value: empty };
        put(made, edit.value);
        KEYS.push(made);
      } else if (edit.type === "expire") keyNamed(key).ttl = edit.ttl_ms === null ? null : edit.ttl_ms / 1000;
      else if (edit.type === "rename") keyNamed(key).name = edit.to;
      else if (edit.type === "put") put(keyNamed(key), edit.value);
      else {
        const k = keyNamed(key);
        const ids = edit.type === "remove" ? edit.ids : [edit.id];
        if (k.kind === "hash") for (const i of ids) delete k.value[i];
        else if (k.kind === "list") k.value = k.value.filter((_, i) => !ids.includes(String(i)));
        else k.value = k.value.filter((e) => !ids.includes(Array.isArray(e) ? e[0] : e));
        if (edit.type === "replace") put(k, edit.value);
      }
      return null;
    },
    redis_delete: ({ keys }) => { for (const name of keys) { const at = KEYS.findIndex((k) => k.name === name); if (at >= 0) KEYS.splice(at, 1); } return keys.length; },
    redis_risk: ({ line }) => (/^\s*(flush|keys|shutdown|debug)/i.test(line) ? "danger" : /^\s*(set|del|expire|h?set|l?push|unlink|rename)/i.test(line) ? "write" : "read"),
    redis_complete: ({ start }) => ["DBSIZE", "DEL", "EXISTS", "EXPIRE", "GET", "HGET", "HGETALL", "HSET", "INCR", "INFO", "LLEN", "LRANGE", "PING", "SCAN", "SET", "SMEMBERS", "TTL", "TYPE", "XRANGE", "ZRANGE", "ZREVRANGE"].filter((c) => c.startsWith(start.toUpperCase())),
    redis_console: ({ database, line }) => answer(line, database),
  };
  globalThis.__MOCK_AREAS = { ...globalThis.__MOCK_AREAS, ...handlers };
})();
