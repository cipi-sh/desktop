import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { beforeEach, describe, expect, it } from "vitest";
import { defineComponent, h, ref } from "vue";

import type { DatabaseData } from "../api";
import DatabaseForm from "./DatabaseForm.vue";
import { startDb } from "./testDb";

const blank: DatabaseData = {
  kind: "database", engine: "mysql", environment: "none", host: "", port: 3306, username: "", password: "", database: "", path: "", tls: "prefer", ssh_id: null, read_only: false,
} as DatabaseData;

/** The form with somebody who keeps what it says. */
function form(start: Partial<DatabaseData> = {}) {
  const data = ref<DatabaseData>({ ...blank, ...start });
  const names: string[] = [];
  const page = mount(
    defineComponent(() => () =>
      h(DatabaseForm, { modelValue: data.value, "onUpdate:modelValue": (v: DatabaseData) => (data.value = v), onName: (n: string) => names.push(n) }),
    ),
    { attachTo: document.body },
  );
  return { page, data, names };
}
const labels = (page: VueWrapper): string[] => page.findAll("label").map((l) => l.text().replace(/\s*optional$/, ""));
const engine = (page: VueWrapper, name: string) => page.findAll('[role="radio"]').find((r) => r.text().endsWith(name))!.trigger("click");

async function paste(page: VueWrapper, text: string): Promise<void> {
  const host = page.get('input[id$="-host"]').element;
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.assign(event, { clipboardData: { getData: () => text } });
  host.dispatchEvent(event);
  await flushPromises();
}

beforeEach(async () => {
  await startDb();
  document.body.innerHTML = "";
});

describe("the fields", () => {
  it("are those of the engine", async () => {
    const { page, data } = form();
    expect(labels(page)).toEqual(expect.arrayContaining(["Host", "Port", "Username", "Password", "Database"]));
    await engine(page, "SQLite");
    expect(data.value.engine).toBe("sqlite");
    expect(labels(page)).toContain("File");
    expect(labels(page)).not.toContain("Host");
    await engine(page, "Redis");
    expect(labels(page)).toContain("Database number");
  });

  it("move a usual port along with the engine, and leave a chosen one", async () => {
    const usual = form();
    await engine(usual.page, "PostgreSQL");
    expect(usual.data.value.port).toBe(5432);
    const chosen = form({ port: 13_306 });
    await engine(chosen.page, "PostgreSQL");
    expect(chosen.data.value.port).toBe(13_306);
  });

  it("hide the password until asked", async () => {
    const { page } = form({ password: "hunter2" });
    const field = page.get<HTMLInputElement>('input[id$="-password"]');
    expect(field.attributes("type")).toBe("password");
    await page.get('[aria-label="Show the password"]').trigger("click");
    expect(field.attributes("type")).toBe("text");
  });
});

describe("pasting", () => {
  it("fills everything from a URL pasted into the host", async () => {
    const { page, data } = form();
    await paste(page, "postgres://shop:s3cret@db.example.com:5433/shop?sslmode=require");
    expect(data.value).toMatchObject({ engine: "postgres", host: "db.example.com", port: 5433, username: "shop", password: "s3cret", database: "shop", tls: "prefer" });
    expect(page.text()).toContain("It requires encryption");
  });

  it("leaves a plain host to the browser", async () => {
    const { page, data } = form({ username: "kept" });
    await paste(page, "db.example.com");
    expect(data.value).toMatchObject({ host: "", username: "kept" });
  });

  it("lets one choose when a .env has a database and a Redis", async () => {
    const { page, data } = form();
    await page.findAll("button").find((b) => b.text() === "Paste a URL or a .env")!.trigger("click");
    await page.get("textarea").setValue("DB_CONNECTION=mysql\nDB_HOST=10.0.0.4\nDB_DATABASE=shop\nDB_USERNAME=shop\nDB_PASSWORD=x\nREDIS_HOST=10.0.0.5\n");
    expect(page.text()).toContain("There is more than one");
    expect(data.value.host).toBe("");
    await page.findAll("button").find((b) => b.text().startsWith("Redis") && b.text().includes("10.0.0.5"))!.trigger("click");
    expect(data.value).toMatchObject({ engine: "redis", host: "10.0.0.5" });
    expect(page.find("textarea").exists()).toBe(false);
  });

  it("says so when there is no database in the text", async () => {
    const { page } = form();
    await page.findAll("button").find((b) => b.text() === "Paste a URL or a .env")!.trigger("click");
    await page.get("textarea").setValue("APP_NAME=Shop");
    expect(page.text()).toContain("No database in there");
  });
});
