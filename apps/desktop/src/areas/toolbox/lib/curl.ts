import { readJson } from "./data";
import { toBase64, utf8 } from "./encode";

/** Reads a curl command, as browsers and API guides give it, and writes the
 *  same request for Laravel's HTTP client. */
export interface CurlRequest {
  method: string;
  url: string;
  headers: [string, string][];
  body: string | null;
  form: [string, string][];
  user: string | null;
  insecure: boolean;
  timeout: number | null;
  /** Options that were not understood. */
  ignored: string[];
}

/** Cuts a command as a shell does: quotes, `\`, and `$'…'`. */
export function shellWords(command: string): string[] {
  const out: string[] = [];
  let word: string | null = null;
  // Windows writes ^ at the end of a line, and `"^"` inside.
  const text = command.replace(/[\\^]\r?\n/g, " ");
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (/\s/.test(c)) {
      if (word !== null) out.push(word);
      word = null;
      continue;
    }
    word ??= "";
    const ansi = c === "$" && text[i + 1] === "'";
    if (c === "'" || c === '"' || ansi) {
      const quote = ansi ? "'" : c;
      let end = i + (ansi ? 2 : 1);
      let inside = "";
      for (; end < text.length && text[end] !== quote; end++) {
        if (text[end] === "\\" && (ansi || (quote === '"' && /["\\$`]/.test(text[end + 1] ?? "")))) {
          const next = text[++end]!;
          const unicode = ansi && next === "u" ? /^[0-9a-f]{4}/i.exec(text.slice(end + 1))?.[0] : null;
          if (unicode) {
            inside += String.fromCharCode(parseInt(unicode, 16));
            end += 4;
          } else inside += ansi ? ({ n: "\n", r: "\r", t: "\t" })[next] ?? next : next;
        } else inside += text[end];
      }
      if (end >= text.length) throw new Error("A quote is not closed.");
      word += inside;
      i = end;
    } else if (c === "\\" && i + 1 < text.length) word += text[++i];
    else word += c;
  }
  if (word !== null) out.push(word);
  return out;
}

const WITH_VALUE = new Set("-X --request -H --header -d --data --data-raw --data-binary --data-ascii --data-urlencode --json -F --form --form-string -u --user -A --user-agent -e --referer -b --cookie --url -m --max-time --connect-timeout -o --output --cacert -E --cert --key -x --proxy --resolve -w --write-out --retry -c --cookie-jar --max-redirs -T --upload-file".split(" "));

export function readCurl(command: string): CurlRequest {
  const words = shellWords(command.trim().replace(/^\$\s+/, ""));
  if (!/(^|\/)curl(\.exe)?$/.test(words.shift() ?? "")) throw new Error("Paste a command that starts with curl.");
  const r: CurlRequest = { method: "", url: "", headers: [], body: null, form: [], user: null, insecure: false, timeout: null, ignored: [] };
  const data: string[] = [];
  let get = false;
  let json = false;
  const queue = [...words];
  while (queue.length) {
    let option = queue.shift()!;
    if (!option.startsWith("-") || option === "-") {
      r.url ||= option;
      continue;
    }
    if (/^--[^=]+=/.test(option)) {
      const cut = option.indexOf("=");
      queue.unshift(option.slice(cut + 1));
      option = option.slice(0, cut);
    } else if (/^-[A-Za-z]./.test(option)) {
      // `-XPOST` has its value stuck to it, `-sSk` is three options.
      const [short, rest] = [option.slice(0, 2), option.slice(2)];
      queue.unshift(WITH_VALUE.has(short) ? rest : `-${rest}`);
      option = short;
    }
    const value = WITH_VALUE.has(option) ? (queue.shift() ?? "") : "";
    switch (option) {
      case "-X": case "--request": r.method = value.toUpperCase(); break;
      case "-H": case "--header": {
        const cut = value.indexOf(":");
        if (cut > 0) r.headers.push([value.slice(0, cut).trim(), value.slice(cut + 1).trim()]);
        break;
      }
      case "-d": case "--data": case "--data-raw": case "--data-binary": case "--data-ascii": data.push(value); break;
      case "--data-urlencode": {
        const cut = value.indexOf("=");
        data.push(cut < 0 ? encodeURIComponent(value) : `${value.slice(0, cut)}${cut ? "=" : ""}${encodeURIComponent(value.slice(cut + 1))}`);
        break;
      }
      case "--json": data.push(value); json = true; break;
      case "-F": case "--form": case "--form-string": {
        const cut = value.indexOf("=");
        r.form.push([value.slice(0, cut < 0 ? undefined : cut), cut < 0 ? "" : value.slice(cut + 1)]);
        break;
      }
      case "-u": case "--user": r.user = value; break;
      case "-A": case "--user-agent": r.headers.push(["User-Agent", value]); break;
      case "-e": case "--referer": r.headers.push(["Referer", value]); break;
      case "-b": case "--cookie": r.headers.push(["Cookie", value]); break;
      case "--url": r.url = value; break;
      case "-m": case "--max-time": r.timeout = Number(value) || null; break;
      case "-k": case "--insecure": r.insecure = true; break;
      case "-G": case "--get": get = true; break;
      case "-I": case "--head": r.method ||= "HEAD"; break;
      case "-L": case "--location": case "-s": case "--silent": case "-S": case "--show-error": case "-i": case "--include": case "-v": case "--verbose": case "-f": case "--fail": case "--compressed": case "--http2": case "--http1.1": case "-g": case "--globoff": case "-N": case "--no-buffer": break;
      default: r.ignored.push(option);
    }
  }
  if (!r.url) throw new Error("There is no address in the command.");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(r.url)) r.url = `http://${r.url}`;
  if (json) for (const name of ["Content-Type", "Accept"]) if (!find(r, name)) r.headers.push([name, "application/json"]);
  if (data.length) {
    if (get) r.url += (r.url.includes("?") ? "&" : "?") + data.join("&");
    else r.body = data.join(json ? "" : "&");
  }
  r.method ||= r.body !== null || r.form.length ? "POST" : "GET";
  return r;
}

/** A request as the Request tool sends it. */
export interface PlainRequest {
  url: string;
  method: string;
  headers: [string, string][];
  body: string | null;
}

const BOUNDARY = "----cipi-toolbox-form";

/** The same request in its plainest form: the user and the form of curl become
 *  the header and the body they stand for. `left` is what could not be kept. */
export function toPlain(r: CurlRequest): PlainRequest & { left: string[] } {
  const headers = [...r.headers];
  const left = [...r.ignored];
  let { body } = r;
  if (r.user !== null && !find(r, "authorization")) headers.push(["Authorization", `Basic ${toBase64(utf8(r.user))}`]);
  if (r.form.length) {
    const fields = r.form.filter(([, value]) => !/^[@<]/.test(value));
    left.push(...r.form.filter(([, value]) => /^[@<]/.test(value)).map(([name]) => `the file of ${name}`));
    body = `${fields.map(([name, value]) => `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`).join("")}--${BOUNDARY}--\r\n`;
    headers.push(["Content-Type", `multipart/form-data; boundary=${BOUNDARY}`]);
  } else if (body !== null && !find(r, "content-type")) headers.push(["Content-Type", "application/x-www-form-urlencoded"]);
  if (r.insecure) left.push("--insecure");
  return { url: r.url, method: r.method, headers, body, left };
}

/** A request as a curl command, for a shell. */
export function toCurl({ url, method, headers, body }: PlainRequest): string {
  const quoted = (text: string): string => `'${text.replace(/'/g, "'\\''")}'`;
  const out = [`curl ${method === "GET" && !body ? "" : method === "HEAD" ? "--head " : `-X ${method} `}${quoted(url)}`, ...headers.map(([n, v]) => `-H ${quoted(`${n}: ${v}`)}`)];
  if (body) out.push(`--data-raw ${quoted(body)}`);
  return out.join(" \\\n  ");
}

const find = (r: CurlRequest, name: string): string | undefined => r.headers.find(([n]) => n.toLowerCase() === name.toLowerCase())?.[1];
const q = (text: string): string => `'${text.replace(/\\(?=\\|'|$)/g, "\\\\").replace(/'/g, "\\'")}'`;

/** The request with `Illuminate\Support\Facades\Http`. */
export function toLaravelHttp(r: CurlRequest, toPhp: (data: never, depth?: number) => string): string {
  const chain: string[] = [];
  const headers = r.headers.filter(([n]) => !/^(host|content-length|connection|accept-encoding)$/i.test(n));
  const take = (name: string): string | undefined => {
    const at = headers.findIndex(([n]) => n.toLowerCase() === name);
    return at < 0 ? undefined : headers.splice(at, 1)[0]![1];
  };
  const type = find(r, "content-type")?.toLowerCase() ?? "";
  const bearer = /^bearer\s+(.+)$/i.exec(find(r, "authorization") ?? "")?.[1];
  if (bearer) {
    take("authorization");
    chain.push(`withToken(${q(bearer)})`);
  }
  if (r.user !== null) {
    const [name = "", ...rest] = r.user.split(":");
    chain.push(`withBasicAuth(${q(name)}, ${q(rest.join(":"))})`);
  }
  if (/^application\/json$/i.test(find(r, "accept") ?? "")) {
    take("accept");
    chain.push("acceptJson()");
  } else if (find(r, "accept") === "*/*") take("accept");
  if (r.insecure) chain.push("withoutVerifying()");
  if (r.timeout) chain.push(`timeout(${r.timeout})`);

  /** What the last call sends, once it is known how far in it is written. */
  let data: ((depth: number) => string) | null = null;
  const method = r.method.toLowerCase();
  if (r.form.length) {
    take("content-type");
    const fields: Record<string, string> = {};
    for (const [name, value] of r.form) {
      const file = /^@([^;]+)/.exec(value)?.[1];
      if (file) chain.push(`attach(${q(name)}, fopen(${q(file)}, 'r'), ${q(file.split("/").pop() ?? file)})`);
      else fields[name] = value;
    }
    chain.push("asMultipart()");
    data = (depth) => toPhp(fields as never, depth);
  } else if (r.body !== null) {
    let read: unknown;
    if (type.includes("json") || !type) {
      try {
        read = readJson(r.body);
      } catch {
        read = undefined;
      }
    }
    // Empty objects and arrays look the same in PHP: those stay as they are.
    if (read && typeof read === "object" && !/\{\s*\}/.test(r.body)) {
      take("content-type");
      data = (depth) => toPhp(read as never, depth);
    } else if (!type || type.includes("x-www-form-urlencoded")) {
      take("content-type");
      chain.push("asForm()");
      const fields = Object.fromEntries(new URLSearchParams(r.body));
      data = (depth) => toPhp(fields as never, depth);
    } else {
      chain.push(`withBody(${q(r.body)}, ${q(take("content-type") ?? "application/json")})`);
    }
  }
  if (headers.length) chain.unshift(`withHeaders(${toPhp(Object.fromEntries(headers) as never)})`);
  const known = ["get", "post", "put", "patch", "delete", "head"].includes(method);
  // The first call is on the line of `Http::`, the others are further in.
  const sent = data?.(chain.length ? 1 : 0);
  chain.push(known ? `${method}(${q(r.url)}${sent ? `, ${sent}` : ""})` : `send(${q(r.method)}, ${q(r.url)}${sent ? `, ['json' => ${sent}]` : ""})`);
  return `use Illuminate\\Support\\Facades\\Http;\n\n$response = Http::${chain.join("\n    ->")};\n\n$response->throw()->json();`;
}
