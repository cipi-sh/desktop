import { describe, expect, it } from "vitest";

import { account, action, cell, column, connector, field, row, section } from "../testing";
import { inputOf, problemsIn, startValues } from "./form";
import { accountState, CATEGORIES, columnsThatFit, finds, iconOf, isIn, isIrreversible, nameAmong, nameOfRow, plainBadges } from "./look";
import { questionFor } from "./questions";
import { newestFor } from "./usePhp";
import { keepScope, scopeOf } from "./visits";
import { reword } from "./wording";

describe("the values of a form", () => {
  const fields = [
    field({ name: "name", label: "Name", required: true }),
    field({ name: "ttl", label: "TTL", type: "number", default: 1 }),
    field({ name: "proxied", type: "checkbox", default: "1" }),
    field({ name: "keys", type: "multiselect", required: true }),
    field({ name: "zone", type: "select", required: true }),
    field({ name: "data", type: "textarea" }),
  ];

  it("starts with what is known, else with the defaults", () => {
    expect(startValues(fields, { name: "web-01", keys: [1, 2], proxied: 0 })).toEqual({
      name: "web-01", ttl: "1", proxied: false, keys: ["1", "2"], zone: "", data: "",
    });
    expect(startValues(fields).proxied).toBe(true);
  });

  it("says what is missing by the name of the field", () => {
    const values = startValues(fields);
    expect(problemsIn(fields, values)).toEqual({ name: "Enter the name", keys: "Choose at least one", zone: "Choose one" });
    expect(problemsIn(fields, { ...values, name: "a", keys: ["1"], zone: "z", ttl: "1.5" })).toEqual({ ttl: "Enter a whole number" });
  });

  it("lets a stored secret stay empty, and keeps the capitals of an abbreviation", () => {
    const token = [field({ name: "token", label: "API token", required: true, secret: true })];
    expect(problemsIn(token, { token: " " })).toEqual({ token: "Enter the API token" });
    expect(problemsIn(token, { token: "" }, ["token"])).toEqual({});
  });

  it("sends an empty field as an empty text, and a text as it was written", () => {
    const values = { ...startValues(fields), name: " web ", data: " a\n" };
    expect(inputOf(fields, values)).toEqual({ name: "web", ttl: "1", proxied: true, keys: [], zone: "", data: " a\n" });
  });
});

describe("what wants its name typed", () => {
  const remove = action({ key: "delete", danger: true });

  it("is the deletion of what holds something: a server, a volume, a zone with records", () => {
    expect(isIrreversible(section({ key: "servers", icon: "server" }), remove)).toBe(true);
    expect(isIrreversible(section({ key: "volumes", icon: "circle-stack" }), remove)).toBe(true);
    expect(isIrreversible(section({ key: "projects", icon: "code", actions: [action({ key: "open", opens: "records" })] }), remove)).toBe(true);
  });

  it("is not a key, a record below a zone, or what only sounds dangerous", () => {
    expect(isIrreversible(section({ key: "keys", icon: "key" }), remove)).toBe(false);
    expect(isIrreversible(section({ key: "records", icon: "globe", parent: "zones" }), remove)).toBe(false);
    expect(isIrreversible(section({ key: "servers" }), action({ key: "rebuild", danger: true }))).toBe(false);
    expect(isIrreversible(section({ key: "servers" }), action({ key: "delete" }))).toBe(false);
  });

  it("is asked with the name, the rest with a question, and what is harmless not at all", () => {
    const servers = section({ key: "servers" });
    expect(questionFor(servers, action({ key: "delete", label: "Delete", danger: true }), "web-01")).toMatchObject({
      title: "Delete web-01?", body: "This cannot be undone.", action: "Delete", calm: false, name: "web-01",
    });
    const reboot = questionFor(servers, action({ key: "reboot", label: "Reboot", confirm: "Reboot the server?" }), "web-01");
    expect(reboot).toMatchObject({ title: "Reboot web-01?", body: "Reboot the server?", calm: true });
    expect(reboot).not.toHaveProperty("name");
    expect(questionFor(servers, action({ key: "poweron" }), "web-01")).toBeNull();
  });
});

describe("the name of a row", () => {
  const records = section({ key: "records", parent: "zones", columns: [column("type", "badge"), column("name", "mono"), column("content", "mono")] });
  const a = row("1", { type: "A", name: "example.com", content: "203.0.113.10" });
  const mx = row("2", { type: "MX", name: "example.com", content: "10 mx1.example.net" });
  const other = row("3", { type: "MX", name: "example.com", content: "20 mx2.example.net" });

  it("is its first word of its own, with the type of a record", () => {
    expect(nameOfRow(records, a)).toBe("A example.com");
    const findings = section({ key: "findings", columns: [column("severity", "badge"), column("title")] });
    expect(nameOfRow(findings, row("9", { severity: "High", title: "Weak cookie" }))).toBe("Weak cookie");
    expect(nameOfRow(findings, row("9", { severity: "High", title: "" }))).toBe("9");
  });

  it("says what sets it apart from another of the same name", () => {
    expect(nameAmong(records, a, [a, mx, other])).toBe("A example.com");
    expect(nameAmong(records, mx, [a, mx, other])).toBe("MX example.com (10 mx1.example.net)");
  });

  it("shows no square for badges that never have a colour", () => {
    expect([...plainBadges(records, [a, mx])]).toEqual(["type"]);
    const coloured = row("4", { type: cell("A", "green"), name: "x", content: "y" });
    expect([...plainBadges(records, [a, coloured])]).toEqual([]);
  });
});

describe("the look of a page", () => {
  it("takes as many columns as there is room for, and always the first", () => {
    const columns = Array.from({ length: 7 }, (_, i) => column(`c${i}`));
    expect(columnsThatFit(columns, 0, 60)).toBe(7);
    expect(columnsThatFit(columns, 200, 60)).toBe(1);
    expect(columnsThatFit(columns, 850, 60)).toBe(5);
    expect(columnsThatFit(columns, 4000, 60)).toBe(7);
  });

  it("splits what a provider said of an account into a word and the rest", () => {
    expect(accountState(account())).toEqual({ tone: "ok", word: "Connected", detail: "2 servers" });
    expect(accountState(account({ healthy: false, status: "Invalid token" }))).toEqual({ tone: "bad", word: "Refused", detail: "Invalid token" });
    expect(accountState(account({ healthy: false, status: "" })).word).toBe("Not checked");
  });

  it("finds a connector by what it does, also in its second group", () => {
    const flare = connector({ label: "Cloudflare", category: "dns", also_in: { storage: "R2 buckets" } });
    expect(finds(flare, "buckets cloud")).toBe(true);
    expect(finds(flare, "email")).toBe(false);
    expect([isIn(flare, "dns"), isIn(flare, "storage"), isIn(flare, "email")]).toEqual([true, true, false]);
  });

  // The catalogue lists only the groups it knows: without this one, Hub came
  // with cipi/gui 5.5.0 and was nowhere to be found.
  it("has the group and the icons of Hub, where the code is", () => {
    const hub = connector({ key: "hub", label: "Hub", icon: "branch", category: "code" });
    expect(CATEGORIES.filter(({ key }) => isIn(hub, key))).toEqual([{ key: "code", label: "Code" }]);
    for (const icon of [hub.icon, "activity", "list"]) expect(iconOf(icon), icon).not.toBe(iconOf("no such icon"));
  });
});

describe("small things", () => {
  it("takes the newest PHP the connectors run on", () => {
    expect(newestFor(["7.4", "8.2", "8.3", "8.10", "8.5"])).toBe("8.10");
    expect(newestFor(["7.4", "8.2"])).toBeNull();
    expect(newestFor(["8.4", "8.5", "8.6"], ["8.6"])).toBe("8.5");
    expect(newestFor(["8.2", "8.6"], ["8.6"])).toBe("8.6");
  });

  it("keeps a scope out of the address, and one name for the same", () => {
    const name = keepScope({ zone_id: "z1" });
    expect(keepScope({ zone_id: "z1" })).toBe(name);
    expect(keepScope({ zone_id: "z2" })).not.toBe(name);
    expect(scopeOf(name)).toEqual({ zone_id: "z1" });
    expect(scopeOf("nothing")).toBeNull();
  });

  it("says the texts of the web panel as this app would", () => {
    expect(reword("An address, or a server of the panel by its name.")).toBe("An address, or one of your servers by its name.");
    expect(reword("and the panel shows it once")).toBe("and Cipi shows it once");
    expect(reword("add the public IPv4 of the server the panel runs on")).toBe("add the public IPv4 of this computer");
    expect(reword("Where the Johnny panel answers")).toBe("Where the Johnny panel answers");
  });
});
