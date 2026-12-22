import { describe, expect, it } from "vitest";

import { sshStep } from "./sshStep";

describe("sshStep", () => {
  it.each([
    ["host_key_unknown", "Check the key in SSH"],
    ["host_key_changed", "Check the key in SSH"],
    ["needs_answer", "Open the server in SSH"],
  ])("leads to the SSH connection for %s", (code, label) => {
    expect(sshStep(code, "a1b2")).toEqual({ path: "/vault/ssh/a1b2", label });
  });

  it.each([
    ["connect", "a1b2"],
    ["host_key_revoked", "a1b2"],
    ["", "a1b2"],
    [null, "a1b2"],
    ["host_key_unknown", null],
    [undefined, undefined],
  ])("leads nowhere for %s through %s", (code, sshId) => {
    expect(sshStep(code, sshId)).toBeNull();
  });
});
