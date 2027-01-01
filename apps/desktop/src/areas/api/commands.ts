import { Braces, Download, Layers, Plus, Send } from "lucide-vue-next";

import type { Command } from "@/lib/shortcuts/registry";

import { newRequest, requestsOf, titleOf, type Request } from "./lib/model";
import { dialogs } from "./state";
import { useApi } from "./store";

const GROUP = "API";

/** Every request and collection, and what starts a new one. */
export function commands(): Command[] {
  const api = useApi();
  const base = { group: GROUP, scopes: ["main"] as Command["scopes"], inPalette: true };
  const request = (r: Request, where: string): Command => ({
    ...base, id: `api.request.${r.id}`, title: titleOf(r), detail: `${r.method} · ${where}`, keywords: `api ${r.method} ${r.url}`, icon: Send, onSearch: true, run: (ctx) => ctx.push(`/api/r/${r.id}`),
  });
  return [
    { ...base, id: "api.new", title: "New API request", keywords: "http postman call endpoint", icon: Plus, run: (ctx) => {
      const r = newRequest();
      api.workspace.loose.push(r);
      ctx.push(`/api/r/${r.id}`);
    } },
    { ...base, id: "api.import", title: "Import an API", detail: "OpenAPI, Swagger, Postman, cURL", keywords: "swagger openapi postman curl collection", icon: Download, run: (ctx) => {
      dialogs.bring = "";
      ctx.push("/api");
    } },
    { ...base, id: "api.environments", title: "API environments", keywords: "variables staging live", icon: Layers, run: (ctx) => {
      dialogs.environments = true;
      ctx.push("/api");
    } },
    ...api.workspace.collections.map((c): Command => ({ ...base, id: `api.collection.${c.id}`, title: c.name, detail: "API collection", keywords: "api collection", icon: Braces, onSearch: true, run: (ctx) => ctx.push(`/api/c/${c.id}`) })),
    ...api.workspace.loose.map((r) => request(r, "not in a collection")),
    ...api.workspace.collections.flatMap((c) => [...requestsOf(c.items)].map((r) => request(r, c.name))),
  ];
}
