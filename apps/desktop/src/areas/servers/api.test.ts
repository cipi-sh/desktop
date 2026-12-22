import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { segment, serverApi, ServerError } from "./api";

beforeEach(() => {
  invoke.mockReset();
});

describe("serverApi", () => {
  it("gives the data of an answer, or the whole of one without", async () => {
    invoke.mockResolvedValueOnce({ data: [1] }).mockResolvedValueOnce("plain text").mockResolvedValueOnce([1, 2]);
    const api = serverApi("abc");
    expect(await api.get("/apps", { query: { page: 2 } })).toEqual([1]);
    expect(invoke).toHaveBeenLastCalledWith("servers_request", { server: "abc", method: "GET", path: "/apps", query: { page: 2 }, body: null, timeout: null });
    expect(await api.get("/x")).toBe("plain text");
    expect(await api.get("/y")).toEqual([1, 2]);
  });

  it("sends changes and gives their whole answer", async () => {
    invoke.mockResolvedValue({ job_id: "1", status: "pending" });
    expect(await serverApi("abc").post("/apps/shop/deploy")).toEqual({ job_id: "1", status: "pending" });
    await serverApi("abc").delete(`/ssh/keys/${segment("a b/c")}`, { body: { force: true } });
    expect(invoke).toHaveBeenLastCalledWith("servers_request", expect.objectContaining({ method: "DELETE", path: "/ssh/keys/a%20b%2Fc", body: { force: true } }));
  });

  it("throws the server's own words, and never says the local daemon is down", async () => {
    invoke.mockRejectedValue({ code: "invalid", message: "The name is taken.", status: 422, errors: { name: ["The name is taken."] } });
    const error = await serverApi("abc").post("/apps").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServerError);
    expect(error).toMatchObject({ code: "invalid", status: 422, errors: { name: ["The name is taken."] }, connection: false });

    invoke.mockRejectedValue({ code: "unreachable", message: "web-01 is not running", status: null });
    const down = (await serverApi("abc").get("/status").catch((e: unknown) => e)) as ServerError;
    expect(down.unreachable).toBe(false);
    expect(down.connection).toBe(true);
  });
});
