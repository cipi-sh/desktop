import { describe as about, expect, it } from "vitest";

import { commandOf, describe, nextRuns, readCron, toLaravel } from "./cron";

const from = new Date("2026-02-27T10:15:30Z");
const next = (line: string, n = 3): string[] => nextRuns(readCron(line), n, true, from).map((d) => d.toISOString().slice(0, 16));

about("cron", () => {
  it("finds the next times", () => {
    expect(next("*/5 * * * *")).toEqual(["2026-02-27T10:20", "2026-02-27T10:25", "2026-02-27T10:30"]);
    expect(next("0 3 * * *", 2)).toEqual(["2026-02-28T03:00", "2026-03-01T03:00"]);
    expect(next("30 9 * * mon-fri", 2)).toEqual(["2026-03-02T09:30", "2026-03-03T09:30"]);
    expect(next("0 0 29 2 *", 1)).toEqual(["2028-02-29T00:00"]);
    expect(next("@monthly", 1)).toEqual(["2026-03-01T00:00"]);
    expect(next("0 0 31 2 *")).toEqual([]);
  });

  it("takes either day when both are given, as cron does", () => {
    expect(next("0 0 1 * 1", 3)).toEqual(["2026-03-01T00:00", "2026-03-02T00:00", "2026-03-09T00:00"]);
    expect(next("0 0 */2 * 1", 2)).toEqual(["2026-03-09T00:00", "2026-03-23T00:00"]);
  });

  it("knows that Sunday is 0 and 7", () => {
    expect(readCron("0 0 * * 7").weekdays).toEqual([0]);
    expect(readCron("0 0 * * 5-7").weekdays).toEqual([0, 5, 6]);
    expect(readCron("5/20 * * * *").minutes).toEqual([5, 25, 45]);
  });

  it("says it in words", () => {
    const words: [string, string][] = [
      ["* * * * *", "Every minute"],
      ["*/5 * * * *", "Every 5 minutes"],
      ["0 * * * *", "Every hour"],
      ["15 * * * *", "At minute 15 of every hour"],
      ["0 3 * * *", "At 03:00, every day"],
      ["30 9 * * 1-5", "At 09:30, from Monday to Friday"],
      ["0 6,18 * * *", "At 06:00 and 18:00, every day"],
      ["0 0 1 1 *", "At 00:00, on day 1 of the month, in January"],
      ["*/10 9-17 * * *", "Every 10 minutes, from 09 to 17"],
      ["0 */6 * * *", "Every 6 hours"],
      ["0 0 1 * 1", "At 00:00, on day 1 of the month or on Monday"],
    ];
    for (const [line, text] of words) expect(describe(readCron(line)), line).toBe(text);
  });

  it("writes it for Laravel", () => {
    expect(toLaravel(readCron("*/5 * * * *"))).toContain("->everyFiveMinutes();");
    expect(toLaravel(readCron("30 3 * * *"))).toContain("->dailyAt('3:30');");
    expect(toLaravel(readCron("0 8 * * 1"))).toContain("->weeklyOn(1, '8:00');");
    expect(toLaravel(readCron("1,2 8 3 * 1"))).toContain("->cron('1,2 8 3 * 1');");
  });

  it("finds the artisan command of a whole line", () => {
    expect(commandOf("0 3 * * * cd /srv/shop && php artisan reports:send --daily >> /dev/null 2>&1")).toBe("reports:send --daily");
    expect(commandOf("* * * * * php artisan schedule:run")).toBeNull();
    expect(commandOf("*/5 * * * *")).toBeNull();
    expect(toLaravel(readCron("0 0 * * *"), "mail:send 'all'")).toBe("Schedule::command('mail:send \\'all\\'')->daily();");
  });

  it("says what is not five fields", () => {
    expect(() => readCron("5")).toThrow("1 field");
    expect(() => readCron("@reboot")).toThrow(/start/);
  });

  it("says which field is wrong", () => {
    expect(() => readCron("* * *")).toThrow("3 fields");
    expect(() => readCron("60 * * * *")).toThrow("minute");
    expect(() => readCron("0 0 * * 8")).toThrow("Sunday");
    expect(() => readCron("0 0 10-5 * *")).toThrow("day of the month");
    expect(() => readCron("*/0 * * * *")).toThrow();
  });
});
