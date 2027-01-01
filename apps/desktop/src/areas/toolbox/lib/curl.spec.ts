import { describe, expect, it } from "vitest";

import { readCurl, shellWords, toCurl, toLaravelHttp, toPlain } from "./curl";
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

  it("keeps the large numbers of a body", () => {
    expect(laravel(`curl https://example.com -H 'Content-Type: application/json' -d '{"id":12345678901234567890}'`)).toContain("12345678901234567890");
  });

  it("becomes a plain request, with its user and its form", () => {
    const { left, ...plain } = toPlain(readCurl("curl -u me:secret -F name=x -F 'note=a b' https://example.com"));
    expect(left).toEqual([]);
    expect(plain.headers).toContainEqual(["Authorization", "Basic bWU6c2VjcmV0"]);
    expect(plain.body).toContain("name");
    expect(toPlain(readCurl("curl -F 'photo=@me.png' https://example.com")).left.join()).toContain("photo");
  });

  it("is written back so that a shell reads the same", () => {
    const plain = { url: "https://example.com/it's", method: "POST", headers: [["X-Name", "O'Neil"]] as [string, string][], body: "a\nb" };
    const again = readCurl(toCurl(plain));
    expect([again.url, again.method, again.headers, again.body]).toEqual([plain.url, "POST", plain.headers, plain.body]);
  });

  it("says what it left out", () => {
    expect(readCurl("curl --fancy https://example.com").ignored).toEqual(["--fancy"]);
    expect(() => readCurl("wget https://example.com")).toThrow("curl");
    expect(() => readCurl("curl -s")).toThrow("address");
  });
});
