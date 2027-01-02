/* Cipi Passwords: the window of its icon. */
const api = globalThis.browser ?? globalThis.chrome;
const main = document.getElementById("main");
const power = document.getElementById("on");
const ask = (what, more = {}) => api.runtime.sendMessage({ ask: what, ...more }).then((said) => said ?? {}, () => ({ error: "closed" }));
let tab = {};

function make(tag, { text, does, ...more } = {}, ...inside) {
  const e = Object.assign(document.createElement(tag), more);
  if (text) e.textContent = text;
  if (does) e.addEventListener("click", does);
  e.append(...inside);
  return e;
}
const button = (text, does, className = "") => make("button", { text, does, className, type: "button" });
const card = (...inside) => make("section", { className: "card" }, ...inside);
const title = (text) => make("h2", { text });
const line = (text, className = "") => make("p", { text, className });
function flip(text, checked, does) {
  const input = make("input", { type: "checkbox", checked });
  input.setAttribute("role", "switch");
  input.addEventListener("change", () => does(input.checked));
  return make("label", { className: "switch" }, make("span", { text }), input, make("i"));
}

/** The name the user sees in Cipi when this browser asks to be let in. */
async function browserName() {
  if (api.runtime.getBrowserInfo) return (await api.runtime.getBrowserInfo()).name;
  if (navigator.brave) return "Brave";
  const names = (navigator.userAgentData?.brands ?? []).map((b) => b.brand);
  const known = ["Microsoft Edge", "Opera", "Vivaldi", "Google Chrome"].find((n) => names.includes(n));
  return known ?? "Chromium";
}

const WRONG = {
  missing: () => card(title("Cipi does not answer"), line("In Cipi, open Passwords, then In the browsers, and check that it is turned on. A browser installed as a Snap or a Flatpak cannot reach it.")),
  closed: () => card(title("Cipi is not open"), line("The passwords are in Cipi, on this computer. It has to be open."), button("Open Cipi", async () => (await ask("open"), setTimeout(show, 2500)), "go")),
  late: () => card(title("Cipi did not answer"), button("Try again", () => show(), "go")),
};
const wrong = (said) => (WRONG[said.error] ?? (() => card(title("That did not work"), line(said.message ?? "Try again."))))();

async function pair() {
  const said = await ask("hello", { name: await browserName() });
  if (said.error) return void main.replaceChildren(wrong(said));
  main.replaceChildren(
    card(title("Look at Cipi"), line("It shows a number. If it is this one, choose Allow there."), make("div", { className: "number", text: said.number }), line("You do this once for each browser.", "soft")),
  );
}

function rows(items, found) {
  const list = make("ul");
  for (const f of items) {
    const copy = (text, field) =>
      button(text, async (e) => {
        const said = await ask("copy", { item: f.id, field });
        e.target.textContent = said.error ? "Not copied" : "Copied";
        setTimeout(() => (e.target.textContent = text), 1500);
      }, "small");
    const acts = make("div", { className: "acts" });
    if (f.fits) acts.append(button("Fill in", async () => (await ask("fill", { item: f.id, tab: tab.id }), window.close()), "small go"));
    if (f.username) acts.append(copy("Copy username", "username"));
    acts.append(copy("Copy password", "password"));
    if (f.code) acts.append(copy("Copy code", "code"));
    if (!f.fits && found.page) {
      acts.append(
        button("Use it here too", async (e) => {
          // Adding an address is for good: the second click says yes.
          if (!e.target.dataset.sure) {
            e.target.dataset.sure = "1";
            e.target.textContent = `Add ${found.host} to it?`;
            return;
          }
          const said = await ask("also", { item: f.id, url: tab.url });
          if (said.error) e.target.textContent = said.message ?? "Not added";
          else void show();
        }, "small"),
      );
    }
    list.append(make("li", {}, make("b", { text: f.name }), make("span", { className: "soft", text: [f.username, f.of].filter(Boolean).join(", ") }), acts));
  }
  return list;
}

async function passwords(about) {
  const search = make("input", { type: "search", placeholder: "Search all passwords" });
  search.setAttribute("aria-label", "Search all passwords");
  const place = make("div");
  const here = about.page && about.here ? ((await ask("find", { url: tab.url })).items ?? []) : [];
  const put = (items, none) => place.replaceChildren(items.length ? rows(items, about) : line(none, "soft"));
  const own = () => put(here, about.page ? `No password for ${about.host} yet.` : "This page has no passwords.");
  let turn = 0;
  search.addEventListener("input", async () => {
    const mine = ++turn;
    if (!search.value.trim()) return own();
    const said = await ask("search", { text: search.value, url: tab.url });
    if (mine === turn) put(said.items ?? [], said.error ? "Cipi did not answer." : "Nothing with these words.");
  });
  place.style.marginTop = "10px";
  own();
  return card(search, place);
}

async function show() {
  const about = await ask("status", { url: tab.url ?? "" });
  power.checked = about.on !== false;
  document.getElementById("on-says").textContent = power.checked ? "On" : "Off";
  if (!power.checked) {
    return main.replaceChildren(card(title("It is off"), line("Nothing is added to any page and Cipi is asked nothing. Pages are as if the extension were not installed.")));
  }
  if (!about.paired) {
    return main.replaceChildren(card(title("Connect this browser"), line("Cipi asks you to allow it, once. The passwords stay in Cipi, on this computer: the browser gets one when you choose it."), button("Connect", pair, "go")));
  }
  const parts = [];
  if (about.error) parts.push(wrong(about));
  else if (!about.open) parts.push(card(title("The passwords are locked"), line("Type the master password in Cipi, never in a page."), button("Unlock in Cipi", async () => (await ask("show"), window.close()), "go")));
  else parts.push(await passwords(about));
  const set = (name) => (value) => ask("set", { name, value });
  const flips = [];
  if (about.page) flips.push(flip(`On ${about.host}`, about.here, async (on) => (await ask("site", { url: tab.url, on }), show())));
  flips.push(flip("Show the mark in the fields", about.marks, set("marks")), flip("Ask to keep what I type", about.save, set("save")));
  parts.push(card(...flips));
  if (!about.error && about.open) parts.push(card(button("Open Cipi", async () => (await ask("show"), window.close()))));
  main.replaceChildren(...parts);
}

power.addEventListener("change", async () => (await ask("turn", { on: power.checked }), show()));
api.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== api.runtime.id || message?.cipi !== "event") return;
  if (message.what === "refused") main.replaceChildren(card(title("Cipi said no"), line("This browser was not allowed in."), button("Ask again", pair)));
  // While somebody types in the search nothing moves under them.
  else if (message.what !== "changed" || document.activeElement?.type !== "search") void show();
});
void api.tabs.query({ active: true, currentWindow: true }).then(([now]) => ((tab = now ?? {}), show()));
