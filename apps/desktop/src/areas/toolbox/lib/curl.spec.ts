import { describe, expect, it } from "vitest";

import { readCurl, shellWords, toLaravelHttp } from "./curl";
import { toPhp } from "./data";

const laravel = (command: string): string => toLaravelHttp(readCurl(command), toPhp);

describe("curl to Laravel", () => {
  it("cuts words as a shell does", () => {
    expect(shellWords(`curl 'a b' "c \\"d\\"" e\\ f \\\n  $'g\\nh\\u00e8'`)).toEqual(["curl", "a b", 'c "d"', "e f", "g\nhè"]);
    expect(() => shellWords("curl 'a")).toThrow("quote");
  });

  it("writes a request with a token and JSON", () => {
    expect(laravel(`curl -X POST https://api.example.com/orders -H 'Authorization: Bearer abc' -H 'Content-Type: application/json' -H 'Accept: application/json' -d '{"qty": 2, "tags": ["a"]}'`)).toBe(
      "use Illuminate\\Support\\Facades\\Http;\n\n$response = Http::withToken('abc')\n    ->acceptJson()\n    ->post('https://api.example.com/orders', [\n        'qty' => 2,\n        'tags' => [\n            'a',\n        ],\n    ]);\n\n$response->throw()->json();",
    );
  });

  it("knows forms, files, users and queries", () => {
    expect(laravel("curl example.com/login -d user=me -d 'pass=a b'")).toMatch(/asForm\(\)[\s\S]*'user' => 'me'[\s\S]*'pass' => 'a b'/);
    expect(laravel("curl -F name=x -F 'photo=@/tmp/me.png;type=image/png' https://example.com")).toMatch(/attach\('photo', fopen\('\/tmp\/me.png', 'r'\), 'me.png'\)/);
    expect(laravel("curl -sSku me:secret https://example.com")).toMatch(/withBasicAuth\('me', 'secret'\)\s*->withoutVerifying\(\)\s*->get/);
    expect(readCurl("curl -G https://example.com/s -d q=1 --data-urlencode 'n=a b'").url).toBe("https://example.com/s?q=1&n=a%20b");
    expect(readCurl("curl -XDELETE --url=https://example.com/1").method).toBe("DELETE");
  });

  it("keeps a body it cannot turn into an array", () => {
    expect(laravel(`curl https://example.com -H 'Content-Type: application/json' -d '{"a":{}}'`)).toContain(`withBody('{"a":{}}', 'application/json')`);
    expect(laravel("curl https://example.com -H 'Content-Type: text/xml' -d '<a/>'")).toContain("withBody('<a/>', 'text/xml')");
  });

  it("says what it left out", () => {
    expect(readCurl("curl --fancy https://example.com").ignored).toEqual(["--fancy"]);
    expect(() => readCurl("wget https://example.com")).toThrow("curl");
    expect(() => readCurl("curl -s")).toThrow("address");
  });
});
