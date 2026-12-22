# Proxies

A **reverse proxy** fronts an already-running service with a Cipi `.test`
address, so it gets the same DNS, HTTPS, and browser experience as a PHP site -
without Cipi running the service itself. Two shapes:

- A **whole-host proxy** maps a new host to a service: `reverb.test` → a Reverb,
  Node, Vite, or Docker service on some port.
- A **path rule** maps a path *on an existing site* to a service:
  `myapp.test/app` → a service, while every other path on `myapp.test` keeps
  being served by PHP. This is the same-origin setup Laravel Reverb wants
  (`wss://myapp.test/app`), so cookies and CORS just work.

`cipi-local proxy add`'s two forms are distinguished by argument count: two arguments
create a whole-host proxy, three attach a path rule to a site. `cipi-local proxy edit`
follows the same convention to change an existing proxy's upstream.

> [!TIP]
> **Looking for a path that maps to a *file* instead?**
>
> A proxy path rule forwards to a separate running service. To send unmatched URIs
> under a prefix to a file **inside the site** - a nested `api/index.php`, or
> `index.html` for a JavaScript SPA - use [`cipi-local route`](routes.md) instead. When a
> site has both on the same prefix, the proxy rule wins.

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local proxy add <NAME> <URL>` | Create a whole-host proxy (`<NAME>.test` → `<URL>`). | `cipi-local proxy add reverb http://localhost:8080` |
| `cipi-local proxy add <SITE> <PREFIX> <URL>` | Add a path rule: requests under `<PREFIX>` on `<SITE>.test` proxy to `<URL>`. | `cipi-local proxy add myapp /app http://127.0.0.1:8080` |
| `cipi-local proxy edit <NAME> <URL>` | Change a whole-host proxy's upstream; its domains, wildcards and HTTPS are kept. | `cipi-local proxy edit reverb http://localhost:8081` |
| `cipi-local proxy edit <SITE> <PREFIX> <URL>` | Change a path rule's upstream. | `cipi-local proxy edit myapp /app http://127.0.0.1:8081` |
| `cipi-local proxy remove <NAME>` | Remove a whole-host proxy. | `cipi-local proxy remove reverb` |
| `cipi-local proxy remove <SITE> <PREFIX>` | Remove a path rule from a site. | `cipi-local proxy remove myapp /app` |
| `cipi-local proxy list` | List every whole-host proxy and per-site path rule. | `cipi-local proxy list` |

```sh
# Whole-host: front a Reverb server on its own .test domain
cipi-local proxy add reverb http://localhost:8080
curl http://reverb.test/          # → the Reverb service

# Serve it over HTTPS - a proxy secures exactly like a site
cipi-local secure reverb
curl https://reverb.test/

# Path rule (the Reverb same-origin case): /app on an existing Laravel site
cipi-local proxy add myapp /app http://127.0.0.1:8080
# https://myapp.test/        → PHP (Laravel)
# https://myapp.test/app     → Reverb (websockets included)

# Point the path rule at a different port, keeping everything else
cipi-local proxy edit myapp /app http://127.0.0.1:8081

# List, then remove
cipi-local proxy list
cipi-local proxy remove myapp /app
cipi-local proxy remove reverb
```

A path rule inherits its parent site's TLS: securing `myapp` (`cipi-local secure
myapp`) also secures its `/app` rule. A whole-host proxy is secured on its own
name (`cipi-local secure reverb` / `cipi-local unsecure reverb`), exactly like a site.

## Names and domains

A whole-host proxy's name may be **dotted**, so the proxy's own address can be a
subdomain. Beyond that address, a proxy carries extra domains, subdomains, and
wildcards exactly as a site does, through the same
[`cipi-local domain`](domains.md) commands - pass the proxy name where a site name
would go.

```sh
# A dotted name gives the proxy a subdomain address of its own
cipi-local proxy add api.account http://127.0.0.1:9011
curl http://api.account.test/

# Extra domains and wildcards, exactly as for a site
cipi-local proxy add account-dev http://127.0.0.1:48087
cipi-local domain add account-dev custom-domain.test
cipi-local domain add account-dev '*.account-dev.test'
cipi-local domain primary account-dev custom-domain.test
```

`cipi-local proxy list` shows a customized proxy's domains on an indented line beneath
it, marking the primary when you have set one away from the default
`<name>.<tld>`. `cipi-local domain list` remains site-only.

## Upstreams

The upstream `<URL>` is `http://host:port` or `https://host:port`. The port is
required for anything but the default (`80`/`443`). For an `https://` upstream,
Cipi verifies the certificate for a genuine public host, but **skips
verification for a local host** (`localhost`, a loopback/private IP, or a
`.test` name) - self-signed dev backends are the norm there.

The request path is passed to the upstream **unchanged** (an nginx
`proxy_pass` with no trailing path), so a path rule's prefix reaches the
upstream too: `myapp.test/app/foo` → `<URL>/app/foo`. Cipi preserves the
original `Host` header and adds the usual `X-Forwarded-For`,
`X-Forwarded-Proto`, `X-Forwarded-Host`, and `X-Real-IP` headers. Websocket
(`Connection: Upgrade`) traffic is tunnelled through, so Reverb/Vite HMR work.

If the upstream is down, a proxied request returns **`502 Bad Gateway`** rather
than hanging.

## How a request routes

For an incoming host, Cipi resolves it to a site or a whole-host proxy, then:

- a **whole-host proxy** forwards every request to its upstream (no PHP);
- a **site** with a matching **path rule** forwards that request to the rule's
  upstream; every other path is served by PHP as usual. Matching is
  longest-prefix with path boundaries, so `/app` matches `/app` and `/app/x`
  but **not** `/apple`.

If a whole-host proxy's name collides with a real site's apex, the site wins and
the proxy is dropped. Every **other** contested domain is settled one domain at a
time: a domain added explicitly beats a claim on a default apex, and among equal
claims the earlier claimant wins - every site is considered before any proxy, and
proxies among themselves in config order. A proxy that loses one domain keeps its
others. [`cipi-local doctor`](diagnostics.md) reports each contested domain with its
winner and the claimants that lost it.

<details>
<summary>Client-side validation & guards</summary>

`proxy add` validates the upstream URL and, for a path rule, that the prefix
begins with `/`, before connecting - a malformed value fails with a usage error
(exit code `2`). The daemon rejects a target that would **loop back into Cipi**:
a `.test` host, or a loopback host on one of Cipi's own bound proxy ports. A
proxy name that collides with an existing site or proxy is rejected as
"already exists".

`proxy edit` validates exactly as `add`. An unknown proxy or path rule is
reported as not found, and a rejected edit leaves the existing upstream in
place. Rules a service manages (such as Reverb's `/app`) follow the service's
port and can't be edited directly; use `cipi-local service set-port <service> <port>`
instead. `proxy list` marks them `(managed by <service>)`.

</details>

## See also

- [HTTPS & Certificates](../guide/https.md) - how `secure` mints a trusted cert.
- [Reverse Proxies](../guide/proxies.md) - the guide-level walkthrough.
- [Domains](domains.md) - give a proxy or site more `.test` names.
- [Response headers](headers.md) - add headers such as `Access-Control-Allow-Origin` to a whole-host proxy.
