import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { defineComponent, h, nextTick } from "vue";

import { linkCharts } from "./crosshair";
import type { Point } from "./scale";
import TimeChart from "./TimeChart.vue";
import TopList from "./TopList.vue";
import { percentText, uptimeTone } from "./uptime";
import UptimeBars from "./UptimeBars.vue";

const START = Date.UTC(2026, 10, 27, 8) / 1000;
const points = (...values: (number | null)[]): Point[] => values.map((v, i) => [START + i * 60, v, v === null ? null : v * 2]);
const chart = (extra: object = {}) =>
  mount(TimeChart, { props: { title: "CPU", series: [{ key: "cpu", label: "CPU", ink: "green" as const, peak: "peak", points: points(10, null, 30, 20) }], format: (v: number) => `${v}%`, ...extra } });

describe("TimeChart", () => {
  it("reads out a moment with the arrow keys, and says when there was no data", async () => {
    const view = chart();
    const plot = view.get("[data-testid=chart]");
    expect(view.get("[data-testid=chart-aside]").text()).toBe("latest 20%, highest 60%");

    await plot.trigger("keydown", { key: "ArrowLeft" });
    expect(view.get("[data-testid=chart-readout]").text()).toContain("20%");
    await plot.trigger("keydown", { key: "ArrowLeft" });
    expect(view.get("[data-testid=chart-readout]").text()).toContain("30%");
    expect(view.get("[data-testid=chart-readout]").text()).toContain("peak 60%");
    await plot.trigger("keydown", { key: "ArrowLeft" });
    expect(view.get("[data-testid=chart-readout]").text()).toContain("no data");
    await plot.trigger("keydown", { key: "Escape" });
    expect(view.find("[data-testid=chart-readout]").exists()).toBe(false);
  });

  it("leaves a gap where a value is missing", () => {
    expect(chart().findAll("path[stroke-width='1.75']")).toHaveLength(1);
    expect(chart().findAll("circle")).toHaveLength(1);
  });

  it("shows the same numbers as a table, the newest first", async () => {
    const view = chart();
    await view.get("button[aria-label='Show CPU as a table']").trigger("click");
    const cells = view.findAll("tbody tr").map((row) => row.findAll("td").slice(1).map((td) => td.text()));
    expect(cells).toEqual([["20%", "40%"], ["30%", "60%"], ["-", "-"], ["10%", "20%"]]);
  });

  it("marks the same moment on the charts of a page", async () => {
    const Page = defineComponent({
      setup() {
        linkCharts();
        return () => [h(TimeChart, { title: "A", series: [{ key: "a", label: "A", ink: "green", points: points(1, 2, 3) }] }), h(TimeChart, { title: "B", series: [{ key: "b", label: "B", ink: "blue", points: points(7, 8, 9) }] })];
      },
    });
    const page = mount(Page);
    const [a, b] = page.findAllComponents(TimeChart);
    await a.get("[data-testid=chart]").trigger("keydown", { key: "Home" });
    await nextTick();
    expect(a.find("[data-testid=chart-readout]").exists()).toBe(true);
    expect(b.find("[data-testid=chart-readout]").exists()).toBe(false);
    expect(b.get("[data-testid=chart-aside]").text()).toBe("7");
  });
});

describe("UptimeBars", () => {
  it("names the days that were not perfect without anyone pointing at them", () => {
    const view = mount(UptimeBars, { props: { days: [[START - 172_800, 100], [START - 86_400, 97.216], [START, null]] } });
    expect(view.text()).toContain("26 Nov 97.21%");
  });

  it("never rounds up to a hundred", () => {
    expect(percentText(99.996)).toBe("99.99%");
    expect(percentText(100)).toBe("100%");
    expect(percentText(97.5)).toBe("97.5%");
    expect(percentText(98)).toBe("98%");
    expect([uptimeTone(100), uptimeTone(99.4), uptimeTone(92), uptimeTone(null)]).toEqual(["ok", "warn", "bad", "none"]);
  });
});

describe("TopList", () => {
  it("shows the first ones, and the rest when asked", async () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({ key: `/${i}`, label: `/${i}`, value: 11 - i }));
    const view = mount(TopList, { props: { title: "Pages", rows } });
    expect(view.findAll("li")).toHaveLength(8);
    await view.get("button").trigger("click");
    expect(view.findAll("li")).toHaveLength(11);
  });
});
