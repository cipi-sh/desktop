import { describe, expect, it } from "vitest";

import type { FileEntry } from "./api";
import {
  address,
  algorithmLabel,
  crumbs,
  dateLabel,
  emptySshData,
  hslToHex,
  joinPath,
  lineCount,
  nameProblem,
  octal,
  parentOf,
  parseAddress,
  pasteable,
  permissions,
  shownEntries,
  sshCommand,
  sshProblems,
  timeLeft,
} from "./lib";

const entry = (name: string, extra: Partial<FileEntry> = {}): FileEntry => ({
  name,
  path: `/srv/${name}`,
  kind: "file",
  size: 1,
  modified: 1,
  mode: 0o644,
  owner: "cipi",
  group: "cipi",
  link: null,
  ...extra,
});

describe("addresses", () => {
  it("leaves out the usual port and an empty user", () => {
    expect(address({ username: "cipi", host: "web", port: 22 })).toBe("cipi@web");
    expect(address({ username: "", host: "web", port: 2222 })).toBe("web:2222");
  });

  it("writes the command, jumps included", () => {
    const target = { username: "cipi", host: "web", port: 2200 };
    expect(sshCommand(target, [{ username: "jump", host: "gate", port: 22 }])).toBe("ssh -J jump@gate -p 2200 cipi@web");
  });

  it.each([
    ["deploy@web.example.com", { host: "web.example.com", username: "deploy" }],
    ["deploy@web.example.com:2222", { host: "web.example.com", username: "deploy", port: 2222 }],
    ["ssh://deploy@web:2222/", { host: "web", username: "deploy", port: 2222 }],
    ["ssh web", { host: "web" }],
    ["ssh -p 2222 -i ~/.ssh/key deploy@web uptime", { host: "web", username: "deploy", port: 2222, key_file: "~/.ssh/key" }],
    ["ssh -p2222 -l deploy -A web", { host: "web", username: "deploy", port: 2222 }],
    ["cipi@[2001:db8::1]:22", { host: "2001:db8::1", username: "cipi", port: 22 }],
  ])("reads %s", (text, found) => {
    expect(parseAddress(text)).toEqual(found);
  });

  it.each(["", "web.example.com", "my web server", "two\nlines@host", "ssh"])("leaves %j alone", (text) => {
    expect(parseAddress(text)).toBeNull();
  });

  it("drops a port that cannot be", () => {
    expect(parseAddress("cipi@web:99999")).toEqual({ host: "web", username: "cipi" });
  });
});

describe("what is wrong with a connection", () => {
  it("asks for a host and a sane port", () => {
    expect(sshProblems({ ...emptySshData(), port: Number.NaN })).toEqual({
      host: expect.any(String),
      port: expect.any(String),
    });
    expect(sshProblems({ ...emptySshData(), host: "web" })).toEqual({});
    expect(sshProblems({ ...emptySshData(), host: "cipi@web" }).host).toContain("Only the host");
  });

  it("asks for the key it signs in with", () => {
    const data = { ...emptySshData(), host: "web" };
    expect(sshProblems({ ...data, auth: { method: "key", key_id: "" } }).key).toBeTruthy();
    expect(sshProblems({ ...data, auth: { method: "key_file", path: " ", passphrase: "" } }).key).toBeTruthy();
    expect(sshProblems({ ...data, auth: { method: "key", key_id: "k" } })).toEqual({});
  });
});

describe("files", () => {
  it("writes permissions both ways", () => {
    expect(permissions(0o755)).toBe("rwxr-xr-x");
    expect(permissions(0o600)).toBe("rw-------");
    expect(permissions(null)).toBe("");
    expect(octal(0o100644)).toBe("644");
    expect(octal(0o2755)).toBe("2755");
  });

  it("walks paths", () => {
    expect(parentOf("/srv/app")).toBe("/srv");
    expect(parentOf("/srv")).toBe("/");
    expect(joinPath("/", "srv")).toBe("/srv");
    expect(crumbs("/srv/app").map((c) => c.path)).toEqual(["/", "/srv", "/srv/app"]);
  });

  it("puts folders first and sorts numbers as numbers", () => {
    const entries = [entry("log10"), entry("log9"), entry("app", { kind: "folder" }), entry(".env")];
    const names = (descending: boolean, hidden = false) =>
      shownEntries(entries, { sort: { key: "name", descending }, hidden, query: "" }).map((e) => e.name);
    expect(names(false)).toEqual(["app", "log9", "log10"]);
    expect(names(true)).toEqual(["app", "log10", "log9"]);
    expect(names(false, true)).toContain(".env");
  });

  it("counts a link to a folder as a folder, and filters by name", () => {
    const entries = [entry("a"), entry("storage", { kind: "link", link: { target: "/x", kind: "folder" } })];
    const shown = (query: string) =>
      shownEntries(entries, { sort: { key: "size", descending: true }, hidden: true, query }).map((e) => e.name);
    expect(shown("")).toEqual(["storage", "a"]);
    expect(shown("STOR")).toEqual(["storage"]);
  });

  it("says why a name does not do", () => {
    expect(nameProblem("")).toBeTruthy();
    expect(nameProblem("a/b")).toContain("slash");
    expect(nameProblem("..")).toBeTruthy();
    expect(nameProblem("app", ["app"])).toContain("already");
    expect(nameProblem("new", ["app"])).toBeNull();
  });
});

describe("pasting", () => {
  it("counts lines without the last line end", () => {
    expect(lineCount("one")).toBe(1);
    expect(lineCount("one\n")).toBe(1);
    expect(lineCount("one\r\ntwo\n")).toBe(2);
  });

  it("takes out what could press keys", () => {
    expect(pasteable("ls\u001b[201~\nrm\u0003\tx")).toBe("ls[201~\nrm\tx");
  });
});

describe("words", () => {
  it("names algorithms", () => {
    expect(algorithmLabel("ssh-ed25519")).toBe("Ed25519");
    expect(algorithmLabel("rsa-sha2-512")).toBe("RSA");
    expect(algorithmLabel("ecdsa-sha2-nistp384")).toBe("ECDSA P-384");
  });

  it("guesses the time left", () => {
    expect(timeLeft(1000, 0)).toBe("");
    expect(timeLeft(1000, 100)).toBe("10 s left");
    expect(timeLeft(90_000, 1000)).toBe("2 min left");
  });

  it("shows the year only when it is another one", () => {
    const now = new Date(2026, 10, 27);
    expect(dateLabel(new Date(2026, 10, 3, 9, 5).getTime() / 1000, now)).toBe("03 Nov, 09:05");
    expect(dateLabel(new Date(2024, 1, 3).getTime() / 1000, now)).toBe("03 Feb 2024");
    expect(dateLabel(null)).toBe("");
  });

  it("reads the theme's colours", () => {
    expect(hslToHex("0 0% 100%")).toBe("#ffffff");
    expect(hslToHex(" 150 18.8% 6.3%")).toBe("#0d1310");
    expect(hslToHex("red")).toBeNull();
  });
});
