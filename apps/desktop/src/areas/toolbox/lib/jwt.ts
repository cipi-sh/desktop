import { fromBase64, fromUtf8, toBase64, utf8 } from "./encode";
import { hmac } from "./hash";

export interface Token {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  /** What was signed, and the signature. */
  signed: string;
  signature: string;
}

/** Reads a JSON Web Token. Reading is not checking: anybody can write one. */
export function readToken(text: string): Token {
  const clean = text.trim().replace(/^(authorization:\s*)?bearer\s+/i, "");
  const [header, payload, signature, ...rest] = clean.split(".");
  if (!header || !payload || signature === undefined || rest.length) throw new Error("A token has three parts with a dot between them.");
  const part = (raw: string, which: string): Record<string, unknown> => {
    try {
      const value = JSON.parse(fromUtf8(fromBase64(raw))) as unknown;
      if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
    } catch {
      // Told below, in the same words.
    }
    throw new Error(`The ${which} of the token cannot be read.`);
  };
  return { header: part(header, "first part"), payload: part(payload, "second part"), signed: `${header}.${payload}`, signature };
}

/** Whether the token was signed with this secret. Null when it is signed in a
 *  way that needs a public key. HS384 is SHA-512 cut short from another start,
 *  and is not here either. */
export function signedWith(token: Token, secret: string): boolean | null {
  const hash = ({ HS256: "sha256", HS512: "sha512" } as const)[String(token.header.alg)];
  if (!hash) return null;
  const keys = [utf8(secret)];
  // Laravel's own APP_KEY, which some packages use as it is and others decode.
  if (secret.startsWith("base64:")) keys.push(fromBase64(secret.slice(7)));
  return keys.some((key) => toBase64(hmac(hash, key, utf8(token.signed)), true) === token.signature.replace(/=+$/, ""));
}

export interface Standing {
  tone: "ok" | "warn" | "bad";
  text: string;
}

const NAMES: Record<string, string> = { iss: "Issued by", sub: "Subject", aud: "For", exp: "Expires", nbf: "Not before", iat: "Issued", jti: "Id", alg: "Signed with", typ: "Type", kid: "Key", scope: "Scopes", azp: "Client" };
export const claimName = (key: string): string => NAMES[key] ?? key;
export const claimTime = (key: string, value: unknown): Date | null => (["exp", "nbf", "iat", "auth_time"].includes(key) && typeof value === "number" ? new Date(value * 1000) : null);

/** Whether the token counts now, going by its dates. */
export function standing(token: Token, now = Date.now()): Standing {
  const { exp, nbf } = token.payload;
  if (String(token.header.alg).toLowerCase() === "none") return { tone: "bad", text: "It is not signed: anybody can have written it." };
  if (typeof exp === "number" && exp * 1000 <= now) return { tone: "bad", text: "It has expired." };
  if (typeof nbf === "number" && nbf * 1000 > now) return { tone: "warn", text: "It does not count yet." };
  if (exp === undefined) return { tone: "warn", text: "It never expires." };
  return { tone: "ok", text: "Its dates are good." };
}
