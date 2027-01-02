import { computed } from "vue";

import type { Area } from "@/areas/types";
import { AREA_ICONS } from "@/lib/pageIcons";

import { commands } from "./commands";
import Nav from "./Nav.vue";
import { routes } from "./routes";
import { useImages } from "./store";

export const imagesArea: Area = {
  id: "images",
  label: "Images",
  icon: AREA_ICONS.images!,
  home: "/images",
  hint: "Edit pictures, take their background away, make them lighter",
  routes,
  nav: Nav,
  commands,
  useSignal: () => {
    const { list, isDirty, beat } = useImages();
    return computed(() => {
      void beat.value;
      const many = list.value.filter(isDirty).length;
      return many ? { tone: "warning", title: many === 1 ? "A picture is not saved" : `${many} pictures are not saved` } : null;
    });
  },
};
