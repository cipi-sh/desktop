/*
 * Cipi Passwords: the part in the pages. It is there only while the extension
 * is on. It marks the field you are in, and waits: nothing is filled in until
 * you choose it, and the password of a site is given to no other.
 */
(() => {
  if (globalThis.__cipi) return;
  const api = globalThis.browser ?? globalThis.chrome;
  const stop = new AbortController();
  const on = (target, event, does) => target.addEventListener(event, does, { capture: true, passive: true, signal: stop.signal });
  const ask = (what, more = {}) =>
    api.runtime.sendMessage({ ask: what, ...more }).then(
      (said) => said ?? {},
      () => (leave(), { error: "closed" }),
    );

  // ── the fields ──
  const NAMES = { user: /user|login|e-?mail|account|identi|utente|benutzer|usuario|^uid$|^id$/i, code: /\botp\b|totp|2fa|mfa|one.?time|(verif|auth|secur|codice|sms).{0,12}code|token.?code|passcode/i, fresh: /new|confirm|repeat|again|sign.?up|regist|create|nuova|conferma/i };
  const about = (i) => [i.name, i.id, i.autocomplete, i.placeholder, i.getAttribute("aria-label")].join(" ");
  const input = (i) => i instanceof HTMLInputElement && !i.disabled && !i.readOnly;
  const shown = (i) => {
    const r = i.getBoundingClientRect();
    return r.width > 30 && r.height > 10 && (i.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true);
  };
  const texty = (i) => input(i) && ["text", "email", "tel", "number", ""].includes(i.type);

  /** The fields that go with this one: of its form, or of the page. */
  const around = (field) => [...(field.form ?? field.getRootNode()).querySelectorAll("input")].filter((i) => input(i) && shown(i));
  const passwords = (all) => all.filter((i) => i.type === "password");
  const isCode = (i) => texty(i) && (i.autocomplete === "one-time-code" || NAMES.code.test(about(i)));
  function userOf(all) {
    const texts = all.filter((i) => texty(i) && !isCode(i));
    const named = texts.find((i) => /username|email/.test(i.autocomplete)) ?? texts.find((i) => NAMES.user.test(about(i)));
    const [first] = passwords(all);
    return named ?? (first ? texts.filter((i) => i.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).pop() : undefined);
  }
  const isFresh = (i, all) => i.type === "password" && i.autocomplete !== "current-password" && (i.autocomplete === "new-password" || passwords(all).length > 1 || NAMES.fresh.test(about(i)));

  /** What a field is for, when it is one of ours. */
  function kindOf(i) {
    if (!input(i) || !shown(i)) return null;
    const all = around(i);
    if (i.type === "password") return isFresh(i, all) ? "fresh" : "password";
    if (isCode(i)) return "code";
    // A search is not a username, and a newsletter is not a sign in.
    if (!texty(i) || i !== userOf(all)) return null;
    return passwords(all).length || /username/.test(i.autocomplete) || (NAMES.user.test(about(i)) && /log.?in|sign.?in|auth|account|session|accedi/i.test(location.pathname + (i.form?.action ?? "") + (i.form?.id ?? ""))) ? "user" : null;
  }

  // ── what it draws ──
  const CSS = `
    * { box-sizing: border-box; font: 13px/1.4 system-ui, sans-serif; }
    .at { position: fixed; z-index: 2147483647; color: #14201a; }
    .mark { width: 22px; height: 22px; padding: 3px; border: 0; background: none; cursor: pointer; opacity: .55; }
    .mark:hover, .mark[aria-expanded=true] { opacity: 1; }
    .mark svg { display: block; width: 16px; height: 16px; }
    .box { width: 290px; background: #fff; border: 1px solid #d3dad0; box-shadow: 0 8px 28px #0003; }
    .list { max-height: 260px; overflow: auto; }
    .row { display: block; width: 100%; padding: 8px 12px; border: 0; background: none; color: inherit; text-align: left; cursor: pointer; }
    .row:hover, .row:focus, .row.near { background: #e3f1c9; outline: none; }
    b { display: block; font-weight: 600; } .row b, .row span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .soft { display: block; color: #5c6b62; font-size: 12px; }
    .say { padding: 10px 12px; } .line { border-top: 1px solid #e4e9e2; }
    .offer { top: 14px; right: 14px; width: 330px; padding: 14px; }
    .offer p { margin: 0 0 12px; } .offer b { font-size: 14px; }
    .acts { display: flex; gap: 8px; } .acts button { padding: 6px 12px; border: 1px solid #d3dad0; background: #fff; color: inherit; cursor: pointer; }
    .acts .go { border-color: #84cc16; background: #84cc16; font-weight: 600; } .acts .end { margin-left: auto; border-color: transparent; color: #5c6b62; }
    @media (prefers-color-scheme: dark) {
      .box, .acts button { background: #17201b; border-color: #2b382f; color: #e6ede7; } .at { color: #e6ede7; }
      .soft, .acts .end { color: #9aaba0; } .line { border-color: #2b382f; } .row:hover, .row:focus, .row.near { background: #2b3a1a; }
      .acts .go { background: #84cc16; color: #14201a; }
    }`;
  const SHAPES = [
    ["M0 0h64v64H0z", "#0d1310"],
    ["M9 9h21v21H9zM9 34h21v21H9zM34 34h21v21H34z", "#f2f4f1"],
    ["M34 9h21v21H34z", "#84cc16"],
  ];
  function logo() {
    const draw = (tag, what) => {
      const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [name, value] of Object.entries(what)) e.setAttribute(name, value);
      return e;
    };
    const all = draw("svg", { viewBox: "0 0 64 64", "aria-hidden": "true" });
    all.append(...SHAPES.map(([d, fill]) => draw("path", { d, fill })));
    return all;
  }
  let host = null;
  let root = null;
  let style = "";
  /** What a click on each does: the keys do it too. */
  const ACTS = new WeakMap();

  function make(tag, { text, does, ...more } = {}, ...inside) {
    const e = Object.assign(document.createElement(tag), more);
    if (text) e.textContent = text;
    if (does) {
      ACTS.set(e, does);
      e.addEventListener("click", (event) => (real(event) ? does() : raise()));
    }
    e.append(...inside);
    return e;
  }
  // `!important` on the element itself: the styles of the page do not reach it.
  const PLAIN = "all: initial !important; display: block !important; position: fixed !important; top: 0px !important; left: 0px !important;";
  /** Where the style sheet is not let in, its rules are put on each element. */
  let byHand = null;
  function paint(...all) {
    if (!byHand) return;
    for (const e of all.flatMap((one) => [one, ...one.querySelectorAll("*")])) {
      const { left, top, bottom } = e.style;
      e.style.cssText = "";
      const put = (rules) => {
        for (const rule of rules) {
          if (rule.media) matchMedia(rule.media.mediaText).matches && put(rule.cssRules);
          else if (e.matches(rule.selectorText)) for (const name of rule.style) e.style.setProperty(name, rule.style.getPropertyValue(name));
        }
      };
      put(byHand.cssRules);
      for (const [name, value] of Object.entries({ left, top, bottom })) if (value) e.style[name] = value;
    }
  }
  const near = (e) => {
    const on = e.target.closest?.(".row, .mark");
    if (on) paint(on);
  };

  /** In front of whatever the page has in front. Also when something came over
   *  it: the next click is then on what one sees. */
  function raise() {
    if (host?.matches(":popover-open")) host.hidePopover();
    host?.showPopover?.();
  }
  /** A dialog of the page leaves nothing else to click: what is for its fields
   *  goes in it. */
  function inside(field) {
    for (let n = field; n; n = n.parentElement ?? n.getRootNode().host) if (n.matches(":modal")) return n;
    return document.documentElement;
  }
  function draw(at) {
    const home = at ? inside(at) : document.documentElement;
    if (host?.isConnected && host.parentNode === home) return root;
    host?.remove();
    host = document.createElement("cipi-passwords");
    host.style.cssText = PLAIN;
    root = host.attachShadow({ mode: "closed" });
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      root.adoptedStyleSheets = [sheet];
    } catch {
      // Firefox keeps that to the page, and a page can forbid a <style>.
      byHand = new CSSStyleSheet();
      byHand.replaceSync(CSS);
      root.addEventListener("mouseover", near);
      root.addEventListener("mouseout", near);
    }
    home.append(host);
    host.popover = "manual";
    raise();
    style = host.getAttribute("style");
    return root;
  }

  /** Whether the browser says our box is in sight, with nothing over it. Only
   *  some say it. */
  let clear = true;
  const sight = (() => {
    try {
      return new IntersectionObserver((seen) => (clear = seen[seen.length - 1].isVisible !== false), { trackVisibility: true, delay: 100, threshold: 1 });
    } catch {
      return null;
    }
  })();
  /** A click of a person on a box they can see: a page may not press it for
   *  them, nor have them press it without knowing. */
  function real(event) {
    const html = getComputedStyle(document.documentElement);
    const plain = html.opacity === "1" && html.filter === "none" && html.mixBlendMode === "normal" && host.getAttribute("style") === style;
    return event.isTrusted && plain && clear && (!event.clientX || document.elementFromPoint(event.clientX, event.clientY) === host);
  }

  // ── the mark and its menu ──
  let field = null;
  let mark = null;
  let menu = null;
  let known = {};
  let marks = true;

  function place() {
    if (!field?.isConnected || !shown(field)) return void hide();
    const r = field.getBoundingClientRect();
    if (mark) {
      // The page, or another password manager, may have its own button there.
      const y = r.top + (r.height - 22) / 2;
      let x = r.right - 27;
      for (let i = 0; i < 2; i++) {
        mark.style.display = "none";
        const theirs = [2, 11, 20].some((dx) => {
          const there = document.elementFromPoint(x + dx, y + 11);
          return there && there !== field && !there.contains(field);
        });
        mark.style.display = "";
        if (!theirs) break;
        x -= 28;
      }
      Object.assign(mark.style, { left: `${x}px`, top: `${y}px` });
    }
    if (menu) {
      const below = innerHeight - r.bottom > 200 || r.top < 200;
      Object.assign(menu.style, { left: `${Math.max(8, Math.min(r.left, innerWidth - 300))}px`, top: below ? `${r.bottom + 4}px` : "auto", bottom: below ? "auto" : `${innerHeight - r.top + 4}px` });
    }
  }
  function close() {
    if (menu) sight?.unobserve(menu);
    menu?.remove();
    menu = null;
    mark?.setAttribute("aria-expanded", "false");
  }
  function hide() {
    close();
    mark?.remove();
    mark = null;
    field = null;
  }
  async function look(i) {
    if (i === field && mark) return;
    const kind = kindOf(i);
    hide();
    if (!kind) return;
    field = i;
    known = await ask("form");
    if (field !== i || stop.signal.aborted) return;
    marks = known.marks !== false;
    if (!marks || known.error === "off") return;
    mark = make("button", { className: "at mark", type: "button", tabIndex: -1, title: "Cipi Passwords", does: () => (menu ? close() : open()) }, logo());
    mark.setAttribute("aria-label", "Passwords in Cipi");
    // The field keeps the cursor.
    mark.addEventListener("mousedown", (e) => e.preventDefault());
    draw(field).append(mark);
    paint(mark);
    place();
  }

  const SAYS = {
    closed: ["Cipi is not open.", "Open Cipi", "open"],
    missing: ["Cipi does not answer.", "", ""],
    locked: ["The passwords are locked.", "Unlock them in Cipi", "show"],
    stranger: ["Cipi does not know this browser. Open the icon of the extension.", "", ""],
    late: ["Cipi did not answer in time.", "", ""],
  };
  function open() {
    if (!field) return;
    const kind = kindOf(field);
    const items = (known.items ?? []).filter((f) => kind !== "code" || f.code);
    const row = (title, soft, does) => make("button", { className: "row", type: "button", tabIndex: -1, does }, make("b", { text: title }), ...(soft ? [make("span", { className: "soft", text: soft })] : []));
    const list = make("div", { className: "list" });
    if (known.error) {
      const [text, act, does] = SAYS[known.error] ?? [known.message ?? "Cipi could not answer.", "", ""];
      list.append(make("div", { className: "say", text }));
      if (act) list.append(row(act, "", () => (close(), ask(does))));
    } else {
      if (kind === "fresh") list.append(row("Use a new password", "Made by Cipi, twenty characters. You are asked to keep it.", fresh));
      for (const f of items) list.append(row(kind === "code" ? `Code of ${f.name}` : f.username || f.name, [f.username ? f.name : "", f.of ? `saved for ${f.of}` : ""].filter(Boolean).join(", "), () => fill(f.id)));
      if (!items.length && kind !== "fresh") list.append(make("div", { className: "say", text: `No ${kind === "code" ? "code" : "password"} for ${location.hostname} in Cipi.` }));
      list.append(make("div", { className: "line" }, row("Open Cipi", "", () => (close(), ask("show")))));
    }
    menu = make("div", { className: "at box" }, list);
    menu.addEventListener("mousedown", (e) => e.preventDefault());
    draw(field).append(menu);
    paint(menu);
    clear = !sight;
    sight?.observe(menu);
    mark?.setAttribute("aria-expanded", "true");
    if (mark) paint(mark);
    place();
  }

  // ── filling in ──
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  function put(i, value) {
    if (!i || !value) return;
    i.focus({ preventScroll: true });
    setter.call(i, value);
    i.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: "insertText", data: value }));
    i.dispatchEvent(new Event("change", { bubbles: true }));
  }
  async function fill(item) {
    const at = field ?? first();
    if (!at) return;
    const got = await ask("fill", { item });
    if (got.error) {
      known = got;
      close();
      return open();
    }
    const all = around(at);
    const code = all.find(isCode);
    put(userOf(all), got.username);
    for (const p of passwords(all).filter((i) => !isFresh(i, all) || i.autocomplete !== "new-password").slice(0, 1)) put(p, got.password);
    put(code, got.code?.code);
    close();
  }
  async function fresh() {
    const { password } = await ask("make");
    if (!password || !field) return;
    for (const p of passwords(around(field)).filter((i) => i.autocomplete !== "current-password" && (i === field || !i.value))) put(p, password);
    close();
  }
  /** The field to start from when none has the cursor. */
  const first = () => {
    const all = [...document.querySelectorAll("input")].filter((i) => kindOf(i));
    return all.find((i) => i.type === "password") ?? all[0];
  };

  // ── keeping what is typed ──
  let told = "";
  function typed(from) {
    const all = from instanceof HTMLFormElement ? [...from.querySelectorAll("input")].filter(input) : field || from ? around(from instanceof HTMLInputElement ? from : (field ?? from)) : [];
    const filled = passwords(all).filter((i) => i.value.length > 2);
    if (!filled.length) return;
    // Of an old one and a new one written twice, the new.
    const twice = filled.find((i) => filled.some((o) => o !== i && o.value === i.value));
    const password = (filled.find((i) => i.autocomplete === "new-password") ?? twice ?? filled[filled.length - 1]).value;
    const username = userOf(all)?.value.trim() ?? "";
    const now = JSON.stringify([username, password]);
    if (now === told) return;
    told = now;
    void ask("typed", { username, password });
  }
  let card = null;
  function offer({ is, name, username, host: where }) {
    card?.remove();
    const gone = () => (card?.remove(), (card = null));
    const act = (text, does, className = "") => make("button", { type: "button", text, className, does });
    const change = is === "changed";
    card = make(
      "div",
      { className: "at box offer" },
      make("p", {}, make("b", { text: change ? `Change the password of ${name}?` : "Keep this password in Cipi?" }), make("span", { className: "soft", text: [username, where].filter(Boolean).join(" at ") })),
      make(
        "div",
        { className: "acts" },
        act(
          change ? "Change it" : "Keep it",
          async () => {
            const said = await ask("keep");
            gone();
            if (said.error) offer({ is, name, username: SAYS[said.error]?.[0] ?? said.message ?? "It was not kept.", host: "" });
          },
          "go",
        ),
        act("Not now", () => (gone(), ask("drop"))),
        act("Never here", () => (gone(), ask("never")), "end"),
      ),
    );
    card.setAttribute("role", "dialog");
    draw(field).append(card);
    paint(card);
    clear = !sight;
    sight?.observe(card);
  }

  // ── when ──
  const target = (e) => e.composedPath()[0];
  on(window, "focusin", (e) => void look(target(e)));
  on(window, "focusout", () => setTimeout(() => document.hasFocus() && field && (field.getRootNode().activeElement ?? null) !== field && hide(), 150));
  on(window, "submit", (e) => typed(target(e)));
  on(window, "pointerdown", (e) => e.composedPath().includes(host) || close());
  on(window, "click", (e) => {
    // A click on the field one is in already brings the mark back.
    if (target(e).getRootNode().activeElement === target(e)) void look(target(e));
    const button = e.composedPath().find((n) => n instanceof Element && n.matches("button, [type=submit], [role=button]"));
    const form = button?.closest("form");
    if (button) typed(form ?? [...document.querySelectorAll("input[type=password]")].find((i) => i.value && shown(i)));
  });
  window.addEventListener(
    "keydown",
    (e) => {
      if (!e.isTrusted) return;
      if (e.key === "Enter" && !menu && target(e) instanceof HTMLInputElement && target(e).type === "password") typed(target(e));
      if (!menu) return;
      const rows = [...menu.querySelectorAll(".row")];
      const at = rows.findIndex((r) => r.classList.contains("near"));
      const keys = { ArrowDown: 1, ArrowUp: -1 };
      if (e.key === "Escape") close();
      else if (keys[e.key]) {
        rows[at]?.classList.remove("near");
        rows[(at + keys[e.key] + rows.length) % rows.length]?.classList.add("near");
        paint(...rows);
      } else if (e.key === "Enter" && at >= 0) {
        if (clear) ACTS.get(rows[at])?.();
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    { capture: true, signal: stop.signal },
  );
  let frame = 0;
  const follow = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => field && place());
  };
  on(window, "scroll", follow);
  on(window, "resize", follow);

  const listen = (message, sender) => {
    if (sender.id !== api.runtime.id) return;
    if (message?.cipi === "leave") leave();
    if (message?.cipi === "offer" && window === top) offer(message);
    if (message?.cipi === "changed" && field) void ask("form").then((now) => ((known = now), menu && (close(), open())));
    if (message?.cipi === "fill") void fill(message.item);
    if (message?.cipi === "best") void best();
  };
  async function best() {
    const at = field ?? first();
    if (!at) return;
    field = at;
    known = await ask("form");
    if (known.items?.length === 1 || (known.items?.length && !known.items[0].of && known.items[1]?.of)) return fill(known.items[0].id);
    close();
    open();
  }
  api.runtime.onMessage.addListener(listen);

  /** Turned off: nothing of it stays in the page. */
  function leave() {
    stop.abort();
    hide();
    card?.remove();
    host?.remove();
    sight?.disconnect();
    try {
      api.runtime.onMessage.removeListener(listen);
    } catch {
      // The extension is gone already.
    }
    delete globalThis.__cipi;
  }
  globalThis.__cipi = true;
  if (window === top) void ask("waiting").then((one) => one.cipi === "offer" && offer(one));
  void look(document.activeElement);
  // How many there are for this page is on the icon, when it has a form.
  if (!field && first()) void ask("form");
})();
