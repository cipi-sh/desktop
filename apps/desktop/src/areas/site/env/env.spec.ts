import { describe, expect, it } from "vitest";

import { put } from "@/areas/servers/views/apps/env/text";

import { adviceOn, followed, missing, newAppKey } from "./advice";
import { constants, define, phpText, tablePrefix } from "./wpConfig";

describe("advice on a .env", () => {
  const url = "https://shop.test";
  const keys = (text: string): string[] => adviceOn(text, url, 2525, () => "base64:k").map((a) => a.key);

  it("says nothing of one that fits", () => {
    expect(keys(`APP_KEY=base64:x\nAPP_ENV=local\nAPP_URL=${url}/\nMAIL_MAILER=smtp\nMAIL_HOST=127.0.0.1\nMAIL_PORT=2525\n`)).toEqual([]);
  });
  it("finds what does not", () => {
    expect(keys("APP_KEY=\nAPP_ENV=production\nAPP_URL=http://localhost\nMAIL_MAILER=smtp\nMAIL_HOST=smtp.real.example\n")).toEqual(["APP_KEY", "APP_URL", "APP_ENV", "MAIL_HOST"]);
  });
  it("sends mail to the one Cipi reads, port and all", () => {
    let text = "MAIL_MAILER=log\n";
    const [first] = adviceOn(text, url);
    if (first) followed(first, (key, value) => (text = put(text, key, value)));
    expect(text).toBe("MAIL_MAILER=smtp\nMAIL_HOST=127.0.0.1\nMAIL_PORT=2525\n");
  });
  it("knows the port Cipi really listens on", () => {
    expect(adviceOn("MAIL_MAILER=smtp\nMAIL_HOST=127.0.0.1\nMAIL_PORT=1025\n", url, 2525).map((a) => [a.key, a.value])).toEqual([["MAIL_PORT", "2525"]]);
  });
  it("makes keys of 32 bytes", () => {
    expect(atob(newAppKey().slice(7))).toHaveLength(32);
  });
  it("lists what the example has more", () => {
    expect(missing("A=1\n", "A=\nB=2\n")).toEqual([{ key: "B", value: "2" }]);
  });
});

describe("wp-config.php", () => {
  const file = `<?php
define( 'DB_NAME', 'old' );
define('DB_PASSWORD', 'it\\'s); here' );
	define( "WP_DEBUG", false );
define( 'WP_HOME', getenv('HOME_URL') );
// define( 'X', 1 );
$table_prefix = 'shop_';

/* That's all, stop editing! Happy publishing. */
if ( ! defined( 'ABSPATH' ) ) {
	define( 'ABSPATH', __DIR__ . '/' );
}
require_once ABSPATH . 'wp-settings.php';
`;

  it("reads its constants", () => {
    expect(constants(file).map((c) => [c.key, c.kind, c.value])).toEqual([
      ["DB_NAME", "text", "old"], ["DB_PASSWORD", "text", "it's); here"], ["WP_DEBUG", "switch", "false"], ["WP_HOME", "code", "getenv('HOME_URL')"], ["ABSPATH", "code", "__DIR__ . '/'"],
    ]);
    expect(tablePrefix(file)).toBe("shop_");
  });
  it("changes one in place, and leaves the rest", () => {
    const next = define(file, "WP_DEBUG", "true");
    expect(next).toBe(file.replace(`define( "WP_DEBUG", false );`, "define( 'WP_DEBUG', true );"));
  });
  it("adds one above the line that says to stop", () => {
    const next = define(file, "WP_MEMORY_LIMIT", phpText("256M"));
    expect(next).toContain("define( 'WP_MEMORY_LIMIT', '256M' );\n\n/* That's all");
  });
  it("writes quotes so that they stay text", () => {
    const next = define(file, "DB_NAME", phpText("a'); system('x"));
    expect(constants(next)[0]).toMatchObject({ key: "DB_NAME", value: "a'); system('x" });
  });
});
