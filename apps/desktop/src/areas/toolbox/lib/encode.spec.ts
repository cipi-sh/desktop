import { describe, expect, it } from "vitest";

import { decode, encode, FORMS } from "./encode";

describe("encoding", () => {
  it("comes back as it was", () => {
    for (const { value } of FORMS) for (const text of ["", "a+b c", "caffè ☕️ <b>&amp;'\"</b>", "100%", "riga\nriga"]) expect(decode(value, encode(value, text)), `${value} ${text}`).toBe(text);
  });

  it("writes what PHP writes", () => {
    expect(encode("base64", "caffè")).toBe("Y2FmZsOo");
    expect(encode("base64url", "??>>")).toBe("Pz8-Pg");
    expect(encode("html", `<a href="x">it's</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;it&#039;s&lt;/a&gt;");
    expect(encode("unicode", "è")).toBe("\\u00e8");
  });

  it("reads Base64 in lines and without padding", () => {
    expect(decode("base64", "Y2Fm\nZsOo")).toBe("caffè");
    expect(decode("base64url", "Pz8-Pg")).toBe("??>>");
  });

  it("says what is wrong", () => {
    expect(() => decode("base64", "a*b")).toThrow("not Base64");
    expect(() => decode("base64", "/w==")).toThrow("not text");
    expect(() => decode("url", "%zz")).toThrow("%");
    expect(() => decode("hex", "abc")).toThrow("pairs");
  });

  it("does not run what it decodes", () => {
    expect(decode("html", "<img src=x onerror=alert(1)>&lt;b&gt;")).toBe("<img src=x onerror=alert(1)><b>");
  });
});
