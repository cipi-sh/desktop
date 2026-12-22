import { str } from "./format";

/**
 * The channels a server can notify through: what each needs, and which of it
 * is secret. A secret never comes back from the server, so an empty secret
 * field of an existing channel means "keep the one you have".
 */
export interface ChannelField {
  name: string;
  label: string;
  type?: "text" | "password" | "number" | "select";
  placeholder?: string;
  optional?: boolean;
  hint?: string;
}
export interface ChannelType {
  type: string;
  label: string;
  about: string;
  fields: readonly ChannelField[];
}
export type Channel = Record<string, unknown> & { id: string; type: string; enabled?: boolean };

const webhook = (placeholder: string, hint?: string): ChannelField[] => [{ name: "url", label: "Webhook URL", type: "password", placeholder, hint }];
const SEVERAL = "One or more addresses, separated by commas.";

export const CHANNEL_TYPES: readonly ChannelType[] = [
  { type: "slack", label: "Slack", about: "A channel, through its incoming webhook", fields: webhook("https://hooks.slack.com/services/…", "In Slack: Apps, Incoming Webhooks.") },
  {
    type: "smtp",
    label: "Email (SMTP)",
    about: "Any SMTP server. One for each Cipi server",
    fields: [
      { name: "host", label: "SMTP host", placeholder: "smtp.example.com" },
      { name: "port", label: "Port", type: "number", placeholder: "587", optional: true },
      { name: "user", label: "Username" },
      { name: "password", label: "Password", type: "password" },
      { name: "from", label: "From", placeholder: "cipi@example.com" },
      { name: "to", label: "Send to", placeholder: "ops@example.com", hint: SEVERAL },
    ],
  },
  {
    type: "telegram",
    label: "Telegram",
    about: "A bot of yours, to a chat or a group",
    fields: [
      { name: "token", label: "Bot token", type: "password", placeholder: "123456:ABC-DEF…", hint: "From @BotFather." },
      { name: "chat_id", label: "Chat ID", placeholder: "-1001234567890", hint: "Send /start to the bot first. The ID of a group is negative." },
    ],
  },
  { type: "discord", label: "Discord", about: "A channel, through its webhook", fields: webhook("https://discord.com/api/webhooks/…", "In Discord: channel settings, Integrations, Webhooks.") },
  { type: "mattermost", label: "Mattermost", about: "A channel, through its incoming webhook", fields: webhook("https://chat.example.com/hooks/…") },
  { type: "googlechat", label: "Google Chat", about: "A space, through its incoming webhook", fields: webhook("https://chat.googleapis.com/v1/spaces/…") },
  {
    type: "ntfy",
    label: "ntfy",
    about: "Push to a phone",
    fields: [
      { name: "url", label: "Topic URL", type: "password", placeholder: "https://ntfy.sh/your-topic" },
      { name: "priority", label: "Priority", type: "select", optional: true, hint: "Urgent events are raised to high in any case." },
    ],
  },
  {
    type: "pushover",
    label: "Pushover",
    about: "Push to a phone",
    fields: [
      { name: "token", label: "Application token", type: "password" },
      { name: "user", label: "User or group key" },
    ],
  },
  {
    type: "resend",
    label: "Resend",
    about: "Email through Resend",
    fields: [
      { name: "api_key", label: "API key", type: "password", placeholder: "re_…" },
      { name: "from", label: "From", placeholder: "Cipi <alerts@example.com>", hint: "On a domain verified in Resend." },
      { name: "to", label: "Send to", placeholder: "ops@example.com", hint: SEVERAL },
    ],
  },
  {
    type: "ses",
    label: "Amazon SES",
    about: "Email through your AWS account",
    fields: [
      { name: "region", label: "Region", placeholder: "eu-west-1" },
      { name: "access_key", label: "Access key ID", placeholder: "AKIA…", hint: "Of an IAM user allowed ses:SendEmail." },
      { name: "secret_key", label: "Secret access key", type: "password" },
      { name: "from", label: "From", placeholder: "alerts@example.com", hint: "An identity verified in SES." },
      { name: "to", label: "Send to", placeholder: "ops@example.com", hint: `${SEVERAL} Verified too while SES is in its sandbox.` },
    ],
  },
  {
    type: "webhook",
    label: "Webhook",
    about: "A POST in JSON to an address of yours",
    fields: [
      { name: "url", label: "URL", type: "password", placeholder: "https://example.com/hooks/cipi", hint: "http:// is allowed for a receiver on a private network." },
      { name: "secret", label: "Signing secret", type: "password", optional: true, hint: "Adds X-Cipi-Signature, the HMAC-SHA256 of the body." },
    ],
  },
];

export const PRIORITIES = ["default", "min", "low", "high", "urgent"] as const;
/** The selector every server knows: failures and security events. */
export const URGENT = "urgent";

export const channelType = (type: string): ChannelType | undefined => CHANNEL_TYPES.find((t) => t.type === type);
const text = (v: unknown): string => (Array.isArray(v) ? v.map(String).join(", ") : str(v));

/** Where a channel sends, in one line, with nothing secret in it. */
export function channelTarget(c: Channel): string {
  const to = text(c.to);
  switch (c.type) {
    case "smtp":
      return `${to} through ${text(c.host)}${c.port ? `:${String(c.port)}` : ""}`;
    case "resend":
    case "ses":
      return `${to} from ${text(c.from)}`;
    case "telegram":
      return `Chat ${text(c.chat_id) || "unknown"}`;
    case "pushover":
      return `User ${text(c.user).slice(0, 6)}…`;
    case "webhook":
      return `${text(c.url)}${c.secret_set ? ", signed" : ""}`;
    case "ntfy":
      return `${text(c.url)}${c.priority && c.priority !== "default" ? `, ${text(c.priority)} priority` : ""}`;
    default:
      return text(c.url);
  }
}

/** Whether a secret of the channel is stored on the server already. */
export function isStored(c: Channel | null, field: ChannelField): boolean {
  if (!c || field.type !== "password") return false;
  return field.name === "url" || field.name === "password" || c[`${field.name}_set`] === true;
}

/** What the form starts from: what the server says, secrets empty. */
export function channelValues(type: string, c: Channel | null): Record<string, string> {
  return Object.fromEntries((channelType(type)?.fields ?? []).map((f) => [f.name, (f.type === "password" ? "" : text(c?.[f.name])) || (f.type === "select" ? "default" : "")]));
}

/** The kinds of events a channel takes, or null for everything. */
export function channelEvents(c: Channel | null): string[] | null {
  const events = Array.isArray(c?.events) ? [...new Set(c.events.filter((e): e is string => typeof e === "string"))] : [];
  return !events.length || events.includes("all") ? null : events;
}

/** Why a value cannot be sent, or null. The server checks the rest. */
export function channelProblem(type: string, field: ChannelField, value: string, stored: boolean): string | null {
  const v = value.trim();
  if (!v) return field.optional || stored ? null : `${field.label} is needed`;
  if (field.name === "url") {
    if (type === "ntfy" || type === "webhook") return /^https?:\/\/\S+$/.test(v) ? null : "It starts with https:// or http://";
    return /^https:\/\/\S+$/.test(v) ? null : "It starts with https://";
  }
  if (field.name === "chat_id") return /^-?\d+$/.test(v) ? null : "A number, negative for a group";
  if (field.name === "from" || field.name === "to") return v.includes("@") ? null : "An email address";
  if (field.name === "port") return /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 65535 ? null : "From 1 to 65535";
  return null;
}
