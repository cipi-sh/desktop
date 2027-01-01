import {
  Binary, Braces, CalendarClock, CaseSensitive, Clock, Dices, FileDiff, FileLock, Fingerprint, FolderCheck, KeyRound, Link, LockKeyhole, Mails, Plug, QrCode, Regex,
  ScanSearch, Send, ShieldCheck, Terminal,
} from "lucide-vue-next";
import type { Component } from "vue";

/** A tool of the Toolbox: a page of its own, a row of the sidebar, a command. */
export interface Tool {
  id: string;
  title: string;
  /** What it is for, in one line. */
  hint: string;
  icon: Component;
  group: GroupId;
  /** Other words people look for it with. */
  keywords: string;
  /** What leaves this computer when it is used. Nothing, without it. */
  sends?: string;
  view: () => Promise<{ default: Component }>;
}

export type GroupId = "check" | "convert" | "make" | "try";

export const GROUPS: readonly { id: GroupId; title: string }[] = [
  { id: "check", title: "Check" },
  { id: "convert", title: "Convert" },
  { id: "make", title: "Generate" },
  { id: "try", title: "Try and read" },
];

export const TOOLS: readonly Tool[] = [
  { id: "site", title: "Site check", hint: "Security, speed, search, accessibility and privacy of a page, with what to do", icon: ScanSearch, group: "check", keywords: "scan audit seo headers performance a11y gdpr csp lighthouse", sends: "Only requests to the site itself.", view: () => import("./tools/SiteTool.vue") },
  { id: "project", title: "Project check", hint: "The .env next to its example, versions no longer supported, packages with known vulnerabilities", icon: FolderCheck, group: "check", keywords: "env composer npm audit eol end of life cve advisory", sends: "The names and versions of public packages go to osv.dev, and the names of the frameworks to endoflife.date.", view: () => import("./tools/ProjectTool.vue") },
  { id: "domain", title: "Domain and mail", hint: "DNS records, SPF, DKIM and DMARC, who registered it and until when", icon: Mails, group: "check", keywords: "dns whois rdap mx txt spf dkim dmarc nameserver", sends: "The name goes to the DNS service you choose, and to rdap.org.", view: () => import("./tools/DomainTool.vue") },
  { id: "certificate", title: "Certificate", hint: "Who signed the certificate of a host, for which names and until when", icon: ShieldCheck, group: "check", keywords: "ssl tls https expiry", sends: "Only a request to the host itself.", view: () => import("./tools/CertificateTool.vue") },
  { id: "request", title: "Request", hint: "Send a request to any address and read the answer, the headers, the redirects and the times", icon: Send, group: "check", keywords: "http headers redirect curl api postman status", sends: "Only the request you write.", view: () => import("./tools/RequestTool.vue") },
  { id: "ports", title: "Ports", hint: "Which program listens on a port of this computer, and whether a port of another one is open", icon: Plug, group: "check", keywords: "lsof netstat address already in use listen firewall", sends: "Only a connection to the computer you name.", view: () => import("./tools/PortsTool.vue") },

  { id: "encode", title: "Encode and decode", hint: "Base64, URL, HTML, hexadecimal and Unicode escapes", icon: Binary, group: "convert", keywords: "base64 urlencode htmlentities hex unicode", view: () => import("./tools/EncodeTool.vue") },
  { id: "json", title: "JSON and PHP", hint: "Tidy JSON, and turn it into a PHP array or back", icon: Braces, group: "convert", keywords: "format pretty minify array validate", view: () => import("./tools/JsonTool.vue") },
  { id: "curl", title: "cURL to Laravel", hint: "A curl command as a call of the Http facade", icon: Terminal, group: "convert", keywords: "http client guzzle api", view: () => import("./tools/CurlTool.vue") },
  { id: "time", title: "Dates", hint: "A timestamp or a date, written in every other form", icon: Clock, group: "convert", keywords: "timestamp date time epoch unix utc carbon", view: () => import("./tools/TimeTool.vue") },
  { id: "text", title: "Text", hint: "camelCase, snake_case and slugs; lines to sort, clean and count", icon: CaseSensitive, group: "convert", keywords: "camel snake kebab studly slug sort unique count words", view: () => import("./tools/TextTool.vue") },
  { id: "compare", title: "Compare", hint: "Two texts line by line, with what was added and what was removed", icon: FileDiff, group: "convert", keywords: "diff difference", view: () => import("./tools/CompareTool.vue") },

  { id: "keys", title: "Keys and ids", hint: "APP_KEY, secrets, passwords, UUID and ULID", icon: Dices, group: "make", keywords: "app key generate random token secret password uuid ulid", view: () => import("./tools/KeysTool.vue") },
  { id: "hash", title: "Hashes", hint: "MD5, SHA and HMAC of a text, and whether one matches", icon: Fingerprint, group: "make", keywords: "md5 sha1 sha256 sha512 hmac checksum webhook signature", view: () => import("./tools/HashTool.vue") },
  { id: "password", title: "Password hash", hint: "What Hash::make() stores, and whether a password matches it", icon: LockKeyhole, group: "make", keywords: "bcrypt argon2 password_hash verify", view: () => import("./tools/PasswordTool.vue") },
  { id: "qr", title: "QR code", hint: "Of an address, a text or a Wi-Fi network", icon: QrCode, group: "make", keywords: "qrcode wifi", view: () => import("./tools/QrTool.vue") },

  { id: "cron", title: "Cron", hint: "What a line of cron means, when it runs next, and how Laravel writes it", icon: CalendarClock, group: "try", keywords: "crontab schedule scheduler", view: () => import("./tools/CronTool.vue") },
  { id: "regex", title: "Regular expressions", hint: "What a pattern finds, and what it leaves after replacing", icon: Regex, group: "try", keywords: "regexp preg_match replace", view: () => import("./tools/RegexTool.vue") },
  { id: "jwt", title: "Token (JWT)", hint: "What is written in a JWT, and whether a secret signed it", icon: KeyRound, group: "try", keywords: "jwt json web token bearer decode claims", view: () => import("./tools/JwtTool.vue") },
  { id: "address", title: "Address", hint: "The parts of a URL, and its parameters to edit", icon: Link, group: "try", keywords: "url parse query string parameters link", view: () => import("./tools/AddressTool.vue") },
  { id: "chmod", title: "Permissions", hint: "755 and rwxr-xr-x, and what is right for a site", icon: FileLock, group: "try", keywords: "chmod octal unix file mode rwx", view: () => import("./tools/ChmodTool.vue") },
];

export const toolOf = (id: string): Tool | undefined => TOOLS.find((t) => t.id === id);
export const toolsOf = (group: GroupId): Tool[] => TOOLS.filter((t) => t.group === group);

/** The tools that answer to some words, the ones called that way first. */
export function findTools(words: string): Tool[] {
  const typed = words.toLowerCase().trim();
  const wanted = typed.split(/\s+/).filter(Boolean);
  const rank = (t: Tool): number => {
    const title = t.title.toLowerCase();
    if (title.startsWith(typed) || t.id === typed) return 0;
    if (title.includes(typed)) return 1;
    return t.keywords.split(" ").includes(typed) ? 2 : 3;
  };
  return TOOLS.filter((t) => {
    const text = `${t.title} ${t.hint} ${t.keywords}`.toLowerCase();
    return wanted.every((w) => text.includes(w));
  }).sort((a, b) => rank(a) - rank(b));
}
