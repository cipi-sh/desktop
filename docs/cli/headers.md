# Response headers

A **response header** is a name and value Cipi adds to every response a site
or [whole-host proxy](proxies.md) serves. The usual reason is CORS: a frontend on
`app.test` calling an API on `api.test` needs the API to answer with
`Access-Control-Allow-Origin`.

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local header set <SITE> <NAME> <VALUE>` | Set a header on every response for the site or whole-host proxy. Setting a name it already has replaces it. | `cipi-local header set api Access-Control-Allow-Origin https://app.test` |
| `cipi-local header remove <SITE> <NAME>` | Remove a header by name (case-insensitive). | `cipi-local header remove api Access-Control-Allow-Origin` |
| `cipi-local header list [SITE]` | List custom response headers, optionally for one site or proxy. | `cipi-local header list api` |

`<SITE>` is a site name or a whole-host proxy name (dotted names such as
`api.account` work). If a site is linked or parked with the same name as a
proxy, the site takes the name over: commands then reach the site, and the
proxy's stored headers stay hidden until the site goes away.

```sh
# A frontend on app.test calling a backend on api.test
cipi-local header set api Access-Control-Allow-Origin https://app.test
cipi-local header set api Access-Control-Allow-Credentials true
curl -sI http://api.test/ | grep -i access-control

cipi-local header list api
cipi-local header remove api access-control-allow-credentials
```

Values containing spaces need quoting in the shell:
`cipi-local header set api Access-Control-Allow-Headers "Content-Type, Authorization"`.

## How headers are applied

A configured header **replaces** any header of the same name already on the
response, so it appears exactly once with your value. It is applied to every
response Cipi produces for the site, on every domain the site answers and
through a public share tunnel:

- PHP responses, whatever their status (including the app's own `404`s and its
  answers to `OPTIONS` requests);
- static files and directory index pages;
- Cipi's own error pages for the site, such as the `500` shown when PHP is not
  reachable;
- Cipi's redirects, including the HTTP to HTTPS redirect for a secure site;
- WebSocket handshakes.

The `401` password prompt of a [password-protected share](../guide/sharing.md#password-protection)
gets only your `Access-Control-*` headers, so a cross-origin caller can read
the `401`; every other header stays behind the password. A CORS preflight
(`OPTIONS`) is sent without credentials, so on a protected share it still
gets the `401` and the browser blocks the request.

Responses forwarded by a [proxy path rule](proxies.md) to a separate service are
left untouched. On a password-protected share, every response, proxy path rules
included, has its caching headers adjusted so the share's CDN never stores it.
Cipi also never answers a CORS preflight (`OPTIONS`) request itself; your app
answers it, and the configured headers are added to that answer.

> [!WARNING]
> **Configure CORS in one place**
>
> Because a configured header replaces the app's own value, an app that already
> sets the same header (for example Laravel's `HandleCors` middleware setting
> `Access-Control-Allow-Origin`) has its value replaced. Pick either Cipi or the
> app as the place CORS is configured, not both.

## Whole-host proxies

A [whole-host proxy](proxies.md) takes headers the same way, for example a Vite
or Node dev server on `frontend.test` that another local site calls:

```sh
cipi-local proxy add frontend http://localhost:5173
cipi-local header set frontend Access-Control-Allow-Origin https://app.test
curl -sI http://frontend.test/ | grep -i access-control
```

The header is added to every response for the proxy, on every domain, alias
and wildcard it answers: the upstream's own responses whatever their status,
the `502` Cipi returns when the upstream is down, the HTTP to HTTPS redirect for
a secure proxy, and WebSocket handshakes. A same-named header sent by the
upstream is replaced. The validation rules below are the same as for a site.
Removing the proxy removes its headers.

## Validation

The name must be a valid HTTP header name, and the value must be non-empty with
no control characters (a tab is allowed); surrounding spaces are trimmed.
Headers Cipi manages itself are refused: `Connection`, `Keep-Alive`,
`Transfer-Encoding`, `Upgrade`, `TE`, `Trailer`, `Content-Length`, `Host`, and
any name starting with `Proxy-`. So are headers whose replacement would break
the response: `Set-Cookie` (it would drop every cookie the app sets),
`Content-Encoding` and `Content-Range` (they describe the body bytes), and
`Location` (it would hijack redirects).

## Where headers are stored

In `cipi.toml`'s `[response_headers]` table (schema v25+), keyed by site name
for linked sites and by document root for parked ones, the same split
[`cipi-local route`](routes.md) uses. Whole-host proxy headers (schema v33+) live
under `[response_headers.proxy]`, keyed by proxy name. Headers survive a site being linked or unlinked,
and are dropped when its parked root is un-parked. Changes apply immediately; no
restart is needed.
