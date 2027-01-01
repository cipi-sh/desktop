/** Text to what a machine wants, and back. All of it in UTF-8. */
export type Form = "base64" | "base64url" | "url" | "html" | "hex" | "unicode";

export const FORMS: readonly { value: Form; label: string }[] = [
  { value: "base64", label: "Base64" },
  { value: "base64url", label: "Base64 URL" },
  { value: "url", label: "URL" },
  { value: "html", label: "HTML" },
  { value: "hex", label: "Hex" },
  { value: "unicode", label: "\\u" },
];

export const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
export const fromUtf8 = (raw: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(raw);
export const toHex = (raw: Uint8Array): string => [...raw].map((b) => b.toString(16).padStart(2, "0")).join("");

export function toBase64(raw: Uint8Array, url = false): string {
  let binary = "";
  for (const b of raw) binary += String.fromCharCode(b);
  const out = btoa(binary);
  return url ? out.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : out;
}

/** Reads both alphabets, with or without the padding, and lines of any length. */
export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (!/^[A-Za-z0-9+/]*$/.test(clean) || clean.length % 4 === 1) throw new Error("This is not Base64.");
  return Uint8Array.from(atob(clean), (c) => c.charCodeAt(0));
}

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" };

export function encode(form: Form, text: string): string {
  switch (form) {
    case "base64":
      return toBase64(utf8(text));
    case "base64url":
      return toBase64(utf8(text), true);
    case "url":
      return encodeURIComponent(text);
    case "html":
      return text.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);
    case "hex":
      return toHex(utf8(text));
    case "unicode":
      return [...Array(text.length).keys()].map((i) => text.charCodeAt(i)).map((c) => (c > 126 || c < 32 ? `\\u${c.toString(16).padStart(4, "0")}` : String.fromCharCode(c))).join("");
  }
}

export function decode(form: Form, text: string): string {
  switch (form) {
    case "base64":
    case "base64url":
      try {
        return fromUtf8(fromBase64(text));
      } catch (error) {
        if (error instanceof TypeError) throw new Error("It is Base64, but of something that is not text.");
        throw error;
      }
    case "url":
      try {
        return decodeURIComponent(text.replace(/\+/g, " "));
      } catch {
        throw new Error("A % is not followed by two digits.");
      }
    case "html":
      // In a text area spaces and new lines at the start stay, and nothing runs.
      return new DOMParser().parseFromString(`<textarea>\n${text.replace(/</g, "&lt;")}</textarea>`, "text/html").querySelector("textarea")?.textContent ?? "";
    case "hex": {
      const clean = text.replace(/0x|[\s:,-]/gi, "");
      if (!/^([0-9a-f]{2})*$/i.test(clean)) throw new Error("These are not pairs of hexadecimal digits.");
      try {
        return fromUtf8(Uint8Array.from(clean.match(/../g) ?? [], (pair) => parseInt(pair, 16)));
      } catch {
        throw new Error("The bytes are not text.");
      }
    }
    case "unicode":
      return text.replace(/\\u\{([0-9a-f]{1,6})\}|\\u([0-9a-f]{4})/gi, (all, long: string | undefined, short: string | undefined) => {
        const code = parseInt(long ?? short ?? "", 16);
        return code > 0x10ffff ? all : long ? String.fromCodePoint(code) : String.fromCharCode(code);
      });
  }
}

/** Text a person would write, and not the bytes of something else. */
const readable = (text: string): boolean => /^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]+$/.test(text);

function opens(form: Form, text: string): boolean {
  try {
    const plain = decode(form, text);
    return plain !== text && readable(plain);
  } catch {
    return false;
  }
}

/** What a text is written in already, when that is plain to see. A word is never
 *  taken for Base64, even if its letters would do. */
export function guessForm(typed: string): Form | null {
  const text = typed.trim();
  if (/%[0-9a-f]{2}/i.test(text) && !/\s/.test(text) && opens("url", text)) return "url";
  if (/\\u([0-9a-f]{4}|\{[0-9a-f]+\})/i.test(text)) return "unicode";
  if (/&([a-z]{2,8}|#\d{2,6}|#x[0-9a-f]{2,5});/i.test(text) && opens("html", text)) return "html";
  const hex = text.replace(/^0x/i, "").replace(/[\s:]/g, "");
  if (/^([0-9a-f]{2}){4,}$/i.test(hex) && (/[a-f]/i.test(hex) || hex.length >= 20) && opens("hex", hex)) return "hex";
  const packed = text.replace(/[\r\n]+/g, "");
  if (packed.length < 8 || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(packed)) return null;
  const mixed = /[a-z]/.test(packed) && /[A-Z]/.test(packed);
  if (!(packed.endsWith("=") || (mixed && (/[0-9+/_-]/.test(packed) || packed.length >= 24))) || !opens("base64", packed)) return null;
  return /[-_]/.test(packed) ? "base64url" : "base64";
}
