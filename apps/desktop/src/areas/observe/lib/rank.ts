/** What weighs the most, as rows with a bar. */
import type { InsightsAcross } from "@/ipc/types";
import { formatCount, formatMs } from "@/lib/insights";

import type { Row } from "../parts/Ranked.vue";
import { many } from "./words";

const share = (value: number, first: number): number => (first > 0 ? value / first : 0);

export function slowRoutes(across: InsightsAcross, most: number, whose: boolean): Row<{ site: string }>[] {
  const rows = across.routes.slice(0, most);
  const top = Math.max(...rows.map((r) => r.route.p95_ms ?? 0), 0);
  return rows.map(({ site, route: r }) => ({
    key: `${site} ${r.method} ${r.label}`,
    label: `${r.method} ${r.label}`,
    about: whose ? site : undefined,
    value: formatMs(r.p95_ms),
    more: many(r.requests, "request"),
    share: share(r.p95_ms ?? 0, top),
    bad: (r.p95_ms ?? 0) >= 1000,
    item: { site },
  }));
}

export function slowQueries(across: InsightsAcross, most: number, whose: boolean): Row<{ site: string }>[] {
  const rows = across.queries.slice(0, most);
  const top = rows[0]?.query.total_ms ?? 0;
  return rows.map(({ site, query: q }) => ({
    key: `${site} ${q.fingerprint}`,
    label: q.fingerprint,
    about: whose ? site : undefined,
    value: formatMs(q.total_ms),
    more: `${formatCount(q.count)} × ${formatMs(q.mean_ms)}`,
    share: share(q.total_ms, top),
    bad: q.mean_ms >= 500,
    item: { site },
  }));
}

export function hosts(across: InsightsAcross, most: number, whose: boolean): Row<{ site: string }>[] {
  const rows = [...across.pulse.hosts].sort((a, b) => b.mean_ms * b.count - a.mean_ms * a.count).slice(0, most);
  const top = rows[0] ? rows[0].mean_ms * rows[0].count : 0;
  return rows.map((h) => ({
    key: `${h.site} ${h.host}`,
    label: h.host,
    about: whose ? h.site : undefined,
    value: h.failed ? `${h.failed} failed` : formatMs(h.mean_ms),
    more: h.failed ? `of ${formatCount(h.count)}` : `${many(h.count, "call")}, up to ${formatMs(h.max_ms)}`,
    share: share(h.mean_ms * h.count, top),
    bad: h.failed > 0,
    item: { site: h.site },
  }));
}

/** The keys looked for and not found the most. */
export function missed(across: InsightsAcross, most: number, whose: boolean): Row<{ site: string }>[] {
  const rows = [...across.pulse.cache_keys].filter((k) => k.misses).sort((a, b) => b.misses - a.misses).slice(0, most);
  return rows.map((k) => ({
    key: `${k.site} ${k.key}`,
    label: k.key,
    about: whose ? k.site : undefined,
    value: formatCount(k.misses),
    more: `found ${formatCount(k.hits)}`,
    share: share(k.misses, rows[0]?.misses ?? 0),
    item: { site: k.site },
  }));
}

/** Of a hundred reads of the cache, how many found something. Null before any. */
export function hitRate(across: InsightsAcross): number | null {
  const { cache_hits: hits, cache_misses: misses } = across.pulse;
  return hits + misses ? Math.round((hits / (hits + misses)) * 100) : null;
}
