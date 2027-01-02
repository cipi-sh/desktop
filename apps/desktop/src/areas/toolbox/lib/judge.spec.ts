import { describe, expect, it } from "vitest";

import type { Audit, DnsAnswer, Release } from "../api";
import { countLookups, hostOf, judgeMail, parents, portOf, readMail, readRegistration } from "./domain";
import { byUrgency, score, toMarkdown, type Finding } from "./findings";
import { folderOf, judgeAudit, judgeEnv, judgeVersions, releaseOf } from "./project";

const verdict = (list: Finding[], id: string): string | undefined => list.find((f) => f.id === id)?.verdict;
const txt = (kind: string, ...values: string[]): DnsAnswer => ({ kind, problem: null, records: values.map((value) => ({ name: "example.com", kind, ttl: 60, value })) });

describe("findings", () => {
  const list: Finding[] = [
    { id: "a", verdict: "pass", title: "Fine", weight: 2 },
    { id: "b", verdict: "warn", title: "So so", weight: 2 },
    { id: "c", verdict: "fail", title: "Broken", fix: "Mend it", weight: 1 },
    { id: "d", verdict: "info", title: "By the way", weight: 9 },
  ];
  it("add up by weight, and the worst comes first", () => {
    expect(score(list)).toBe(60);
    expect(score([list[3]!])).toBeNull();
    expect(byUrgency(list).map((f) => f.id)).toEqual(["c", "b", "d", "a"]);
    expect(toMarkdown("Shop", [{ id: "x", title: "Security", findings: list }])).toContain("## Security (60/100)\n\n- **Fix**: Broken\n  - What to do: Mend it");
  });
});

describe("hosts", () => {
  it("are found in whatever is pasted", () => {
    const hosts: Record<string, string> = {
      "https://user:pw@shop.example.com:8443/x": "shop.example.com",
      "https://example.com/@user": "example.com",
      "https://example.com?email=a@b.test": "example.com",
      "me@example.com": "example.com",
      "Example.com.": "example.com",
      "example.com:993": "example.com",
      "https://[::1]:443/": "::1",
    };
    for (const [typed, host] of Object.entries(hosts)) expect(hostOf(typed).replace(/[[\]]/g, ""), typed).toBe(host);
  });

  it("keep their port", () => {
    expect([portOf("example.com:993"), portOf("https://example.com:8443/x:1"), portOf("example.com"), portOf("[::1]:443"), portOf("https://a:1@b.test")]).toEqual([993, 8443, null, 443, null]);
  });
});

describe("mail", () => {
  const zone: Record<string, string[]> = {
    "_dmarc.example.com": ["v=DMARC1; p=none"],
    "a.example": ["v=spf1 include:b.example mx a:x.example ~all"],
    "b.example": ["v=spf1 ip4:192.0.2.0/24 include:a.example ~all"],
    "google._domainkey.example.com": ["v=DKIM1; k=rsa; p=MIIB"],
  };
  const ask = async (name: string): Promise<string[]> => zone[name] ?? [];

  it("takes the name out of what was pasted", () => {
    expect(["https://Shop.example.com/a?b", "me@example.com", "example.com.", "shop.test:8080"].map(hostOf)).toEqual(["shop.example.com", "example.com", "example.com", "shop.test"]);
    expect(parents("a.b.example.com")).toEqual(["a.b.example.com", "b.example.com", "example.com"]);
  });

  it("is read and judged", async () => {
    const mail = await readMail("example.com", [txt("MX", "20 b.example.", "10 a.example."), txt("TXT", "other", "v=spf1 include:a.example -all")], ask);
    expect(mail.mx.map((m) => m.host)).toEqual(["a.example", "b.example"]);
    expect(mail.lookups).toBe(5);
    expect(mail.dkim.map((d) => d.selector)).toEqual(["google"]);
    const found = judgeMail("example.com", mail);
    expect(["mx", "spf", "dkim", "dmarc"].map((id) => verdict(found, id))).toEqual(["pass", "pass", "pass", "warn"]);
  });

  it("finds what lets anybody send", async () => {
    const judged = async (...texts: string[]): Promise<string | undefined> => verdict(judgeMail("example.com", await readMail("example.com", [txt("TXT", ...texts)], async () => [])), "spf");
    expect(await judged("v=spf1 all")).toBe("fail");
    expect(await judged("v=spf1 a -all", "v=spf1 -all")).toBe("fail");
    expect(await judged("v=spf1 a")).toBe("warn");
    expect(await judged()).toBe("fail");
    expect(await countLookups("v=spf1 redirect=a.example", ask)).toBe(5);
  });
});

it("reads what a registry says", () => {
  const read = readRegistration({
    ldhName: "EXAMPLE.COM",
    status: ["client transfer prohibited"],
    events: [{ eventAction: "expiration", eventDate: "2027-08-13T04:00:00Z" }],
    entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["version", {}, "text", "4.0"], ["fn", {}, "text", "A Registrar"]]] }],
    nameservers: [{ ldhName: "A.NS.EXAMPLE" }],
  });
  expect(read).toMatchObject({ domain: "example.com", registrar: "A Registrar", locked: true, nameservers: ["a.ns.example"], since: null });
  expect(read?.expires?.getUTCFullYear()).toBe(2027);
  expect(readRegistration({ errorCode: 404 })).toBeNull();
});

describe("projects", () => {
  it("are the folder of whatever path is pasted", () => {
    const same = ["/srv/shop", "/srv/shop/", "'/srv/shop'", "/srv/shop/.env", "/srv/shop/composer.json", "file:///srv/shop/", "file:///srv/shop/artisan"];
    for (const path of same) expect(folderOf(path), path).toBe("/srv/shop");
    expect(folderOf("file:///srv/my%20shop")).toBe("/srv/my shop");
    expect(folderOf("file:///srv/100%")).toBe("/srv/100%");
    expect(folderOf("/")).toBe("/");
  });

  const now = Date.UTC(2026, 11, 28);
  const laravel: Release[] = [
    { cycle: "13", eol: "2028-03-17", support: "2027-09-30", releaseDate: "2026-03-17" },
    { cycle: "12", eol: "2027-02-24", support: "2026-08-13" },
    { cycle: "11", eol: "2026-03-12", support: "2025-09-03" },
    { cycle: "1", eol: true },
  ];

  it("tell which versions are looked after", () => {
    expect(releaseOf("12.4.1", laravel)?.cycle).toBe("12");
    expect(releaseOf("8.3", [{ cycle: "8.3", eol: false }])?.cycle).toBe("8.3");
    expect(releaseOf("9.1.0", laravel)).toBeNull();
    const judged = (version: string): Finding | undefined => judgeVersions([{ product: "laravel", name: "Laravel", version, from: "" }], new Map([["laravel", laravel]]), now)[0];
    expect(judged("13.1.0")?.verdict).toBe("pass");
    expect(judged("12.4.1")).toMatchObject({ verdict: "warn", fix: "Move to Laravel 13." });
    expect(judged("11.0.0")?.title).toBe("Laravel 11.0.0 is no longer supported");
    expect(judged("99.0.0")?.verdict).toBe("info");
  });

  it("compare the .env by name", () => {
    const env = { absent: false, missing: ["A"], unlisted: [], empty: ["B"], repeated: [], exposed: ["S"] };
    const found = judgeEnv(env);
    expect(["env-missing", "env-empty", "env-exposed", "env-unlisted"].map((id) => verdict(found, id))).toEqual(["fail", "warn", "fail", undefined]);
    expect(judgeEnv({ ...env, absent: true, exposed: [] }).map((f) => f.id)).toEqual(["env"]);
  });

  it("put the vulnerabilities of a package together", () => {
    const one = (more: object): Audit["advisories"][number] => ({ id: "GHSA-1", cve: null, summary: "Bad.", severity: "high", fixed: "1.9.0", package: { ecosystem: "Packagist", name: "a/b", version: "1.0.0", dev: false }, ...more });
    const found = judgeAudit({ asked: 9, private: 1, advisories: [one({}), one({ id: "GHSA-2", cve: "CVE-2026-1", severity: "low", fixed: "1.10.0" })] });
    expect(found[0]).toMatchObject({ verdict: "fail", title: "a/b 1.0.0: 2 known vulnerabilities", fix: "Update it to 1.10.0 or later: composer update a/b", examples: ["GHSA-1", "CVE-2026-1"] });
    expect(found[1]?.title).toContain("left out");
    expect(judgeAudit({ asked: 9, private: 0, advisories: [] })[0]?.verdict).toBe("pass");
    expect(judgeAudit({ asked: 0, private: 0, advisories: [] })[0]?.verdict).toBe("info");
  });
});
