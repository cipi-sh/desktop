// Cipi Desktop, the site: the product tour. It plays on the interface of the app, running in a frame on sample data
// (site/tour/app/), so a chapter can be stopped and used: one click, and the mouse is of whoever watches.
// The chapters are the films of tours.php.
(() => {
  const script = document.currentScript;
  const root = document.documentElement;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = matchMedia('(max-width: 760px)').matches;
  const WIDTH = 1312, HEIGHT = 820;
  const icon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICONS = { play: '<path d="M7 4v16l13-8z"/>', pause: '<path d="M7 4h3v16H7zM14 4h3v16h-3z"/>', prev: '<path d="M19 5 9 12l10 7zM5 5v14"/>', next: '<path d="m5 5 10 7-10 7zM19 5v14"/>', hand: '<path d="M4 4l7.1 17 2.5-7.4L21 11z"/>', full: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>', close: '<path d="M18 6 6 18M6 6l12 12"/>', again: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>' };

  let films = null;
  const allFilms = () => (films ??= fetch(script.dataset.films).then((r) => r.json()));

  // ---- what is on the screen of the app

  const seen = (el) => el.offsetParent !== null || el.getClientRects().length > 0;
  const words = (el) => el.textContent.trim().replace(/\s+/g, ' ');
  /** The element a step means: see tours.php. Of more than one, the smallest that is visible. */
  const find = (doc, what) => {
    if (!doc || !what) return null;
    const among = (list) => list.filter(seen);
    const innermost = (list) => list.find((el) => !list.some((other) => other !== el && el.contains(other)));
    if (what[0] === '@') return among([...doc.querySelectorAll(what.slice(1))])[0] ?? null;
    if (what[0] === '#') {
      const [box, inside] = what.slice(1).split('>');
      if (inside) return innermost(among([...doc.querySelectorAll(`[data-testid="${box}"] *`)].filter((el) => words(el) === inside))) ?? null;
      const [id, text] = what.slice(1).split('~');
      const all = among([...doc.querySelectorAll(`[data-testid="${id}"]`)]);
      return (text ? all.find((el) => words(el).includes(text)) : all[0]) ?? null;
    }
    const text = what.slice(1);
    const same = what[0] === '=' ? (el) => words(el) === text : (el) => words(el).includes(text);
    return innermost(among([...doc.querySelectorAll('#app *, [role=dialog] *, [role=menu] *, [role=listbox] *')].filter(same))) ?? null;
  };

  /** Brings it into view inside the list it is in. The window of the app itself never scrolls. */
  const reveal = (el) => {
    const view = el.ownerDocument.defaultView;
    for (let up = el.parentElement; up && up !== el.ownerDocument.body; up = up.parentElement) {
      if (up.scrollHeight <= up.clientHeight + 1 || !/auto|scroll/.test(view.getComputedStyle(up).overflowY)) continue;
      const box = el.getBoundingClientRect(), list = up.getBoundingClientRect();
      const room = Math.max(24, (list.height - box.height) / 2);
      if (box.top < list.top) up.scrollBy({ top: box.top - list.top - Math.min(60, room), behavior: calm ? 'auto' : 'smooth' });
      else if (box.bottom > list.bottom) up.scrollBy({ top: Math.min(box.bottom - list.bottom + Math.min(60, room), box.top - list.top - 12), behavior: calm ? 'auto' : 'smooth' });
      return;
    }
  };

  const press = (el) => {
    const view = el.ownerDocument.defaultView;
    const box = el.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, composed: true, view, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2, button: 0 };
    const pointer = { ...at, pointerId: 1, isPrimary: true, pointerType: 'mouse' };
    el.dispatchEvent(new view.PointerEvent('pointerdown', { ...pointer, buttons: 1 }));
    el.dispatchEvent(new view.MouseEvent('mousedown', { ...at, buttons: 1 }));
    el.closest('button, a[href], input, textarea, [tabindex]')?.focus({ preventScroll: true });
    el.dispatchEvent(new view.PointerEvent('pointerup', pointer));
    el.dispatchEvent(new view.MouseEvent('mouseup', at));
    el.click();
  };
  const write = (el, value) => {
    const view = el.ownerDocument.defaultView;
    const kind = el.tagName === 'TEXTAREA' ? view.HTMLTextAreaElement : view.HTMLInputElement;
    Object.getOwnPropertyDescriptor(kind.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new view.InputEvent('input', { bubbles: true, data: value.slice(-1), inputType: 'insertText' }));
  };

  // ---- the player

  class Player {
    constructor(host) {
      this.host = host;
      this.order = (host.dataset.tours || '').split(',').filter(Boolean);
      this.name = this.order[0];
      this.state = 'poster'; // poster · loading · playing · paused · yours · done
      this.step = 0;
      this.turn = 0;
      this.look = { scale: 1, x: 0, y: 0 };
      this.build();
    }

    build() {
      const el = (sel) => this.host.querySelector(sel);
      this.stage = el('.tour-stage');
      this.shield = el('.tour-shield');
      this.cursor = el('.tour-cursor');
      this.caption = el('[data-tour-say]');
      this.segments = el('[data-tour-steps]');
      this.title = el('[data-tour-title]');
      this.hand = el('[data-tour-hand]');
      this.toggle = el('[data-tour-toggle]');
      this.tabs = [...this.host.querySelectorAll('[data-tour-pick]')];
      this.shield.addEventListener('click', () => this.onShield());
      this.toggle.addEventListener('click', () => this.onToggle());
      this.hand.addEventListener('click', () => (this.state === 'yours' ? this.play(this.step) : this.give()));
      el('[data-tour-prev]').addEventListener('click', () => this.play(Math.max(0, this.step - 1)));
      el('[data-tour-next]').addEventListener('click', () => this.onNext());
      el('[data-tour-full]').addEventListener('click', () => this.theatre(!this.host.classList.contains('is-theatre')));
      el('[data-tour-close]').addEventListener('click', () => this.theatre(false));
      for (const b of this.host.querySelectorAll('[data-tour-start]')) b.addEventListener('click', (e) => { e.stopPropagation(); this.play(0); });
      for (const b of this.host.querySelectorAll('[data-tour-use]')) b.addEventListener('click', (e) => { e.stopPropagation(); this.use(); });
      this.tabs.forEach((tab, i) => {
        tab.addEventListener('click', () => this.pick(tab.dataset.tourPick));
        tab.addEventListener('keydown', (e) => {
          const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
          if (!d) return;
          e.preventDefault();
          const next = this.tabs[(i + d + this.tabs.length) % this.tabs.length];
          next.focus();
          next.click();
        });
      });
      addEventListener('resize', () => this.camera(this.target, this.zoom, true));
      document.addEventListener('themechange', () => this.onTheme());
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(([en]) => {
          this.visible = en.isIntersecting;
          if (!en.isIntersecting && this.state === 'playing' && !this.host.classList.contains('is-theatre')) this.pause(true);
          else if (en.isIntersecting && this.state === 'paused' && this.dozing) this.resume();
        }, { threshold: 0.2 }).observe(this.stage);
      } else this.visible = true;
    }

    set(state) {
      this.state = state;
      this.host.dataset.state = state;
      this.toggle.innerHTML = icon(state === 'playing' || state === 'loading' ? ICONS.pause : state === 'done' ? ICONS.again : ICONS.play);
      this.toggle.setAttribute('aria-label', state === 'playing' ? 'Pause' : state === 'done' ? 'Play it again' : 'Play');
      this.hand.querySelector('span').textContent = state === 'yours' ? 'Back to the tour' : 'Explore';
      if (this.frame) {
        this.frame.tabIndex = state === 'yours' ? 0 : -1;
        this.frame.toggleAttribute('inert', state !== 'yours');
      }
    }

    // -- the frame

    address(route) {
      const theme = root.dataset.theme === 'dark' ? 'dark' : 'light';
      this.loads = (this.loads ?? 0) + 1;
      return `${script.dataset.app}?theme=${theme}&n=${this.loads}#${route}`;
    }

    async open(route, turn) {
      const url = this.address(route);
      if (!this.frame) {
        this.frame = Object.assign(document.createElement('iframe'), { className: 'tour-frame', title: 'Cipi Desktop, on sample projects', src: url });
        this.frame.width = WIDTH;
        this.frame.height = HEIGHT;
        this.stage.prepend(this.frame);
      } else this.frame.contentWindow.location.replace(url);
      this.stage.classList.remove('is-open');
      const until = Date.now() + 25_000;
      for (;;) {
        await this.sleep(60, turn);
        const doc = this.doc;
        if (doc?.location.href.includes(`n=${this.loads}`) && doc.querySelector('#app main')) break;
        if (Date.now() > until) throw new Error('the app did not open');
      }
      await this.sleep(420, turn);
      this.stage.classList.add('is-open');
    }

    get doc() {
      try { return this.frame?.contentDocument ?? null; } catch { return null; }
    }

    /** Ends with a throw when something else took its turn. */
    async sleep(ms, turn) {
      const end = performance.now() + ms;
      do {
        await new Promise((r) => setTimeout(r, Math.min(80, Math.max(0, end - performance.now()))));
        if (turn !== this.turn) throw this;
      } while (performance.now() < end);
    }

    async wait(what, turn, ms = 9000) {
      const until = performance.now() + ms;
      for (;;) {
        const el = find(this.doc, what);
        if (el) return el;
        if (performance.now() > until) throw new Error(`${this.name}, step ${this.step + 1}: no ${what}`);
        await this.sleep(70, turn);
      }
    }

    // -- the camera and the cursor

    camera(target, zoom = 1, instant = false) {
      this.target = target;
      this.zoom = zoom;
      if (!this.frame) return;
      this.stage.scrollTop = this.stage.scrollLeft = 0;
      const W = this.stage.clientWidth, H = this.stage.clientHeight;
      const whole = Math.min(W / WIDTH, H / HEIGHT);
      const cover = Math.max(W / WIDTH, H / HEIGHT);
      let scale = this.state === 'yours' ? whole : cover * zoom;
      // On a phone the words have to be readable too.
      if (this.state !== 'yours' && W < 760) scale = Math.max(scale, target ? 0.62 * Math.sqrt(zoom) : 0);
      let fx = WIDTH / 2, fy = HEIGHT / 2;
      const box = target?.isConnected ? target.getBoundingClientRect() : null;
      if (box && box.width) {
        // Of something wider than the stage, its beginning.
        fx = box.left + Math.min(box.width / 2, W / scale / 2 - 24);
        fy = box.top + Math.min(box.height / 2, H / scale / 2 - 24);
      }
      const clamp = (v, size, total) => (size >= total ? (size - total) / 2 : Math.min(0, Math.max(size - total, v)));
      const x = clamp(W / 2 - fx * scale, W, WIDTH * scale);
      const y = clamp(H / 2 - fy * scale, H, HEIGHT * scale);
      this.look = { scale, x, y };
      this.frame.classList.toggle('is-still', instant || calm);
      this.frame.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${scale.toFixed(4)})`;
      this.point(this.held, instant);
    }

    /** The cursor on an element; where it was in the app, when the element is gone. */
    point(el, instant = false) {
      if (!el) return;
      this.held = el;
      const box = el.isConnected ? el.getBoundingClientRect() : null;
      if (box?.width) this.spot = [box.left + Math.min(box.width * 0.5, 150), box.top + Math.min(box.height / 2, 60)];
      if (!this.spot) return;
      const { scale, x, y } = this.look;
      this.cursor.classList.toggle('is-still', instant || calm);
      this.cursor.classList.add('is-on');
      this.cursor.style.transform = `translate(${(x + this.spot[0] * scale).toFixed(1)}px, ${(y + this.spot[1] * scale).toFixed(1)}px)`;
    }

    /** What a step is about: what it says, or the window that just opened in front of where the cursor is. */
    subject(step) {
      if (step.look) return find(this.doc, step.look);
      const on = find(this.doc, step.on);
      const front = [...(this.doc?.querySelectorAll('[role=dialog]') ?? [])].filter(seen).pop();
      return front && step.do && !front.contains(on) ? front : on;
    }

    /** Waits, and keeps looking at the same thing while the app moves it. */
    async follow(step, ms, turn) {
      const end = performance.now() + ms;
      do {
        this.camera(this.subject(step) ?? this.target, step.zoom ?? 1);
        await this.sleep(Math.min(350, Math.max(0, end - performance.now())), turn);
      } while (performance.now() < end);
    }

    // -- a film

    async play(from = 0) {
      const turn = ++this.turn;
      this.dozing = false;
      const before = this.state;
      this.set('loading');
      try {
        const all = await allFilms();
        if (turn !== this.turn) return;
        this.film = all[this.name] ?? all[this.name = this.order[0]];
        this.mark(from);
        // Going on from where it is, or from the start and quickly to the step asked for.
        const on = before === 'playing' && from === this.step + 1 ? from : 0;
        if (on === 0) {
          this.held = this.spot = null;
          this.cursor.classList.remove('is-on');
          this.target = null;
          this.zoom = 1;
          this.say(this.film.steps[from].say);
          await this.open(this.film.route, turn);
          this.camera(null, 1, true);
        }
        this.set('playing');
        for (let i = on; i < this.film.steps.length; i++) {
          this.step = i;
          await this.act(this.film.steps[i], i < from, turn);
        }
        await this.sleep(900, turn);
        this.after(turn);
      } catch (e) {
        if (e === this) return;
        console.warn(e);
        this.host.dispatchEvent(new CustomEvent('tour:lost', { bubbles: true, detail: String(e.message) }));
        this.set('done');
      }
    }

    async act(step, quick, turn) {
      const began = performance.now();
      if (!quick) {
        this.mark(this.step, step.ms);
        this.say(step.say);
      }
      // The film does not keep the keyboard of whoever is reading the page. A menu would close.
      if (document.activeElement === this.frame && !this.doc.querySelector('[role=listbox], [role=menu]')) this.frame.blur();
      const on = step.on ? await this.wait(step.on, turn) : null;
      const look = step.look ? (find(this.doc, step.look) ?? on) : on;
      if (on && !quick) reveal(look ?? on);
      this.camera(look, step.zoom ?? 1, quick);
      if (on) this.point(on, quick);
      if (!quick) await this.sleep(calm ? 250 : 1050, turn);
      if (step.do === 'click') {
        if (!quick) this.ripple();
        await this.sleep(quick ? 0 : 140, turn);
        press(await this.wait(step.on, turn));
      }
      if (step.do === 'type') {
        if (quick) write(on, step.text);
        else {
          this.ripple();
          on.focus({ preventScroll: true });
          const pace = Math.min(46, 1900 / step.text.length);
          for (let i = 1; i <= step.text.length; i++) {
            write(on, step.text.slice(0, i));
            await this.sleep(pace, turn);
          }
        }
      }
      if (step.do === 'drag') await this.drag(on, await this.wait(step.to, turn), quick, turn);
      if (step.until) {
        await this.wait(step.until, turn);
        await this.sleep(quick ? 120 : 200, turn);
      }
      if (quick) await this.sleep(90, turn);
      else await this.follow(step, Math.max(600, step.ms - (performance.now() - began)), turn);
    }

    async drag(from, to, quick, turn) {
      const view = this.doc.defaultView;
      const data = new view.DataTransfer();
      const send = (el, type) => {
        const box = el.getBoundingClientRect();
        el.dispatchEvent(new view.DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }));
      };
      send(from, 'dragstart');
      if (!quick) { this.cursor.classList.add('is-holding'); this.point(to); await this.sleep(1000, turn); }
      send(to, 'dragenter');
      send(to, 'dragover');
      await this.sleep(60, turn);
      send(to, 'drop');
      send(from, 'dragend');
      this.cursor.classList.remove('is-holding');
    }

    /** At the end: the next chapter, and after the last one the app is for who wants to look around. */
    after(turn) {
      this.mark(this.film.steps.length);
      this.set('done');
      if (this.host.classList.contains('is-theatre') || this.order.length < 2) return;
      const next = this.order[this.order.indexOf(this.name) + 1];
      if (!next) return this.say(this.order.length > 6 ? 'That was the tour. Now look around on your own.' : 'There is more in the whole tour. Or look around on your own.');
      setTimeout(() => { if (turn === this.turn && this.visible) this.pick(next, false); }, 1600);
    }

    say(text) { this.caption.textContent = text; }

    ripple() {
      this.cursor.classList.remove('is-click');
      void this.cursor.offsetWidth;
      this.cursor.classList.add('is-click');
    }

    mark(at, ms = 0) {
      const steps = this.film.steps;
      if (this.marked !== this.name) {
        this.marked = this.name;
        const at = this.order.indexOf(this.name) + 1;
        this.title.textContent = (at && this.order.length > 1 ? `${at} of ${this.order.length} · ` : '') + this.film.title;
        this.segments.innerHTML = steps.map((s, i) => `<button type="button" aria-label="Step ${i + 1} of ${steps.length}"><i></i></button>`).join('');
        [...this.segments.children].forEach((b, i) => b.addEventListener('click', () => { this.chosen = true; this.play(i); }));
        this.tabs.forEach((t) => {
          const on = t.dataset.tourPick === this.name;
          t.setAttribute('aria-selected', String(on));
          t.tabIndex = on ? 0 : -1;
          if (on && t.parentElement.scrollWidth > t.parentElement.clientWidth) t.parentElement.scrollTo({ left: t.offsetLeft - 20, behavior: calm ? 'auto' : 'smooth' });
        });
      }
      [...this.segments.children].forEach((b, i) => {
        const bar = b.firstElementChild;
        b.classList.toggle('is-done', i < at);
        bar.style.transition = 'none';
        bar.style.width = '0';
        if (i === at && ms) {
          void bar.offsetWidth;
          bar.style.transition = `width ${ms}ms linear`;
          bar.style.width = '100%';
        }
      });
    }

    // -- who watches

    pick(name, chosen = true) {
      this.chosen = this.chosen || chosen;
      if (this.tabs.length === 0) this.order = [name];
      this.name = name;
      this.play(0);
    }

    pause(dozing = false) {
      this.turn++;
      this.dozing = dozing;
      this.set('paused');
      this.mark(this.step);
    }

    resume() {
      if (!this.film) return this.play(0);
      const turn = ++this.turn;
      this.dozing = false;
      this.set('playing');
      (async () => {
        for (let i = this.step; i < this.film.steps.length; i++) {
          this.step = i;
          const step = this.film.steps[i];
          // The step it was stopped in may have been done already: then what it waited for is there.
          const gone = step.on && !find(this.doc, step.on);
          if (gone) { await this.sleep(200, turn); continue; }
          await this.act(step, false, turn);
        }
        this.after(turn);
      })().catch((e) => { if (e !== this) { console.warn(e); this.play(this.step); } });
    }

    onToggle() {
      if (this.state === 'playing' || this.state === 'loading') this.pause();
      else if (this.state === 'paused') this.resume();
      else if (this.state === 'yours') this.play(this.step);
      else this.play(0);
    }

    onShield() {
      if (this.state === 'poster') this.play(0);
      else if (small) this.onToggle();
      else if (this.state !== 'loading') this.give();
    }

    onNext() {
      this.chosen = true;
      if (!this.film) return void this.play(0);
      if (this.step + 1 < this.film.steps.length) this.play(this.step + 1);
      else if (this.order.length > 1) this.pick(this.order[(this.order.indexOf(this.name) + 1) % this.order.length]);
    }

    /** The mouse goes to whoever watches: the app is theirs, where the film left it. */
    give() {
      this.turn++;
      this.chosen = true;
      this.held = null;
      this.cursor.classList.remove('is-on');
      this.set('yours');
      this.say('It is yours. Click anything: these are sample projects, and nothing can break.');
      this.camera(null, 1);
      this.frame?.focus({ preventScroll: true });
    }

    /** Straight to the app, without a film. */
    async use(route = '/overview') {
      const turn = ++this.turn;
      this.chosen = true;
      this.set('loading');
      try {
        this.film = (await allFilms())[this.name];
        this.mark(0);
        await this.open(route, turn);
        this.step = 0;
        this.give();
      } catch (e) {
        if (e !== this) { console.warn(e); location.href = script.dataset.app; }
      }
    }

    onTheme() {
      if (this.state === 'yours') this.use((this.doc?.location.hash || '#/overview').slice(1));
      else if (this.state !== 'poster') this.play(this.step);
    }

    theatre(on) {
      if (on === this.host.classList.contains('is-theatre')) return;
      this.host.classList.toggle('is-theatre', on);
      root.classList.toggle('has-theatre', on);
      if (on) {
        this.from = document.activeElement;
        this.escape = (e) => e.key === 'Escape' && this.theatre(false);
        addEventListener('keydown', this.escape);
        this.toggle.focus({ preventScroll: true });
      } else {
        removeEventListener('keydown', this.escape);
        if (this.host.dataset.spare !== undefined) { this.turn++; this.set('poster'); this.host.hidden = true; }
        this.from?.focus?.({ preventScroll: true });
      }
      this.camera(this.target, this.zoom, true);
    }
  }

  // ---- the page

  const players = new Map();
  const playerOf = (host) => players.get(host) ?? players.set(host, new Player(host)).get(host);
  const inline = document.querySelector('[data-tours]:not([data-spare])');
  const spare = document.querySelector('[data-tours][data-spare]');
  for (const host of document.querySelectorAll('[data-tours]')) playerOf(host);

  // "See it in the tour": the chapter in front of everything. The page has one player, and it does not load the app twice.
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tour]');
    if (!b) return;
    e.preventDefault();
    const host = inline ?? spare;
    if (b.dataset.tour === 'here') {
      host.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
      const p = playerOf(host);
      if (p.state !== 'playing' && p.state !== 'loading') p.state === 'paused' ? p.resume() : p.play(0);
      return;
    }
    host.hidden = false;
    const player = playerOf(host);
    player.theatre(true);
    if (b.dataset.tour === 'use') player.use(b.dataset.route);
    else player.pick(b.dataset.tour);
  });

  // The one in the page starts by itself, where that costs little: a wide screen, motion, no data to save.
  if (inline?.dataset.auto !== undefined && !calm && !small && !navigator.connection?.saveData) {
    const start = () => setTimeout(() => { const p = playerOf(inline); if (p.state === 'poster' && p.visible !== false) p.play(0); }, 700);
    if (document.readyState === 'complete') start();
    else addEventListener('load', start);
  }
  // /tour/?chapter=code starts there, /tour/?open=/ssh goes straight to that screen.
  const asked = new URLSearchParams(location.search);
  if (inline && asked.has('chapter')) playerOf(inline).pick(asked.get('chapter'));
  else if (inline && asked.has('open')) playerOf(inline).use(asked.get('open').startsWith('/') ? asked.get('open') : undefined);
  globalThis.__tours = players;
})();
