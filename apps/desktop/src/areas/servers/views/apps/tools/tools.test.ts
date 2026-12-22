import { describe, expect, it } from "vitest";

import { clean, commandProblem, isRisky, PRESETS, type Kind } from "./presets";

describe("a command for an app", () => {
  it("drops what the server puts in front of artisan", () => {
    expect(clean("artisan", "  php artisan  migrate --force ")).toBe("migrate --force");
    expect(clean("laravel", "php artisan about")).toBe("php artisan about");
  });

  it("says what the server refuses before asking it", () => {
    expect(commandProblem("artisan", "tinker")).toContain("over SSH");
    expect(commandProblem("laravel", "ls | wc")).toContain("without pipes");
    expect(commandProblem("laravel", "vim .env", ["ls", "npm"])).toBe("The server does not run vim from here.");
    expect(commandProblem("laravel", "npm ci", ["ls", "npm"])).toBeNull();
  });

  it("knows what throws data away", () => {
    expect(["migrate:fresh --force", "db:wipe", "down", "rm -rf storage", "wp db reset"].every(isRisky)).toBe(true);
    expect((Object.keys(PRESETS) as Kind[]).flatMap((kind) => PRESETS[kind]).filter(isRisky)).toEqual([]);
  });
});
