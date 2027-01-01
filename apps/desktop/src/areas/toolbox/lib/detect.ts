import { readCron } from "./cron";
import { readCurl } from "./curl";
import { read } from "./data";
import { hostOf } from "./domain";
import { guessForm, type Form } from "./encode";
import { madeAt } from "./generate";
import { readToken } from "./jwt";
import { isHere, isPort, NOT_HTTP, USUAL, WITH_TLS } from "./ports";
import { folderOf } from "./project";
import { readPattern } from "./regex";
import { readMoment } from "./time";

/** Something to do with what was pasted. */
export interface Suggestion {
  /** The id of the tool. */
  tool: string;
  /** What the text looks like, after "Looks like": `a JWT`. */
  what: string;
  /** What the tool does with it, as on a button. */
  act: string;
  /** What the tool is given. */
  text: string;
}

type Reader = (text: string) => Suggestion[];

/** One thing it can be, and each tool for it, the best first. */
const as = (what: string, text: string, ...acts: [tool: string, act: string][]): Suggestion[] => acts.map(([tool, act]) => ({ tool, what, act, text }));

/** What a reader throws means that it is not that. */
function can<T>(reader: () => T): T | null {
  try {
    return reader();
  } catch {
    return null;
  }
}

const NAME = /^(?=.{4,253}$)(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z]\.?$/i;
/** `readme.md` and `app.php` are written like a domain, and are files. */
const FILE = /\.(php|phtml|lock|json|js|mjs|cjs|ts|tsx|jsx|vue|css|scss|html?|txt|ya?ml|xml|log|md|sql|csv|env|ini|conf|toml|png|jpe?g|gif|svg|webp|pdf|zip|gz|rb|py|go|rs|exe|dll|example|dist)$/i;
const isName = (text: string): boolean => NAME.test(text) && !FILE.test(text);
/** Names that only this computer knows: no registry and no DNS has them. */
const isLocal = (host: string): boolean => isHere(host) || /\.(test|localhost|local|internal)$/i.test(host);
const isAddress = (text: string): boolean => /^\d{1,3}(\.\d{1,3}){3}$/.test(text) && text.split(".").every((n) => Number(n) < 256);

const token: Reader = (text) => (/^(authorization:\s*)?(bearer\s+)?[\w-]+\.[\w-]+\.[\w-]*=*$/i.test(text) && can(() => readToken(text)) ? as("a JWT", text, ["jwt", "Read what it says"]) : []);

const curl: Reader = (text) => {
  if (!/^(\$\s*)?(\S*\/)?curl(\.exe)?\s/i.test(text)) return [];
  const url = can(() => readCurl(text))?.url.replace(/^http:\/\//, "");
  // `curl to laravel` is somebody looking for the tool.
  return url && /[.:/]|^localhost/.test(url) ? as("a curl command", text, ["curl", "Write it with Laravel's Http"], ["request", "Open it as a request"]) : [];
};

const password: Reader = (text) =>
  /^\$2[abxy]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(text)
    ? as("a bcrypt hash", text, ["password", "See whether a password matches it"])
    : /^\$argon2(id|i|d)\$v=\d+\$\S+\$\S+/.test(text)
      ? as("an Argon2 hash", text, ["password", "See whether a password matches it"])
      : [];

const data: Reader = (text) => {
  const json = as("JSON", text, ["json", "Tidy it, or turn it into a PHP array"], ["compare", "Compare it with another"]);
  const found = /^([[{]|<\?php|return\b|array\s*\(|\$\w+\s*=\s*(\[|array\s*\())/i.test(text) ? can(() => read(text)) : null;
  if (found?.from === "json") return json;
  if (found) return as("a PHP array", text, ["json", "Turn it into JSON"]);
  // JSON with a mistake in it is what one brings here to find the mistake.
  return /^(\{\s*["'}]|\[\s*[{["'])/.test(text) && /[:,]/.test(text) ? as("JSON with a mistake", text, ["json", "See where it breaks"]) : [];
};

const id: Reader = (text) => {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-([0-9a-f])[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/i.exec(text);
  if (uuid) return as("a UUID", text, ["keys", madeAt(text) ? "See when it was made" : "See what kind it is"]);
  return /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i.test(text) && /\d/.test(text) ? as("a ULID", text, ["keys", "See when it was made"]) : [];
};

const cron: Reader = (text) => {
  const nickname = /^@(yearly|annually|monthly|weekly|daily|midnight|hourly)\b/i.test(text);
  return (nickname || /^[\d*/,-]+\s+[\d*/,-]+\s+\S+\s+\S+\s+\S+/.test(text)) && can(() => readCron(text)) ? as("a line of cron", text, ["cron", "See what it means and when it runs"]) : [];
};

const USUAL_MODES = /^(400|440|444|500|550|555|600|640|644|660|664|666|700|711|744|750|755|770|775|777)$/;

const number: Reader = (text) => {
  if (!/^\d{2,16}$/.test(text)) return [];
  const mode = as("file permissions", text, ["chmod", "See who can do what"]);
  if (/^0[0-7]{3}$/.test(text)) return mode;
  const n = Number(text);
  const named = USUAL[n];
  const port = !text.startsWith("0") && isPort(n) && (text.length > 2 || named) ? as(named ? `the port of ${named}` : "a port", text, ["ports", "See what listens on it"]) : [];
  if (USUAL_MODES.test(text)) return [...mode, ...port];
  if (port.length) return /^[0-7]{3}$/.test(text) && !named ? [...port, ...mode] : port;
  return text.length >= 9 && text.length !== 11 && text.length !== 14 ? as("a timestamp", text, ["time", "Read it as a date"]) : [];
};

const DATE = [
  /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}([.,]\d+)?)?\s?(Z|[+-]\d{2}:?\d{2})?)?$/i,
  /^\d{1,2}[/.]\d{1,2}[/.]\d{4}([ ,]+\d{1,2}:\d{2}(:\d{2})?)?$/,
  /^(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+\d{1,2}[ -][a-z]{3}[a-z]*[ -]\d{2,4}\b/i,
];
const date: Reader = (text) => (DATE.some((d) => d.test(text)) && can(() => readMoment(text, true)) ? as("a date", text, ["time", "Write it in the other forms"]) : []);

const mode: Reader = (text) => (/^[-dl]?([r-][w-][xsStT-]){3}[@+.]?(\s+\d+\s.*)?$/.test(text) ? as("file permissions", text.split(/\s/)[0]!, ["chmod", "See who can do what"]) : []);

const DIGEST: Record<number, string> = { 32: "an MD5 hash", 40: "a SHA-1 hash", 64: "a SHA-256 hash", 128: "a SHA-512 hash" };
const digest: Reader = (text) => {
  const hex = /^(?:(?:md5|sha-?\d+)[=:]\s*)?([0-9a-f]+)$/i.exec(text)?.[1];
  const what = DIGEST[hex?.length ?? 0];
  return what ? as(what, text, ["hash", "See whether a text gives this hash"]) : [];
};

const mail: Reader = (text) => {
  const host = /^(?:mailto:)?[^\s@:/<>"]+@([^\s@/?]+)(\?.*)?$/i.exec(text)?.[1] ?? /^[^<>]*<[^\s@<>]+@([^\s@<>]+)>$/.exec(text)?.[1];
  return host && isName(host) ? as("an e-mail address", host, ["domain", "Check the mail of its domain"]) : [];
};

/** `/\d+/i`, and not `/srv/blog/`. */
const regex: Reader = (text) => {
  const inside = /^([/#~%])(.+)\1([imsxuADSUXJ]*)$/.exec(text);
  if (!inside) return [];
  const [, mark, pattern = "", flags] = inside;
  const plain = !/[\\^$*+?()[\]{}|]/.test(pattern);
  if (plain && (!flags || pattern.includes(mark!))) return [];
  return as("a regular expression", text, ["regex", can(() => readPattern(text, "")) ? "Try it on a text" : "See what is wrong with it"]);
};

const WEB = /^https?:$/;
const address: Reader = (text) => {
  if (/\s/.test(text) && !/^file:/i.test(text)) return [];
  if (/^file:\/\/\//i.test(text)) return folder(can(() => folderOf(text)) ?? "");
  const scheme = /^[a-z][a-z0-9+.-]*:\/\/[^/]/i.test(text);
  const bare = /^([^/?#]+)[/?#]/.exec(text)?.[1];
  if (!scheme && !(bare && !text.startsWith("/") && (isName(hostOf(bare)) || isHere(hostOf(bare)) || isAddress(hostOf(bare))))) return [];
  const url = can(() => new URL(scheme ? text : `https://${text}`));
  if (!url) return [];
  const encoded: Suggestion[] = guessForm(text) === "url" ? as("an address", text, ["encode", "Decode it"]) : [];
  if (!WEB.test(url.protocol)) return [...as("an address", text, ["address", "Take it apart"]), ...encoded];
  const site: [string, string] = ["site", "Check the page"];
  const parts: [string, string] = ["address", "Take it apart"];
  const request: [string, string] = ["request", "Open it as a request"];
  // An API is asked, a long query is read, and the rest are pages.
  const first = /(^|[./])(api|graphql|webhooks?)([./]|$)|\.(json|xml)$/i.test(`${url.hostname}${url.pathname}`) ? [request, parts, site] : url.search ? [parts, site, request] : [site, request, parts];
  return [
    ...as("an address", text, ...first),
    ...(url.protocol === "https:" ? as("an address", text, ["certificate", "Check its certificate"]) : []),
    ...(isLocal(url.hostname) || isAddress(url.hostname) || !url.hostname.includes(".") ? [] : as("an address", text, ["domain", "Check its domain and mail"])),
    ...encoded,
  ];
};

const folder: Reader = (text) => (/^(\/[^/*?{}|<>\n][^*?{}|<>\n]*|[a-z]:\\[^*?|<>\n]+)$/i.test(text) ? as("a folder", folderOf(text), ["project", "Check the project in it"]) : []);

const hostPort: Reader = (text) => {
  const [, host, digits] = /^(\[[0-9a-f:]+\]|[a-z0-9._-]+):(\d{1,5})$/i.exec(text) ?? [];
  const port = Number(digits);
  if (!host || !isPort(port) || !(host.startsWith("[") || isAddress(host) || /[a-z]/i.test(host)) || FILE.test(host)) return [];
  const what = "a host and its port";
  return [
    ...as(what, text, ["ports", isHere(host) ? "See what listens on it" : "See whether it is open"]),
    ...(NOT_HTTP.includes(port) ? [] : as(what, text, ["request", "Open it as a request"])),
    ...(WITH_TLS.includes(port) ? as(what, text, ["certificate", "Check its certificate"]) : []),
  ];
};

const domain: Reader = (text) => {
  if (isAddress(text)) return as("an IP address", text, ["ports", "See whether a port of it is open"], ["request", "Open it as a request"]);
  if (!isName(text)) return [];
  const host = hostOf(text);
  const site: [string, string] = ["site", "Check the page"];
  const certificate: [string, string] = ["certificate", "Check its certificate"];
  return isLocal(host) ? as("a local site", host, site, certificate, ["request", "Open it as a request"]) : as("a domain", host, ["domain", "Check its DNS and its mail"], site, certificate, ["ports", "See whether a port of it is open"]);
};

const WRITTEN: Record<Form, string> = { base64: "Base64", base64url: "Base64", url: "text encoded for a URL", html: "text with HTML entities", hex: "text in hexadecimal", unicode: "text with Unicode escapes" };
const encoded: Reader = (text) => {
  const form = guessForm(text);
  return form ? as(WRITTEN[form], text, ["encode", "Decode it"]) : [];
};

const lines: Reader = (text) => {
  const count = text.split("\n").length;
  return count > 1 ? as(`${count} lines of text`, text, ["text", "Sort, clean and count the lines"], ["compare", "Compare them with another text"], ["hash", "Get its hashes"]) : [];
};

/** The surest first: the first that knows the text is the one that is believed. */
const ONE_LINE: readonly Reader[] = [token, curl, password, data, id, cron, number, date, mode, digest, mail, regex, address, folder, hostPort, domain, encoded];
const MANY_LINES: readonly Reader[] = [curl, data, encoded, lines];

/** What a text looks like and what can be done with it, the best first. Nothing
 *  for plain words: those look for a tool. The text goes nowhere from here. */
export function detect(typed: string): Suggestion[] {
  const text = typed.trim();
  if (!text) return [];
  for (const reader of text.includes("\n") ? MANY_LINES : ONE_LINE) {
    const found = reader(text);
    if (found.length) return found;
  }
  return [];
}

/** What can be done with any text at all, when it is nothing known and no tool
 *  has that name. */
export const asText = (typed: string): Suggestion[] =>
  as("a text", typed.trim(), ["text", "Change its case, or count it"], ["encode", "Encode it"], ["hash", "Get its hashes"], ["qr", "Make a QR code of it"]);
