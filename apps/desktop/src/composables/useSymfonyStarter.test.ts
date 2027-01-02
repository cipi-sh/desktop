import { effectScope, reactive } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/ipc/client", () => ({ IpcError: class extends Error {}, listTools: vi.fn(async () => []), availablePhp: vi.fn(), installPhpWithProgress: vi.fn(), installToolStreamed: vi.fn(), pollJobToEnd: vi.fn() }));
vi.mock("@/composables/useDaemon", () => ({ useDaemon: () => ({ refresh: vi.fn() }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

import { useSymfonyStarter } from "./useSymfonyStarter";
import { useToolPrereqs } from "./useToolPrereqs";

const scopes: ReturnType<typeof effectScope>[] = [];
afterEach(() => scopes.splice(0).forEach((s) => s.stop()));

function setup(php: string) {
  const basics = reactive({ name: "Shop", location: "/srv", php, secure: true });
  const scope = effectScope();
  scopes.push(scope);
  const starter = scope.run(() =>
    reactive(useSymfonyStarter(basics, { phpVersions: () => ["8.1", "8.3", "8.5"], defaultPhp: () => "8.1", prereqs: reactive(useToolPrereqs(() => true)), report: () => null })),
  );
  if (!starter) throw new Error("no starter");
  return { basics, starter };
}
const options = (starter: ReturnType<typeof setup>["starter"]) => (starter.buildSpec().framework as { options: unknown }).options;

describe("the Symfony starter", () => {
  it("makes a web app with a database in a file, and a first commit", () => {
    const { starter } = setup("8.5");
    expect(starter.buildSpec()).toEqual({ name: "Shop", parent_dir: "/srv", php: "8.5", secure: true, framework: { framework: "symfony", options: { kind: "web", database: "sqlite", git: true } } });
    expect(starter.commands).toEqual(["composer create-project symfony/skeleton shop", "composer require webapp"]);
    expect(starter.phases).not.toContain("Provisioning database");
    expect(starter.preferredPhp()).toBe("8.5");
  });

  it("offers the version with long-term support only where there is a newer one", () => {
    const { basics, starter } = setup("8.5");
    expect(starter.choosesVersion).toBe(true);
    starter.form.version = "7.4";
    expect(starter.commands[0]).toBe("composer create-project symfony/skeleton shop 7.4.*");
    expect(options(starter)).toMatchObject({ version: "7.4" });
    basics.php = "8.3";
    expect(starter.choosesVersion).toBe(false);
    expect(options(starter)).not.toHaveProperty("version");
  });

  it("has a database only with Doctrine", () => {
    const { starter } = setup("8.5");
    starter.form.database = "postgres";
    expect(starter.phases).toContain("Provisioning database");
    expect(starter.doneSummary).toBe("Symfony · Web app · PostgreSQL · PHP 8.5");
    starter.form.kind = "minimal";
    expect(options(starter)).toEqual({ kind: "minimal", git: true });
    expect(starter.phases).toEqual(["Preflight", "Scaffolding", "Configuring", "Registering", "Done"]);
    starter.form.kind = "api";
    starter.form.database = "later";
    expect(options(starter)).toEqual({ kind: "api", git: true });
  });
});
