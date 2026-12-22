/** What the one-time codes of a password are called. */
import type { CodeKey } from "./api";

/** The name of code `at` among `labels`. One alone needs none. */
export function codeName(labels: readonly string[], at: number): string {
  return labels[at] || (labels.length > 1 ? `One-time code ${at + 1}` : "One-time code");
}

/** What a site calls the account in the link of its QR code. */
export function labelIn(secret: string): string {
  const link = /^otpauth:\/\/totp\/([^?]*)(?:\?(.*))?$/i.exec(secret.trim());
  if (!link) return "";
  try {
    const [issuer, account] = decodeURIComponent(link[1] ?? "").split(/:(.*)/s);
    return (new URLSearchParams(link[2]).get("issuer") || (account ? issuer : "") || issuer || "").trim();
  } catch {
    return "";
  }
}

/** The lines of a form without the ones left empty. */
export const filledCodes = (codes: readonly CodeKey[]): CodeKey[] =>
  codes.map(({ label, secret }) => ({ label: label.trim(), secret: secret.trim() })).filter((code) => code.secret);
