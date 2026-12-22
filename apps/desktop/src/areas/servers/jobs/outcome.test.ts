import { describe, expect, it } from "vitest";

import { cleanOutput, deployHints, deployTimeout, errorOf, hideSecrets, outcomeOf, secretsOf } from "./outcome";

describe("errorOf", () => {
  it.each([
    ["the result's own error", "whatever", { error: "Port 3307 is taken" }, "Port 3307 is taken"],
    ["the first [ERROR] line", "Working\n[ERROR] No such app: shop\nbye", {}, "No such app: shop"],
    ["the line after the one of an older Cipi", "[ERROR] Stopped unexpectedly at deploy.sh:12 in _deploy_run()\n[ERROR] Build failed", {}, "Build failed"],
    ["git's reason", "x\nfatal: not a valid object name: main\ny", {}, "fatal: not a valid object name: main"],
    ["the last telling line", "Reading\nCould not lock\n✔ Ok\n", {}, "Could not lock"],
    ["Deployer's usage left out", "It broke\n  deploy [-p|--parallel] [-l|--limit LIMIT]", { error: "deploy [-p|--parallel] [-l]" }, "It broke"],
    ["the API's own limit", "a\n[cipi-api] Stopped after 60 minutes: too long\n", {}, "Stopped after 60 minutes: too long"],
    ["a cipi.yml that is not valid", "", { outcome: "invalid" }, "cipi.yml is not valid, so nothing was applied."],
    ["nothing at all", "", {}, "The job failed without saying why."],
  ])("finds %s", (_, output, result, said) => {
    expect(errorOf(output, result)).toBe(said);
  });

  it("says which step ran out of time", () => {
    const output = "task deploy:vendors\ntask node:build\nThe command \"npm run build\" exceeded the timeout of 300 seconds.";
    expect(deployTimeout(output)).toEqual({ step: "node:build", seconds: 300, build: true });
    expect(errorOf(output)).toBe("The build (node:build) ran for 5 minutes, the most it is given, and was stopped.");
    expect(deployHints(output)[0]).toContain("30 minutes, not 5");
  });
});

describe("outcomeOf", () => {
  it("knows a deploy that went live from one that did not", () => {
    const live = outcomeOf({ type: "app-deploy", status: "failed", exit_code: 1, output: "Successfully deployed!\n[WARN] Post-deploy: 1 of 2 failed\n" });
    expect(live.published).toBe(true);
    expect(live.error).toBe("The release is live, but cipi deploy exited with code 1 afterwards: Post-deploy: 1 of 2 failed");

    const dead = outcomeOf({ type: "app-deploy", status: "failed", output: "Permission denied (publickey)." });
    expect(dead.published).toBe(false);
    expect(dead.hints[0]).toContain("deploy key");
  });

  it("keeps the passwords out of the output", () => {
    const outcome = outcomeOf({
      type: "app-create",
      status: "completed",
      output: "Password: s3cret-pw\nURL: mysql://shop:s3cret-pw@localhost/shop",
      result: { ssh: { user: "shop", password: "s3cret-pw" }, database: { user: "shop", password: "other-pw" }, webhook: "https://example.com/hook" },
    });
    expect(outcome.output).not.toContain("s3cret-pw");
    expect(outcome.secrets.map((s) => [s.label, s.masked])).toEqual([
      ["SSH / SFTP user", false],
      ["SSH password", true],
      ["Database user", false],
      ["Database password", true],
      ["Webhook URL", false],
    ]);
  });

  it("reads what removing an engine leaves, and gives no secret for it", () => {
    const result = { action: "removed", engine: "mysql", server: "mariadb", databases: ["shop"], dumps: "/var/backups/x", data_kept: "/var/lib/mysql.old", apps_local: ["shop"], default: "pgsql" };
    expect(secretsOf(result)).toEqual([]);
    expect(outcomeOf({ status: "completed", result }).engineGone).toMatchObject({ label: "MariaDB", to: null, defaultEngine: "PostgreSQL", appsLocal: ["shop"] });
  });

  it("strips colours and hides the longest secret first", () => {
    expect(cleanOutput("\x1b[32m✓ Done\x1b[0m\r\nnext\n\n")).toBe("✓ Done\nnext");
    const rows = [{ label: "a", value: "abcdef", masked: true }, { label: "b", value: "x://abcdef@h", masked: true }];
    expect(hideSecrets("x://abcdef@h abcdef", rows)).toBe("•••••••• ••••••••");
  });
});
