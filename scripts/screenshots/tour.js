/*
 * Runs before the made-up data in the product tour of desktop.cipi.sh (`npm run tour:build`).
 */
(() => {
  // What mock.js imports from the sources when they are served.
  globalThis.__FIXTURES = new URL("./assets/fixtures.js", document.currentScript.src).href;
  const asked = new URLSearchParams(location.search);
  globalThis.__SHOT = { site: "crm", lan: "1", ...Object.fromEntries(asked) };

  // The clock starts on the day the data is about, so "2 minutes ago" stays true.
  const start = Date.parse("2026-11-27T10:03:20Z");
  const Real = Date;
  const zero = Real.now();
  const now = () => start + Real.now() - zero;
  globalThis.Date = class Date extends Real {
    constructor(...when) {
      if (when.length) super(...when);
      else super(now());
    }
    static now() {
      return now();
    }
  };

  // Every computer sees the app of a Mac or the one of Linux.
  const linux = /Linux|Windows|CrOS/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);
  Object.defineProperty(Navigator.prototype, "platform", { get: () => asked.get("platform") || (linux ? "Linux x86_64" : "MacIntel") });

  // Inside a page of the site, the app moves nothing but itself: "back" in the browser leaves the page, and what
  // gets the focus or is brought into view does not scroll the page around it.
  if (globalThis.top === globalThis) return;
  history.pushState = history.replaceState.bind(history);
  const { focus } = HTMLElement.prototype;
  HTMLElement.prototype.focus = function (options) {
    focus.call(this, { ...options, preventScroll: true });
  };
  Element.prototype.scrollIntoView = function (options) {
    const block = typeof options === "object" ? (options?.block ?? "start") : options === false ? "end" : "start";
    for (let up = this.parentElement; up; up = up.parentElement) {
      if (up.scrollHeight <= up.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(up).overflowY)) continue;
      const box = this.getBoundingClientRect();
      const list = up.getBoundingClientRect();
      const top = box.top - list.top;
      const bottom = box.bottom - list.bottom;
      up.scrollTop += { start: top, end: bottom, center: (top + bottom) / 2, nearest: top < 0 ? top : Math.max(0, Math.min(bottom, top)) }[block] ?? 0;
      return;
    }
  };
})();
