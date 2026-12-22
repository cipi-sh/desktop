import { describe, expect, it } from "vitest";

import { codeName, filledCodes, labelIn } from "./codes";

describe("one-time codes", () => {
  it("numbers only the ones without a name, when there are several", () => {
    expect(codeName([""], 0)).toBe("One-time code");
    expect(codeName(["Work"], 0)).toBe("Work");
    expect(codeName(["", "Backup"], 0)).toBe("One-time code 1");
    expect(codeName(["", "Backup"], 1)).toBe("Backup");
  });

  it.each([
    ["otpauth://totp/Example:jo@example.com?secret=ABC&issuer=Example%20Ltd", "Example Ltd"],
    ["otpauth://totp/Example%3Ajo@example.com?secret=ABC", "Example"],
    ["otpauth://totp/jo@example.com?secret=ABC", "jo@example.com"],
    ["otpauth://totp/?secret=ABC", ""],
    ["otpauth://totp/%E0%A4%A?secret=ABC", ""],
    ["JBSWY3DPEHPK3PXP", ""],
  ])("reads what %s is for", (secret, label) => {
    expect(labelIn(secret)).toBe(label);
  });

  it("leaves out empty lines", () => {
    expect(filledCodes([{ label: "x", secret: " " }, { label: " Work ", secret: " ABC " }])).toEqual([{ label: "Work", secret: "ABC" }]);
  });
});
