/*
 * What the editor of a site knows of its code: see ../mock.js. The app reads
 * the code with `crates/cipi-code`; here a few patterns are enough for the
 * files of ./site.js.
 */
(() => {
  // ./site.js comes after this one.
  const filesOf = (site) => globalThis.__FILES.filesOf(site);
  const write = (...of) => globalThis.__FILES.write(...of);
  const fail = (message) => {
    throw { code: "refused", message };
  };
  const KINDS = "class|interface|trait|enum";

  /** The text of each file, as the editor has it. */
  const texts = (site, drafts) => new Map([...filesOf(site)].map(([path, f]) => [path, drafts?.[path] ?? f.body]).filter(([path, text]) => text && /\.(php|js)$/.test(path)));
  const spot = (path, text, at, name, kind, inside = "") => {
    const before = text.slice(0, at);
    const line = before.split("\n").length;
    return { path, line, column: at - before.lastIndexOf("\n"), length: name.length, text: text.split("\n")[line - 1], kind, name, inside, ours: true };
  };
  /** What a file defines. */
  const definitions = (path, text) => {
    const found = [];
    const space = /^namespace ([\w\\]+)/m.exec(text)?.[1] ?? "";
    let inside = "";
    let about = "";
    for (const m of text.matchAll(new RegExp(`(?:/\\*\\*([^]*?)\\*/\\s*)?^([ \\t]*)((?:abstract |final |readonly |public |protected |private |static )*(${KINDS}|function) (\\w+)[^\\n{;]*)`, "gm"))) {
      about = (m[1] ?? "").replace(/\s*\*\s?/g, " ").trim();
      const at = m.index + m[0].lastIndexOf(m[3]) + m[3].indexOf(` ${m[5]}`) + 1;
      const method = m[4] === "function";
      if (!method) inside = `${space}\\${m[5]}`;
      found.push({ ...spot(path, text, at, m[5], method ? (inside ? "method" : "function") : m[4], method ? inside : space), says: m[3].trim(), about, full: method ? `${inside}::${m[5]}` : inside, depth: method && inside ? 1 : 0 });
    }
    for (const m of text.matchAll(/(?:private|protected|public)(?: readonly)? ([\w\\]+ )?(\$\w+)/g)) {
      found.push({ ...spot(path, text, m.index + m[0].lastIndexOf(m[2]), m[2], "property", inside), says: m[0].trim(), about: "", full: `${inside}::${m[2].slice(1)}`, type: (m[1] ?? "").trim(), depth: 1 });
    }
    found.sort((a, b) => a.line - b.line || a.column - b.column);
    const last = text.split("\n").length;
    return found.map((d) => {
      const next = found.find((e) => e.line > d.line && e.depth <= d.depth);
      const end = d.kind === "property" ? d.line : next ? next.line - 1 : last;
      return { ...d, end, above: false, below: 0 };
    });
  };
  const everything = (all) => [...all].flatMap(([path, text]) => definitions(path, text));
  /** A short name of a class, in full. */
  const full = (text, name) => {
    const used = [...text.matchAll(/^use ([\w\\]+?)(?: as (\w+))?;/gm)].find(([, path, as]) => (as ?? path.split("\\").pop()) === name);
    return used ? used[1] : `${/^namespace ([\w\\]+)/m.exec(text)?.[1] ?? ""}\\${name}`;
  };
  const wordAt = (text, line, column) => {
    const now = text.split("\n")[line - 1] ?? "";
    for (const m of now.matchAll(/[$\w]+/g)) if (m.index + 1 <= column && column <= m.index + m[0].length + 1) return { word: m[0], at: m.index, before: now.slice(0, m.index), line: now };
    return null;
  };
  const PACKAGES = { Model: ["Illuminate\\Database\\Eloquent", "laravel/framework"], View: ["Illuminate\\View", "laravel/framework"], RedirectResponse: ["Illuminate\\Http", "laravel/framework"], Route: ["Illuminate\\Support\\Facades", "laravel/framework"], HasMany: ["Illuminate\\Database\\Eloquent\\Relations", "laravel/framework"], BelongsTo: ["Illuminate\\Database\\Eloquent\\Relations", "laravel/framework"], Mailer: ["Illuminate\\Contracts\\Mail", "laravel/framework"] };
  /** What is at a place: one of the definitions, or a name of a package. */
  const resolve = (all, here) => {
    const text = all.get(here.path) ?? "";
    const at = wordAt(text, here.line, here.column);
    if (!at) return null;
    const known = everything(all);
    const place = { ...spot(here.path, text, text.split("\n").slice(0, here.line - 1).join("\n").length + (here.line > 1 ? 1 : 0) + at.at, at.word, null) };
    const own = known.find((d) => d.path === here.path && d.line === here.line && d.name === at.word);
    if (own) return { found: own, at: place, here: true, sure: true };
    if (/^[A-Z]/.test(at.word)) {
      const named = /use [\w\\]*$/.test(at.before) ? at.line.replace(/^use ([\w\\]+).*/, "$1") : full(text, at.word);
      const found = known.find((d) => d.full === named);
      if (found) return { found, at: place, here: false, sure: true };
      return PACKAGES[at.word] ? { package: PACKAGES[at.word], name: at.word, at: place } : null;
    }
    const owner = /\$this->(\w+)->$/.exec(at.before)?.[1];
    const held = owner && known.find((d) => d.path === here.path && d.name === `$${owner}`);
    const of = held ? full(text, held.type) : /(\w+)::$/.exec(at.before)?.[1] ? full(text, /(\w+)::$/.exec(at.before)[1]) : /\$this->$/.test(at.before) ? known.find((d) => d.path === here.path && !d.depth)?.full : null;
    const method = known.find((d) => d.full === `${of}::${at.word}`) ?? (at.word.startsWith("$") ? known.find((d) => d.path === here.path && d.name === at.word) : null);
    return method ? { found: method, at: place, here: false, sure: true } : null;
  };
  const aboutOf = (r) => {
    if (r.package) return { name: r.name, kind: "class", inside: r.package[0], says: `class ${r.name}`, about: "", makes: "", at: r.at, spots: [], sure: true, here: false, manual: null, package: r.package[1], above: 0, below: 0 };
    const { says, about, full: _, type: __, depth: ___, end: ____, ...place } = r.found;
    return { name: place.name, kind: place.kind, inside: place.inside, says, about, makes: "", at: r.at, spots: [place], sure: r.sure, here: r.here, manual: null, package: null, above: 0, below: 0 };
  };
  const usesOf = (all, found) => {
    const uses = [];
    for (const [path, text] of all) {
      for (const m of text.matchAll(new RegExp(`(?<![\\w$])${found.name.replace("$", "\\$")}(?!\\w)`, "g"))) {
        const place = spot(path, text, m.index, found.name, null);
        const r = resolve(all, { path, line: place.line, column: place.column });
        if (r?.found?.full !== found.full) continue;
        const inside = definitions(path, text).filter((d) => d.line <= place.line && place.line <= d.end).pop();
        uses.push({ ...place, inside: inside?.name ?? "", sure: true, how: r.here ? "defined" : /^use /.test(place.text) ? "imported" : "used" });
      }
    }
    return uses.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  };

  const plans = new Map();
  const undone = new Map();
  let count = 0;
  const swapped = (text, changes) => {
    const lines = text.split("\n");
    for (const c of changes) lines[c.line - 1] = c.after;
    return lines.join("\n");
  };

  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    site_code_ready: ({ site }) => filesOf(site).size,
    site_code_about: ({ site, here }) => {
      const r = resolve(texts(site, here.drafts), here);
      return r && aboutOf(r);
    },
    site_code_uses: ({ site, here }) => {
      const all = texts(site, here.drafts);
      const r = resolve(all, here);
      if (!r?.found) return null;
      const uses = usesOf(all, r.found);
      return { name: r.found.name, kind: r.found.kind, uses, files: new Set(uses.map((u) => u.path)).size };
    },
    site_code_tree: ({ site, here }) => {
      const all = texts(site, here.drafts);
      const known = everything(all);
      const r = resolve(all, here);
      const me = r?.found && (r.found.depth ? known.find((d) => d.full === r.found.inside) : r.found);
      if (!me) return null;
      const parent = (d) => {
        const name = / extends (\w+)/.exec(d.says)?.[1];
        return name && { name, full: full(all.get(d.path), name) };
      };
      const branch = (d, tie) => ({ spot: d, name: d.name, inside: d.inside, tie, more: [] });
      const above = (d) => {
        const p = parent(d);
        if (!p) return [];
        const found = known.find((k) => k.full === p.full);
        return [found ? { ...branch(found, "extends"), more: above(found) } : { spot: null, name: p.name, inside: p.full.split("\\").slice(0, -1).join("\\"), tie: "extends", more: [] }];
      };
      const below = (d) => known.filter((k) => !k.depth && parent(k)?.full === d.full).map((k) => ({ ...branch(k, "extends"), more: below(k) }));
      return { me: branch(me, null), above: above(me), below: below(me) };
    },
    site_code_implementations: () => [],
    site_code_complete: ({ site, here, asked }) => {
      const all = texts(site, here.drafts);
      const text = all.get(here.path) ?? "";
      const now = (text.split("\n")[here.line - 1] ?? "").slice(0, here.column - 1);
      const typed = /\w*$/.exec(now)[0];
      const before = now.slice(0, now.length - typed.length);
      const known = everything(all);
      const from = here.column - typed.length;
      const item = (d, rank) => ({ name: d.name.replace("$", ""), put: d.name.replace("$", ""), kind: d.kind, says: d.says, call: d.kind === "method", takes: /\(\S/.test(d.says) && !/\(\)/.test(d.says), also: null, rank });
      const owner = /\$this->(\w+)->$/.exec(before)?.[1];
      const held = owner && known.find((d) => d.path === here.path && d.name === `$${owner}`);
      const of = held ? full(text, held.type) : /\$this->$/.test(before) ? known.find((d) => d.path === here.path && !d.depth)?.full : null;
      if (of) return { line: here.line, from, to: here.column, whole: true, items: known.filter((d) => d.inside === of && d.depth && d.name !== "__construct" && (!held || !/^private|^protected/.test(d.says))).map((d) => item(d, 200)) };
      if (!/^[A-Z]/.test(typed) && !asked) return null;
      const names = known.filter((d) => !d.depth && d.name.toLowerCase().startsWith(typed.toLowerCase()));
      return { line: here.line, from, to: here.column, whole: true, items: names.map((d) => ({ ...item(d, 150), says: d.full })) };
    },
    site_code_outline: ({ site, path, drafts }) => {
      const text = texts(site, drafts).get(path);
      return text ? definitions(path, text) : [];
    },
    site_code_symbols: ({ site, query, drafts }) => everything(texts(site, drafts)).filter((d) => query && d.name.toLowerCase().includes(query.toLowerCase())).slice(0, 60),
    site_code_actions: ({ site, path, selected, drafts }) => {
      const r = resolve(texts(site, drafts), { path, line: selected.from[0], column: selected.from[1] });
      if (!r?.found || /^__/.test(r.found.name)) return [];
      const word = { class: "class", method: "method", property: "property", function: "function" }[r.found.kind] ?? "name";
      return [{ id: "rename", title: `Rename the ${word} ${r.found.name}`, asks: ["Another name", r.found.name], with: "" }];
    },
    site_code_plan: ({ site, wanted, drafts }) => {
      const all = texts(site, drafts);
      const r = resolve(all, { path: wanted.path, line: wanted.selected.from[0], column: wanted.selected.from[1] });
      if (!r?.found) fail("There is nothing here that can have another name.");
      const { found } = r;
      const value = wanted.value.trim();
      if (!/^\$?[A-Za-z_]\w*$/.test(value)) fail("A name has letters, digits and _, and doesn't begin with a digit.");
      if (value === found.name) fail("It is called that already.");
      const lines = new Map();
      for (const use of usesOf(all, found)) {
        const key = `${use.path}:${use.line}`;
        const before = lines.get(key)?.after ?? use.text;
        lines.set(key, { path: use.path, line: use.line, before: use.text, after: before.replace(new RegExp(`(?<![\\w$])${found.name.replace("$", "\\$")}(?!\\w)`, "g"), value), sure: true });
      }
      const files = new Map();
      let id = 0;
      for (const { path, ...change } of lines.values()) files.set(path, [...(files.get(path) ?? []), { id: (id += 1), ...change }]);
      const moves = found.depth || found.kind === "function" ? [] : [{ from: found.path, to: found.path.replace(/[^/]+(?=\.php$)/, value) }];
      const plan = { id: (count += 1), title: `${found.name} becomes ${value}`, files: [...files].map(([path, changes]) => ({ path, changes })), moves, notes: [] };
      plans.set(plan.id, plan);
      return plan;
    },
    site_code_apply: ({ site, id, skip, drafts }) => {
      const plan = plans.get(id);
      const out = {};
      undone.set(id, { site, files: new Map(plan.files.map((f) => [f.path, filesOf(site).get(f.path).body])), moves: plan.moves });
      for (const { path, changes } of plan.files) {
        const text = swapped(drafts[path] ?? filesOf(site).get(path).body, changes.filter((c) => !skip.includes(c.id)));
        if (path in drafts) out[path] = text;
        else write(site, path, text);
      }
      for (const { from, to } of plan.moves) {
        filesOf(site).set(to, filesOf(site).get(from));
        filesOf(site).delete(from);
      }
      return { id, files: plan.files.length, drafts: out, moves: plan.moves };
    },
    site_code_undo: ({ site, id }) => {
      const was = undone.get(id);
      for (const { from, to } of was.moves) {
        filesOf(site).set(from, filesOf(site).get(to));
        filesOf(site).delete(to);
      }
      for (const [path, body] of was.files) write(site, path, body);
      return { id, files: was.files.size, drafts: {}, moves: was.moves.map(({ from, to }) => ({ from: to, to: from })) };
    },
    site_open_outside: () => null,
  };
})();
