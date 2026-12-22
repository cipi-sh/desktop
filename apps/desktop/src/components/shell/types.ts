import type { Component } from "vue";

/** One sidebar link. See `NavLink.vue` for what each right-hand mark means. */
export interface NavItem {
  to: string;
  label: string;
  icon?: Component;
  /** How many things the page lists, said quietly. */
  count?: number;
  badge?: number;
  onBadgeClick?: () => void;
  badgeTitle?: string;
  state?: "on" | "off";
  warn?: boolean;
  warnTitle?: string;
  /** A status square before the label, for a thing that is up or down. */
  dot?: "ok" | "bad" | "idle";
  /** Match only the exact path, for a link that is a prefix of others. */
  exact?: boolean;
  /** Pages below it that have a link of their own. */
  except?: readonly string[];
}
