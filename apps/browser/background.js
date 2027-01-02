/*
 * Cipi Passwords: the part that talks to Cipi.
 *
 * It reaches Cipi through the program the browser starts for it, never through
 * the network. Turned off, there is no script in any page, no line to Cipi and
 * nothing is asked. What a page is comes from the browser, not from the page.
 */
const api = globalThis.browser ?? globalThis.chrome;
const HOST = "sh.cipi.passwords";
const DEFAULTS = { on: true, marks: true, save: true, key: "", off: [], never: [] };
const SCRIPT = "fields";
const IDLE = 180_000;

const settings = () => api.storage.local.get(DEFAULTS);
const webPage = (url) => /^https?:\/\//.test(url ?? "");
const hostOf = (url) => (webPage(url) ? new URL(url).hostname : "");
const isOff = (s, url) => !s.on || !webPage(url) || s.off.includes(hostOf(url));

// ── the line to Cipi ──
let port = null;
let last = 0;
let idle;
const asked = new Map();

function hangUp(why) {
  const gone = port;
  port = null;
  clearTimeout(idle);
  gone?.disconnect();
  for (const { done } of asked.values()) done({ error: why });
  asked.clear();
}

function heard(said) {
  if (said.event) return void event(said);
  asked.get(said.id)?.done(said);
  asked.delete(said.id);
}

function line() {
  if (port) return port;
  const mine = api.runtime.connectNative(HOST);
  port = mine;
  mine.onMessage.addListener(heard);
  mine.onDisconnect.addListener(() => {
    // Firefox says why on the line, Chrome beside it.
    const why = mine.error?.message ?? api.runtime.lastError?.message ?? "";
    if (port === mine) hangUp(/not found|no such|forbidden|disallowed|access/i.test(why) ? "missing" : "closed");
  });
  return mine;
}

/** Asks Cipi. It never throws: what went wrong is in `error`. */
async function ask(op, what = {}) {
  const { on, key } = await settings();
  if (!on) return { error: "off" };
  if (!key && op !== "hello" && op !== "open") return { error: "stranger" };
  clearTimeout(idle);
  idle = setTimeout(() => hangUp("closed"), IDLE);
  const id = ++last;
  const said = await new Promise((done) => {
    const late = setTimeout(() => done({ error: "late" }), 20_000);
    asked.set(id, { done: (s) => (clearTimeout(late), done(s)) });
    try {
      line().postMessage({ id, op, key, ...what });
    } catch {
      hangUp("closed");
    }
  });
  asked.delete(id);
  if (said.error === "stranger" && key) await forget();
  return said;
}

const forget = async () => {
  await api.storage.local.set({ key: "" });
  await arrange();
};

async function event({ event: what, key }) {
  if (what === "let_in") {
    await api.storage.local.set({ key });
    await arrange();
  }
  if (what === "changed") for (const tab of await api.tabs.query({ active: true })) tell(tab.id, { cipi: "changed" });
  if (what === "closed") hangUp("closed");
  api.runtime.sendMessage({ cipi: "event", what }).catch(() => undefined);
}

// ── on and off ──
const tell = (tab, what, frame) => api.tabs.sendMessage(tab, what, frame === undefined ? {} : { frameId: frame }).catch(() => undefined);

/** Puts everything as the settings say: the script in the pages, the icon. */
let arranging = Promise.resolve();
const arrange = () => (arranging = arranging.then(arrangeNow, arrangeNow));
async function arrangeNow() {
  const s = await settings();
  const working = s.on && !!s.key;
  const there = await api.scripting.getRegisteredContentScripts({ ids: [SCRIPT] });
  if (there.length) await api.scripting.unregisterContentScripts({ ids: [SCRIPT] });
  if (working) {
    await api.scripting.registerContentScripts([
      { id: SCRIPT, js: ["content.js"], matches: ["http://*/*", "https://*/*"], excludeMatches: s.off.map((h) => `*://${h}/*`), allFrames: true, runAt: "document_idle" },
    ]);
  }
  const look = s.on ? "on" : "off";
  await api.action.setIcon({ path: { 16: `icons/${look}-16.png`, 32: `icons/${look}-32.png` } });
  await api.action.setTitle({ title: s.on ? "Cipi Passwords" : "Cipi Passwords is off" });
  await api.action.setBadgeBackgroundColor({ color: "#3c5f12" });
  await api.action.setBadgeTextColor?.({ color: "#ffffff" });
  if (!s.on) hangUp("off");
  // The pages that are open follow at once.
  for (const tab of await api.tabs.query({})) {
    if (working && !isOff(s, tab.url)) {
      api.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["content.js"] }).catch(() => undefined);
    } else {
      tell(tab.id, { cipi: "leave" });
      api.action.setBadgeText({ tabId: tab.id, text: "" }).catch(() => undefined);
    }
  }
}

api.runtime.onInstalled.addListener(arrange);
api.runtime.onStartup.addListener(arrange);

async function turn(on) {
  await api.storage.local.set({ on });
  await arrange();
}

async function turnSite(url, on) {
  const { off } = await settings();
  const host = hostOf(url);
  await api.storage.local.set({ off: on ? off.filter((h) => h !== host) : [...new Set([...off, host])].sort() });
  await arrange();
}

api.commands.onCommand.addListener(async (command) => {
  const s = await settings();
  if (command === "toggle") return turn(!s.on);
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (command === "fill" && tab && !isOff(s, tab.url)) tell(tab.id, { cipi: "best" });
});

// ── what was typed, until the user says whether to keep it ──
const kept = new Map();
const waitingIn = (tab) => {
  const one = kept.get(tab);
  if (one && Date.now() - one.at > 120_000) kept.delete(tab);
  return kept.get(tab);
};
const offer = ({ weighed, page, typed }) => ({ cipi: "offer", is: weighed.is, name: weighed.name, username: typed.username, host: hostOf(page) });
api.tabs.onRemoved.addListener((tab) => kept.delete(tab));

async function typedIn(tab, page, typed) {
  const s = await settings();
  if (!s.save || s.never.includes(hostOf(page))) return;
  const weighed = await ask("weigh", { page, typed });
  if (weighed.is !== "new" && weighed.is !== "changed") return;
  kept.set(tab, { page, typed, weighed, at: Date.now() });
  // A page that goes on to another asks when it is there.
  setTimeout(() => waitingIn(tab) && tell(tab, offer(kept.get(tab)), 0), 900);
}

// ── what the pages ask ──
const PAGE = {
  async form(page, _, { tab, frameId }) {
    const found = await ask("find", { page });
    if (frameId === 0 || found.items?.length) {
      api.action.setBadgeText({ tabId: tab.id, text: found.items?.length ? String(found.items.length) : "" }).catch(() => undefined);
    }
    return { ...found, marks: (await settings()).marks };
  },
  fill: (page, { item }) => ask("fill", { page, item }),
  make: () => ask("make"),
  typed: (page, { username, password }, { tab }) => typedIn(tab.id, page, { username, password }),
  waiting: (_, __, { tab }) => (waitingIn(tab.id) ? offer(kept.get(tab.id)) : null),
  async keep(_, __, { tab }) {
    const one = waitingIn(tab.id);
    kept.delete(tab.id);
    return one ? ask("save", { page: one.page, typed: { ...one.typed, item: one.weighed.item ?? null } }) : { error: "late" };
  },
  drop: (_, __, { tab }) => void kept.delete(tab.id),
  async never(_, __, { tab }) {
    const one = kept.get(tab.id);
    kept.delete(tab.id);
    const { never } = await settings();
    if (one) await api.storage.local.set({ never: [...new Set([...never, hostOf(one.page)])].sort() });
  },
  show: () => ask("show"),
  open: () => ask("open"),
};

// ── what the window of the extension asks ──
const WINDOW = {
  async status({ url }) {
    const s = await settings();
    const about = { on: s.on, paired: !!s.key, marks: s.marks, save: s.save, page: webPage(url), host: hostOf(url), here: !s.off.includes(hostOf(url)) };
    if (!s.on || !s.key) return about;
    const state = await ask("state");
    return { ...about, ...state, paired: !!(await settings()).key };
  },
  turn: ({ on }) => turn(on),
  site: ({ url, on }) => turnSite(url, on),
  async set({ name, value }) {
    if (name !== "marks" && name !== "save") return;
    await api.storage.local.set({ [name]: value });
    await arrange();
  },
  hello: ({ name }) => ask("hello", { name }),
  find: ({ url }) => ask("find", { page: url }),
  search: ({ text, url }) => ask("search", { text, page: webPage(url) ? url : "" }),
  copy: ({ item, field }) => ask("copy", { item, field }),
  also: ({ item, url }) => ask("also", { item, page: url }),
  fill: ({ item, tab }) => tell(tab, { cipi: "fill", item }),
  show: ({ item }) => ask("show", { item: item ?? null }),
  open: () => ask("open"),
};

api.runtime.onMessage.addListener((message, sender, answer) => {
  if (sender.id !== api.runtime.id || typeof message?.ask !== "string") return false;
  // A frame without an address of its own is of the page that made it.
  const page = webPage(sender.url) ? sender.url : sender.origin;
  // No page can hold one of ours, or say that it is one.
  const own = sender.url?.startsWith(api.runtime.getURL(""));
  const does = own ? WINDOW[message.ask] : webPage(page) ? PAGE[message.ask] : undefined;
  if (!does) return false;
  Promise.resolve(own ? does(message) : does(new URL(page).origin, message, sender)).then(
    (said) => answer(said ?? null),
    () => answer({ error: "closed" }),
  );
  return true;
});
