import { parse } from "@/areas/servers/views/apps/env/text";

/** Something in a `.env` that does not fit how Cipi serves the site. */
export interface Advice {
  key: string;
  /** What is the matter, in a sentence. */
  text: string;
  /** What would put it right, or nothing when only the user knows. */
  value: string | null;
  tone: "bad" | "warn";
}

/** A new `APP_KEY`, as `artisan key:generate` makes it. */
export function newAppKey(): string {
  return `base64:${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))}`;
}

const LOCAL = /^(127\.0\.0\.1|localhost|::1)$/;

/** Where Cipi catches mail, until the engine says otherwise. */
export const MAIL_PORT = 2525;

/** Looks at the `.env` of a Laravel app served at `url`. */
export function adviceOn(text: string, url: string, mailPort = MAIL_PORT, key: () => string = newAppKey): Advice[] {
  const has = new Map(parse(text).entries.map((e) => [e.key, e.value]));
  const found: Advice[] = [];
  if (has.has("APP_KEY") && !has.get("APP_KEY")) {
    found.push({ key: "APP_KEY", text: "It is empty, so the app cannot encrypt sessions and cookies.", value: key(), tone: "bad" });
  }
  const at = has.get("APP_URL");
  if (at !== undefined && at.replace(/\/$/, "") !== url.replace(/\/$/, "")) {
    found.push({ key: "APP_URL", text: `The site is at ${url}. Links in mails and in the queue use this one.`, value: url, tone: "warn" });
  }
  if (has.get("APP_ENV") === "production") {
    found.push({ key: "APP_ENV", text: "This is your computer: in production mode errors are hidden and commands ask twice.", value: "local", tone: "warn" });
  }
  const mailer = has.get("MAIL_MAILER");
  const host = has.get("MAIL_HOST") ?? "";
  if (mailer === "smtp" && host && !LOCAL.test(host)) {
    found.push({ key: "MAIL_HOST", text: `Mail leaves through ${host}: a test may reach real people. Cipi catches what is sent to 127.0.0.1:${mailPort}.`, value: "127.0.0.1", tone: "warn" });
  } else if (mailer === "smtp" && has.get("MAIL_PORT") !== String(mailPort)) {
    found.push({ key: "MAIL_PORT", text: `Cipi catches mail on port ${mailPort}. With this one you do not read it in Mail.`, value: String(mailPort), tone: "warn" });
  } else if (mailer === "log" || mailer === "array") {
    found.push({ key: "MAIL_MAILER", text: "Mail is not sent anywhere. With smtp you read it in Mail.", value: "smtp", tone: "warn" });
  }
  return found;
}

/** Turns an advice into the change of the file, with what goes along with it. */
export function followed(advice: Advice, put: (key: string, value: string) => void, mailPort = MAIL_PORT): void {
  if (advice.value === null) return;
  put(advice.key, advice.value);
  if (advice.key === "MAIL_HOST" || advice.key === "MAIL_MAILER") {
    put("MAIL_HOST", "127.0.0.1");
    put("MAIL_PORT", String(mailPort));
  }
}

/** What `.env.example` names and the file does not. */
export function missing(text: string, example: string): { key: string; value: string }[] {
  const has = new Set(parse(text).entries.map((e) => e.key));
  return parse(example).entries.filter((e) => !has.has(e.key)).map(({ key, value }) => ({ key, value }));
}
