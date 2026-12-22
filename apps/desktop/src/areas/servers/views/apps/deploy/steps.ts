import type { AppType } from "../app";
import { buildProblem } from "../rules";

/** `GET /apps/:app/deploy-config`: what the deploy of this app does. */
export interface Steps {
  keep_releases?: number;
  build_timeout?: number;
  step_timeout?: number;
  migrate?: boolean;
  optimize?: boolean;
  storage_link?: boolean;
  queue_restart?: boolean;
  horizon_terminate?: boolean;
  predeploy_snapshot?: boolean;
  node_build?: string;
  extra_artisan?: string[];
}

export interface StepsForm {
  keep: string;
  build: string;
  step: string;
  on: Record<Hook, boolean>;
  node: string;
  artisan: string;
}
export type Hook = "predeploy_snapshot" | "migrate" | "optimize" | "storage_link" | "queue_restart" | "horizon_terminate";

/** The options the recipe of each type knows; the server refuses the rest. */
export function hooksOf(type: AppType): Hook[] {
  if (type === "laravel") return ["predeploy_snapshot", "migrate", "optimize", "storage_link", "queue_restart", "horizon_terminate"];
  return ["symfony", "laravel-rust", "laravel-go"].includes(type) ? ["predeploy_snapshot", "migrate"] : ["predeploy_snapshot"];
}
export const hasBuild = (type: AppType): boolean => ["laravel", "symfony", "wordpress"].includes(type);
export const hasTimeouts = (steps: Steps): boolean => typeof steps.build_timeout === "number" && typeof steps.step_timeout === "number";

export const formOf = (steps: Steps): StepsForm => ({
  keep: String(steps.keep_releases ?? 5),
  build: String(steps.build_timeout ?? 1800),
  step: String(steps.step_timeout ?? 300),
  on: {
    predeploy_snapshot: steps.predeploy_snapshot === true,
    migrate: steps.migrate === true,
    optimize: steps.optimize === true,
    storage_link: steps.storage_link === true,
    queue_restart: steps.queue_restart === true,
    horizon_terminate: steps.horizon_terminate === true,
  },
  node: steps.node_build ?? "",
  artisan: (steps.extra_artisan ?? []).join("\n"),
});

const between = (value: string, min: number, max: number): boolean => /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max;

export function stepsProblems(form: StepsForm, type: AppType, steps: Steps): Record<string, string | null> {
  const clocks = hasTimeouts(steps);
  return {
    keep_releases: between(form.keep, 1, 20) ? null : "Between 1 and 20.",
    build_timeout: !clocks || between(form.build, 60, 3600) ? null : "Between 60 and 3600 seconds.",
    step_timeout: !clocks || between(form.step, 60, 1800) ? null : "Between 60 and 1800 seconds.",
    node_build: hasBuild(type) ? buildProblem(form.node) : null,
  };
}

export function payloadOf(form: StepsForm, type: AppType, steps: Steps): Steps {
  const out: Steps = { keep_releases: Number(form.keep) };
  for (const hook of hooksOf(type)) out[hook] = form.on[hook];
  if (hasBuild(type)) out.node_build = form.node.trim();
  if (type === "laravel") out.extra_artisan = form.artisan.split("\n").map((line) => line.trim().replace(/^php\s+artisan\s+/, "")).filter(Boolean);
  if (hasTimeouts(steps)) Object.assign(out, { build_timeout: Number(form.build), step_timeout: Number(form.step) });
  return out;
}
