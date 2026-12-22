/** The pictures: a name, a page, and what to do on it before the shutter. */
export const SHOTS = [
  { name: "overview", route: "/overview" },
  { name: "sites", route: "/sites", steps: (page) => page.getByText("acme-shop", { exact: false }).first().click() },
];
