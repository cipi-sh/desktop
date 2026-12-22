import { describe, expect, it } from "vitest";

import { highest, moments, runs, stepOf, tickText, timeTicks, valueTicks, type Series } from "./scale";

describe("the axis of values", () => {
  it("starts at nought and ends at or above the highest value", () => {
    expect(valueTicks(87)).toEqual([0, 25, 50, 75, 100]);
    expect(valueTicks(0.3)).toEqual([0, 0.1, 0.2, 0.3]);
    expect(valueTicks(0)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it("keeps to whole numbers for things that are counted", () => {
    expect(valueTicks(3, "whole")).toEqual([0, 1, 2, 3]);
    expect(valueTicks(0, "whole")).toEqual([0, 1]);
  });

  it("steps in powers of two for bytes", () => {
    const MB = 1024 * 1024;
    expect(valueTicks(420 * MB, "bytes").map((n) => n / MB)).toEqual([0, 128, 256, 384, 512]);
  });

  it("holds a known limit, and gives way when it is passed", () => {
    expect(valueTicks(12, "tens", 100)).toEqual([0, 25, 50, 75, 100]);
    expect(valueTicks(180, "tens", 100).slice(-1)).toEqual([200]);
  });
});

describe("the axis of time", () => {
  it("marks round hours of the reader's clock", () => {
    const from = new Date(2026, 10, 27, 9, 7).getTime() / 1000;
    const ticks = timeTicks(from, from + 6 * 3600);
    expect(ticks.map((t) => tickText(t, 6 * 3600))).toEqual(["10:00", "11:00", "12:00", "13:00", "14:00", "15:00"]);
  });

  it("marks days over a week, and UTC days when the server counted them", () => {
    const from = Date.UTC(2026, 10, 1) / 1000;
    const ticks = timeTicks(from, from + 7 * 86_400, 8, true);
    expect(ticks).toHaveLength(8);
    expect(ticks.every((t) => t % 86_400 === 0)).toBe(true);
    expect(tickText(ticks[0], 7 * 86_400, true)).toBe("1 Nov");
  });
});

describe("the points", () => {
  const bar = (key: string, points: Series["points"]): Series => ({ key, label: key, ink: "blue", as: "bar", points });

  it("breaks a line where a value is missing or where time was skipped", () => {
    const line = runs([[0, 1], [60, 2], [120, null], [180, 3], [240, 4], [900, 5]], 60);
    expect(line.map((run) => run.map((p) => p[0]))).toEqual([[0, 60], [180, 240], [900]]);
  });

  it("piles bars up, and takes the peak of a line", () => {
    expect(highest([bar("a", [[0, 4], [60, 1]]), bar("b", [[0, 3], [60, 9]])])).toBe(10);
    const line: Series = { key: "ms", label: "ms", ink: "green", points: [[0, 4, 40]] };
    expect(highest([line])).toBe(4);
    expect(highest([{ ...line, peak: "highest" }])).toBe(40);
  });

  it("knows every moment once, and the step between them", () => {
    const all = [bar("a", [[120, 1], [60, 1]]), bar("b", [[60, 1], [180, 1]])];
    expect(moments(all)).toEqual([60, 120, 180]);
    expect(stepOf([bar("b", [[60, 1], [180, 1]])])).toBe(120);
  });
});
