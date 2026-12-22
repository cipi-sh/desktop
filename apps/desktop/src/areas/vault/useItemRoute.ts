/**
 * Which item a page has open, in its address: `?item=…`, with `edit=1` while
 * it is being changed, or `?new=login`. So links, the palette and the back
 * button all lead to the same place.
 */
import { computed, type ComputedRef } from "vue";
import { useRoute, useRouter, type RouteLocationRaw } from "vue-router";

import type { ItemKind } from "./api";
import { isKind } from "./kinds";
import { useVault } from "./useVault";

export interface ItemRoute {
  itemId: ComputedRef<string | null>;
  editing: ComputedRef<boolean>;
  creating: ComputedRef<ItemKind | null>;
  /** Looking at another item is not a step back worth keeping. */
  show: (id: string | null) => Promise<unknown>;
  edit: (id: string) => Promise<unknown>;
  create: (kind: ItemKind) => Promise<unknown>;
}

export function useItemRoute(): ItemRoute {
  const route = useRoute();
  const router = useRouter();
  const one = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
  const itemId = computed(() => one(route.query.item));
  const creating = computed(() => (isKind(route.query.new) ? route.query.new : null));
  return {
    itemId,
    editing: computed(() => itemId.value !== null && route.query.edit === "1"),
    creating,
    show: (id) => router.replace({ path: route.path, query: id ? { item: id } : {} }),
    edit: (id) => router.replace({ path: route.path, query: { item: id, edit: "1" } }),
    create: (kind) => router.replace({ path: route.path, query: { new: kind } }),
  };
}

/** Where another item opens from here: beside its project when that is the
 *  page, else in the list of all items. */
export function useItemLink(): (id: string) => RouteLocationRaw {
  const route = useRoute();
  const { items } = useVault();
  return (id) => {
    const project = items.value.find((i) => i.id === id)?.project_id;
    const here = project && route.params.projectId === project;
    return { path: here ? route.path : "/vault", query: { item: id } };
  };
}
