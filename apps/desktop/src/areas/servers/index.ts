import { Server } from "lucide-vue-next";
import { computed } from "vue";

import type { Area } from "@/areas/types";

import { commands } from "./commands";
import { useJobs } from "./jobs/useJobs";
import Nav from "./Nav.vue";
import { routes } from "./routes";
import { useServers } from "./useServers";

export const serversArea: Area = {
  id: "servers",
  label: "Servers",
  icon: Server,
  home: "/servers",
  hint: "Your Cipi servers, their apps and databases",
  routes,
  nav: Nav,
  commands,
  useSignal() {
    const { servers } = useServers();
    const jobs = useJobs();
    jobs.resume();
    return computed(() => {
      const failed = jobs.jobs.value.filter((job) => job.state === "failed" && !job.outcome?.published);
      if (failed.length) return { tone: "danger", title: failed.length === 1 ? `${failed[0]?.label}: failed` : `${failed.length} jobs failed` };
      const running = jobs.running.value;
      if (running.length) return { tone: "count", count: running.length, title: running.map((job) => job.label).join(", ") };
      const down = servers.value.filter((server) => server.last_error && !server.paused);
      if (down.length) return { tone: "warning", title: `Not answering: ${down.map((server) => server.name).join(", ")}` };
      return null;
    });
  },
};
