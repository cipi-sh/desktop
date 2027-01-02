/*
 * Fixtures for the Toolbox: see ../mock.js. Only what goes to the app itself is
 * here (requests, DNS, ports, files): the other tools work in the page.
 */
(() => {
  const fail = (code, message) => {
    throw { code, message };
  };
  const wait = (time) => new Promise((done) => setTimeout(done, time));
  const DAY = 86400;
  const now = () => Math.floor(Date.now() / 1000);

  const PAGE = `<!doctype html><html lang="en"><head><title>Acme Shop: boots for the hills</title><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="/favicon.svg">
<link rel="stylesheet" href="/build/assets/app-4f1c.css"><script type="module" src="/build/assets/app-9ab2.js"><\/script>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter"></head>
<body><header><a href="/"><svg></svg></a><a href="/boots">Boots</a></header><main><h1>Boots for the hills</h1>
<img src="/img/boot-1.jpg"><img src="/img/boot-2.jpg" alt="A brown boot" width="640" height="480"><h3>New this week</h3>
<form method="post" action="/newsletter"><input type="hidden" name="_token" value="x"><input type="email" name="email" placeholder="Your e-mail"><button>Join</button></form></main>
<footer><a href="/privacy">Privacy</a></footer></body></html>`;

  const certificate = (host, days = 63) => ({
    subject: null,
    issuer: host.endsWith(".test") ? "Cipi Local CA" : "Let's Encrypt",
    names: [host, `www.${host}`],
    from: now() - 27 * DAY,
    until: now() + days * DAY,
    key: "EC 256",
    sha256: "9f2c1d7be04a6c51f3387d20b9ce6a417fd25e0b83a94c6612de70fb5a18c3e4",
    trusted: true,
    problem: null,
  });

  const answer = (url, more = {}) => {
    const { hostname, protocol } = new URL(url);
    return {
      url, hops: [], status: 200, reason: "OK", version: "HTTP/2.0", headers: [["content-type", "text/html; charset=UTF-8"]], body: "", text: true,
      transferred: 0, size: 0, cut: false, timing: { first_byte: 84, total: 131 }, certificate: protocol === "https:" ? certificate(hostname) : null, ...more,
    };
  };

  const HEADERS = [
    ["server", "nginx"],
    ["content-type", "text/html; charset=UTF-8"],
    ["content-encoding", "gzip"],
    ["cache-control", "no-cache, private"],
    ["x-powered-by", "PHP/8.4.15"],
    ["strict-transport-security", "max-age=31536000; includeSubDomains"],
    ["x-frame-options", "SAMEORIGIN"],
    ["x-content-type-options", "nosniff"],
    ["set-cookie", "XSRF-TOKEN=eyJpdiI6; path=/; secure; samesite=lax"],
    ["set-cookie", "acme_session=eyJpdiI6; path=/; secure; httponly; samesite=lax"],
  ];
  const ORDERS =
    '{"data":[{"id":1042,"status":"paid","total":"189.00","currency":"EUR"},{"id":1041,"status":"sent","total":"74.50","currency":"EUR"}],"meta":{"page":1,"last":12}}';

  async function request({ ask }) {
    const url = /^https?:/.test(ask.url) ? ask.url : `https://${ask.url}`;
    const { pathname, protocol, hostname } = new URL(url);
    await wait(120);
    if (hostname === "nowhere.example") fail("unreachable_host", "There is no address for nowhere.example.");
    if (protocol === "http:" && !hostname.endsWith(".test")) {
      return answer(url, { status: 301, reason: "Moved Permanently", hops: [{ url, status: 301, to: url.replace("http:", "https:") }] });
    }
    if (pathname === "/") return answer(url, { headers: HEADERS, body: PAGE, size: 18420, transferred: 5310 });
    if (pathname === "/robots.txt") return answer(url, { headers: [["content-type", "text/plain"]], body: "User-agent: *\nDisallow:\n" });
    if (pathname.startsWith("/build/")) {
      return answer(url, { headers: [["content-type", "text/css"], ["cache-control", "public, max-age=31536000, immutable"]] });
    }
    if (pathname.startsWith("/api/")) {
      const headers = [["content-type", "application/json"], ["cache-control", "no-cache, private"], ["x-ratelimit-limit", "60"], ["x-ratelimit-remaining", "58"]];
      return answer(url, { headers, body: ORDERS, size: ORDERS.length, transferred: ORDERS.length });
    }
    return answer(url, { status: 404, reason: "Not Found" });
  }

  const ZONE = {
    A: [["203.0.113.10", 300]],
    AAAA: [["2001:db8::10", 300]],
    CNAME: [],
    MX: [["10 mx1.mail.example.", 3600], ["20 mx2.mail.example.", 3600]],
    NS: [["ada.ns.example.", 86400], ["bob.ns.example.", 86400]],
    TXT: [["v=spf1 include:_spf.mail.example ~all", 3600], ["site-verification=Xy12", 3600]],
    CAA: [['0 issue "letsencrypt.org"', 3600]],
    SOA: [["ada.ns.example. dns.example. 2391 10000 2400 604800 1800", 1800]],
  };
  const TEXTS = {
    "_dmarc.": "v=DMARC1; p=none; rua=mailto:dmarc@acme.example",
    "_spf.mail.example": "v=spf1 ip4:198.51.100.0/24 ip4:203.0.113.0/24 ~all",
    "google._domainkey.": "v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0",
  };

  async function dns({ name, kinds }) {
    await wait(60);
    const special = Object.entries(TEXTS).find(([start]) => name.startsWith(start));
    const inside = name.startsWith("_") || name.includes("._domainkey.");
    return kinds.map((kind) => {
      const found = inside ? (kind === "TXT" && special ? [[special[1], 3600]] : []) : (ZONE[kind] ?? []);
      return { kind, problem: null, records: found.map(([value, ttl]) => ({ name, kind, ttl, value })) };
    });
  }

  async function registration({ domain }) {
    await wait(200);
    if (domain.split(".").length > 2) return null;
    return {
      ldhName: domain,
      status: ["client transfer prohibited"],
      nameservers: [{ ldhName: "ada.ns.example" }, { ldhName: "bob.ns.example" }],
      events: [
        { eventAction: "expiration", eventDate: new Date((now() + 211 * DAY) * 1000).toISOString() },
        { eventAction: "registration", eventDate: "2016-04-02T09:00:00Z" },
      ],
      entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["fn", {}, "text", "Example Registrar"]]] }],
    };
  }

  const RELEASES = {
    laravel: [["13", "2028-03-17", "2027-09-30"], ["12", "2027-02-24", "2026-08-13"], ["11", "2026-03-12", "2025-09-03"]],
    php: [["8.5", "2029-12-31", "2027-12-31"], ["8.4", "2028-12-31", "2026-12-31"], ["8.3", "2027-12-31", "2025-12-31"]],
    vue: [["3", false, true], ["2", "2023-12-31", false]],
    livewire: [["4", false, true], ["3", false, true]],
  };

  const HOLDERS = [
    [80, 3557, "cipid", ["*"]],
    [443, 3557, "cipid", ["*"]],
    [1025, 3557, "cipid", ["127.0.0.1"]],
    [3306, 3610, "mariadbd", ["127.0.0.1"]],
    [5173, 8841, "node", ["::1"]],
    [6379, 3612, "valkey-server", ["127.0.0.1"]],
    [7000, 611, "ControlCenter", ["*"]],
    [8000, 9120, "php", ["127.0.0.1"]],
    [9000, null, null, ["127.0.0.1"]],
  ];

  async function knock({ port }) {
    await wait(150);
    if (port === 443 || port === 22) return { state: "open", millis: 24 };
    return { state: port === 80 ? "closed" : "silent" };
  }

  async function passwordHash({ algorithm, rounds }) {
    await wait(250);
    const cost = String(rounds).padStart(2, "0");
    return algorithm === "bcrypt"
      ? `$2y$${cost}$89lLrPPIl4i3syr.kE86EOmZr/op1vy6h/ULb1k3033enlYC9/5eW`
      : "$argon2id$v=19$m=65536,t=4,p=1$Sk9MUmhvLkFmamVBUUg1dg$zNIkU2r2iiLmGSffsW/xkavviylQbOk7QyyD9YTN8Sc";
  }

  function project({ path }) {
    if (!path.startsWith("/")) fail("not_found", "This folder is not there.");
    return {
      env: { absent: false, missing: ["STRIPE_SECRET"], unlisted: ["MAPS_KEY", "LEGACY_API_URL"], empty: [], repeated: [], exposed: [] },
      versions: [
        { product: "laravel", name: "Laravel", version: "12.41.0", from: "composer.lock" },
        { product: "livewire", name: "Livewire", version: "4.0.1", from: "composer.lock" },
        { product: "vue", name: "Vue", version: "3.5.13", from: "package-lock.json" },
      ],
      composer: true,
      lockfiles: ["package-lock.json"],
    };
  }

  async function audit() {
    await wait(400);
    return {
      asked: 214,
      private: 1,
      advisories: [
        {
          id: "GHSA-example-0001",
          cve: null,
          summary: "Example: a header is trusted where it should not be",
          severity: "moderate",
          fixed: "12.73.0",
          package: { ecosystem: "Packagist", name: "laravel/framework", version: "12.41.0", dev: false },
        },
      ],
    };
  }

  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    toolbox_request: request,
    toolbox_certificate: async ({ host }) => {
      await wait(200);
      if (!host.startsWith("expired")) return certificate(host);
      return { ...certificate(host, -12), trusted: false, problem: `The certificate of ${host} has expired.` };
    },
    toolbox_dns: dns,
    toolbox_registration: registration,
    toolbox_lifecycle: ({ product }) => RELEASES[product]?.map(([cycle, eol, support]) => ({ cycle, eol, support })) ?? null,
    toolbox_knock: knock,
    toolbox_listening: () => HOLDERS.map(([port, pid, program, addresses]) => ({ port, pid, program, addresses })),
    toolbox_password_hash: passwordHash,
    toolbox_password_verify: async ({ password }) => {
      await wait(250);
      return password === "secret" || password === "password";
    },
    toolbox_project: project,
    toolbox_audit: audit,
  };
})();
