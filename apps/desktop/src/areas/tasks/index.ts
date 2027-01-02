import { computed } from "vue";

import { useBriefs } from "@/areas/brief/store";
import type { Area } from "@/areas/types";
import { AREA_ICONS } from "@/lib/pageIcons";

import { commands } from "./commands";
import { tasksOf } from "./lib/task";
import Nav from "./Nav.vue";
import { routes } from "./routes";

export const tasksArea: Area = {
  id: "tasks",
  label: "Tasks",
  icon: AREA_ICONS.tasks!,
  home: "/tasks",
  hint: "What there is to do in your projects",
  routes,
  nav: Nav,
  commands,
  useSignal: () => {
    const { briefs } = useBriefs();
    return computed(() => {
      const count = Object.values(briefs).reduce((sum, b) => sum + tasksOf(b?.pieces ?? []).filter((t) => t.status === "review").length, 0);
      return count ? { tone: "count", count, title: count === 1 ? "1 task to check" : `${count} tasks to check` } : null;
    });
  },
};
