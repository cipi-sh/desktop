import type { Component } from "vue";

import SideNav from "@/components/SideNav.vue";
import { AREA_ICONS } from "@/lib/pageIcons";

import { apiArea } from "./api";
import { briefArea } from "./brief";
import { gitArea } from "./git";
import { imagesArea } from "./images";
import { securityArea } from "./security";
import { serversArea } from "./servers";
import { tasksArea } from "./tasks";
import { toolboxArea } from "./toolbox";
import type { Area } from "./types";
import { databasesArea, passwordsArea, sshArea } from "./vault";

/** The local environment. Its routes predate areas and stay in `router.ts`. */
export const localArea: Area = {
  id: "local",
  label: "Local",
  icon: AREA_ICONS.local as Component,
  home: "/overview",
  hint: "Your .test sites, PHP, databases and mail",
  routes: [],
  nav: SideNav,
};

/** The rail, top to bottom. */
export const AREAS: readonly Area[] = [
  localArea,
  briefArea,
  tasksArea,
  serversArea,
  sshArea,
  databasesArea,
  apiArea,
  passwordsArea,
  gitArea,
  imagesArea,
  securityArea,
  toolboxArea,
];
