import { describe, expect, it } from "vitest";

import { keyToCheck } from "./hostKey";

describe("keyToCheck", () => {
  it.each(["host_key_unknown", "host_key_changed"])("leads to the SSH connection for %s", (code) => {
    expect(keyToCheck(code, "a1b2")).toBe("/vault/ssh/a1b2");
  });

  it.each([
    ["connect", "a1b2"],
    ["host_key_revoked", "a1b2"],
    ["", "a1b2"],
    [null, "a1b2"],
    ["host_key_unknown", null],
    [undefined, undefined],
  ])("leads nowhere for %s through %s", (code, sshId) => {
    expect(keyToCheck(code, sshId)).toBeNull();
  });
});
