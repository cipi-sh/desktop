import { Server } from "lucide-vue-next";

import type { Area } from "@/areas/types";

import Nav from "./Nav.vue";
import { routes } from "./routes";

export const serversArea: Area = {
  id: "servers",
  label: "Servers",
  icon: Server,
  home: "/servers",
  hint: "Your Cipi servers, their apps and databases",
  routes,
  nav: Nav,
};
