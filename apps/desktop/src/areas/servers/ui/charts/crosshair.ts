import { inject, provide, ref, type InjectionKey, type Ref } from "vue";

/** The moment one looks at, and the chart one looks at it in. */
export type Crosshair = Ref<{ time: number; by: string } | null>;

const KEY: InjectionKey<Crosshair> = Symbol("the charts' moment");

/** Called by a page whose charts share a time axis: pointing at one marks the same moment on all. */
export function linkCharts(): Crosshair {
  const moment: Crosshair = ref(null);
  provide(KEY, moment);
  return moment;
}

export const useCrosshair = (): Crosshair => inject(KEY, null) ?? ref(null);
