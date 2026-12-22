/* What a server answers to the changes that are answered with something: a
 * password, a key, the records of a domain. The others only start a job (see
 * servers.js), and what is read is in servers-data.js. */
(() => {
  const api = (globalThis.__MOCK_SERVER_API ??= {});
  const HOST = { host: "mail.shop.example.com", port: 587, implicit: 465 };
  const records = (domain, selector, fresh) => [
    { id: "spf", status: fresh ? "warn" : "ok", title: "SPF", record: { name: domain, type: "TXT", value: "v=spf1 a:mail.shop.example.com ~all" }, detail: fresh ? "not in the DNS yet" : "this server may send for it" },
    { id: "dkim", status: fresh ? "warn" : "ok", title: "DKIM", record: { name: `${selector}._domainkey.${domain}`, type: "TXT", value: "v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAx7QzEXAMPLEONLYIDAQAB" }, detail: fresh ? "not in the DNS yet" : "the key in the DNS is the one that signs" },
    { id: "dmarc", status: "warn", title: "DMARC", record: { name: `_dmarc.${domain}`, type: "TXT", value: `v=DMARC1; p=quarantine; rua=mailto:dmarc@${domain}` }, detail: "none: the big mailboxes ask for one from bulk senders" },
    { id: "mx", status: "ok", title: "MX", record: null, detail: "replies and bounces go to mx.example.net" },
  ];
  Object.assign(api, {
    "GET /nginx/wildcards": ({ server }) => ({ active: true, file: "/etc/nginx/sites-available/~cipi-wildcard-guard", names: server.name === "web-01" ? [{ name: "crm.example.com", wildcard: "*.example.com", app: "console", wildcard_app: "shop", https: true, http3: false, sockets: ["tcp4", "tcp6"] }] : [] }),
    "GET /ssl/dns": () => [{ account: "default", provider: "cloudflare", certificates: ["*.shop.example.com"] }, { account: "example-org", provider: "cloudflare", certificates: [] }],
    "POST /sync/trust": () => ({ key: "ssh-ed25519 AAAA", changed: true }),
    "POST /sync/check": ({ body }) => (body.host === "198.51.100.42" ? { ok: true, host: body.host, port: body.port, cipi: "6.0.3", auto_passphrase: true, reason: null } : { ok: false, host: body.host, port: body.port, reason: "not-trusted" }),
    "POST /backups/destinations": ({ body }) => (body.type === "sftp" ? { ...body, public_key: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleExampleExampleExampleExample cipi-backup-" + body.name } : body),
    "GET /backups/destinations/:name/key": ({ params }) => ({ name: params.name, public_key: `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleExampleExampleExampleExample cipi-backup-${params.name}` }),
    "POST /backups/destinations/test": ({ body }) => (body.name === "box" ? { ok: false, output: "  box  u1234@u1234.your-storagebox.de:23  Permission denied (publickey)" } : { ok: true, output: "  s3   s3://example-backups  OK" }),
    "GET /backups/key": () => ({ key: "q8Vd2kLx0Rf7Tn3Yb6Wm1Pz9Hs4Gc5Ja8Ue2Io7Kl0Mn3Bv6Cx9Zq1Wd4Ef7Rt2Yu" }),
    "GET /mailer/domains/:domain": ({ params }) => ({ domain: params.domain, selector: "cipi2026", limit: 2000, users: [], records: records(params.domain, "cipi2026", false) }),
    "POST /mailer/domains": ({ body }) => ({ domain: body.domain, selector: "cipi2026", limit: body.limit, records: records(body.domain, "cipi2026", true), user: { user: `noreply@${body.domain}`, password: "EF4cZCJob39CkS6uKzycLFT9", ...HOST } }),
    "POST /mailer/domains/:domain/rotate": ({ params }) => ({ domain: params.domain, selector: "cipi261127", previous_selector: "cipi2026", records: records(params.domain, "cipi261127", true) }),
    "POST /mailer/users": ({ body }) => ({ user: body.user, password: "GCMI5jp40NPB004LLW750XaZ", ...HOST }),
    "POST /mailer/users/:user/password": ({ params }) => ({ user: params.user, password: "GCMI5jp40NPB004LLW750XaZ", ...HOST }),
    "POST /mailer/test": ({ body }) => ({ output: `Sent to ${body.to} from ${body.from}` }),
    "POST /storage/keys": ({ body }) => ({ id: "GKed5edcd5647af027147d4c91", name: body.name, secret: "f9d4789372f31254fb5d351b32f847fc6403cc4b8de1085ff366bd175673fef5" }),
    "GET /docker/services/:service/env": ({ params }) => ({ name: params.service, app_env: ["MAIL_MAILER=smtp", "MAIL_HOST=127.0.0.1", "MAIL_PORT=41003", "MAIL_ENCRYPTION=null"], env: { MP_MAX_MESSAGES: "500" } }),
    "GET /docker/services/:service/logs": ({ params, query }) => ({ output: Array.from({ length: 24 }, (_, i) => `2026-11-27T10:${String(36 + i).padStart(2, "0")}:12Z ${query.container ?? params.service}  ${i % 9 === 8 ? "WARN  slow answer: 1.8 s" : `INFO  request ${4100 + i} handled in ${12 + i} ms`}`).join("\n") }),
    "PUT /docker/staged/:service": ({ body }) =>
      body.compose.includes("privileged")
        ? { ok: false, errors: ["services.umami: privileged is not allowed"] }
        : { ok: true, containers: [{ service: "umami", image: "ghcr.io/umami-software/umami:postgresql-latest", build: false, ports: [{ container: 3000, protocol: "tcp" }] }, { service: "db", image: "postgres:16-alpine", build: false, ports: [] }] },
    "POST /docker/keys/:service": ({ params }) => ({ name: params.service, public_key: `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleExampleExampleExampleExample cipi-docker-${params.service}` }),
  });
})();
