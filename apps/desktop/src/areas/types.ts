import type { Component, ComputedRef } from "vue";
import type { RouteRecordRaw } from "vue-router";

import type { Command } from "@/lib/shortcuts/registry";

export type AreaId =
  | "local"
  | "agent"
  | "brief"
  | "tasks"
  | "docs"
  | "servers"
  | "ssh"
  | "databases"
  | "api"
  | "vault"
  | "git"
  | "images"
  | "security"
  | "toolbox"
  | "settings";

/** What an area's rail cell says at a glance: a count, or an alert square. */
export interface AreaSignal {
  tone: "count" | "warning" | "danger";
  count?: number;
  title: string;
}

/**
 * One room of the app. The rail lists the areas; each brings its own routes,
 * its own sidebar and its own palette commands, so an area can grow without
 * the shell knowing about it. Its routes carry `meta.area`.
 */
export interface Area {
  id: AreaId;
  label: string;
  icon: Component;
  /** Where the rail goes the first time; after that, the area's last page. */
  home: string;
  /** Palette and tooltip wording, e.g. "Your .test sites and their stack". */
  hint: string;
  /** A line in the rail sets it, and those after it, apart. */
  apart?: boolean;
  routes: RouteRecordRaw[];
  /** The contextual sidebar beside the rail. Without one the page takes the room. */
  nav?: Component;
  /** Extra palette commands, evaluated each time the palette opens. */
  commands?: () => Command[];
  /** Called once in the rail's setup. */
  useSignal?: () => ComputedRef<AreaSignal | null>;
}

declare module "vue-router" {
  interface RouteMeta {
    area?: AreaId;
    /** The page is short of room: in a narrow window the sidebar starts folded. */
    roomy?: boolean | "full";
  }
}
