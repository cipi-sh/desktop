/*
 * Fixtures for the models that run on this computer: see ../mock.js. The
 * verdicts are those of `crates/cipi-local-ai` for each of these computers.
 *
 * `__SHOT.computer`: "small" (8 GB), "plain" (no graphics), or a Mac with 48 GB.
 * `__SHOT.localAi`: "none" (no model yet), "getting" (one on its way) or
 * "working" (one in memory).
 */
(() => {
  const shot = { ...Object.fromEntries(new URLSearchParams(globalThis.location?.search ?? "")), ...globalThis.__SHOT };
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const GB = 1e9;
  const GIB = 1024 ** 3;
  const small = shot.computer === "small";
  const plain = shot.computer === "plain";
  const computer = {
    chip: plain ? "Intel Core i5-1235U" : small ? "Apple M3" : "Apple M4 Pro",
    memory: (small ? 8 : plain ? 16 : 48) * GIB,
    graphics: plain ? "none" : "shared",
    usable: small ? 5_726_623_060 : plain ? 8 * GIB : 38_654_705_664,
    bandwidth: null,
    free: 412 * GB,
  };
  // size, memory it needs, pace here
  const model = (id, name, maker, size, needs, pace, good) => {
    const fits = needs * GB <= computer.usable;
    return { id, name, maker, size: size * GB, good, fit: fits ? "good" : "no", needs: needs * GB, context: fits ? 65_536 : 32_768, pace: fits ? (plain ? "slow" : pace) : null, here: false, speed: null };
  };
  const models = [
    model("mimo-v2.6:9b", "MiMo V2.6 9B", "Xiaomi", 6.6, 10.25, "steady", "Questions about the code, and small changes in one file."),
    model("gpt-oss:20b", "gpt-oss 20B", "OpenAI", 13.8, 16.9, "quick", "Small and quick changes. It answers fast for what it knows."),
    model("qwen3.8:27b", "Qwen3.8 27B", "Alibaba", 17.7, 23.5, "slow", "Changes across a few files. The careful one of its size."),
    model("muse-glimmer-1.5:30b", "Muse Glimmer 1.5", "Meta", 19.2, 21.6, "slow", "Made for coding agents on a computer with 32 GB."),
    model("qwen3.6:35b", "Qwen3.6 35B", "Alibaba", 22.6, 25.4, "quick", "The quick one of its size, for everyday work."),
    model("flint-1.1:40b-a2b", "Flint 1.1", "Recursive", 24.2, 27.7, "quick", "Made for coding agents, and quick."),
    model("qwen4:35b-a3b", "Qwen4 35B", "Alibaba", 37, 39.2, "quick", "Long work in many steps, and still quick."),
    model("qwen3-coder-next:latest", "Qwen3 Coder Next", "Alibaba", 51.7, 54, "quick", "Made for code alone. The most a computer on a desk can do today."),
  ];
  const find = (id) => models.find((m) => m.id === id);
  const others = [];
  const coming = new Map();
  let loaded = null;
  const runner = { version: "0.40.26", own: true, size: 0.199 * GB };
  if (small || plain || shot.localAi === "none" || shot.localAi === "getting") runner.version = null;
  else {
    Object.assign(find("gpt-oss:20b"), { here: true, speed: { reads: 620, writes: 52 } });
    if (shot.localAi === "working") loaded = { id: "gpt-oss:20b", size: 16.9 * GB, graphics: 16.9 * GB };
  }
  const best = small || plain ? null : "flint-1.1:40b-a2b";
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const able = () => [...models.filter((m) => m.here).reverse(), ...others].map((m) => m.id);
  // For the accounts of ./site.js.
  globalThis.__LOCAL_ABLE = able;

  async function get(id) {
    const size = find(id)?.size ?? 9.6 * GB;
    const job = { stopped: false, step: { id, part: runner.version ? "model" : "program", done: 0, total: runner.version ? size : runner.size } };
    coming.set(id, job);
    const run = async (part, total, steps) => {
      for (let i = 0; i <= steps && !job.stopped; i++) {
        job.step = { id, part, done: Math.round((total * i) / steps), total };
        globalThis.__EMIT("local-ai", { event: "going", ...job.step });
        await wait(160);
      }
    };
    if (!runner.version) await run("program", runner.size, 8);
    if (!job.stopped) runner.version = "0.40.26";
    await run("model", size, 40);
    if (job.stopped) return;
    coming.delete(id);
    if (find(id)) find(id).here = true;
    else others.push({ id, size, tools: true, fit: "good", needs: size + 2 * GB, context: 65_536, pace: null, speed: null });
    globalThis.__EMIT("local-ai", { event: "ready", id });
  }
  if (shot.localAi === "getting") coming.set(best, { stopped: false, step: { id: best, part: "model", done: 9.3 * GB, total: 24.2 * GB } });

  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    local_ai_view: async () => {
      await wait(80);
      return clone({ computer, runner, best, models, others, loaded, coming: [...coming.values()].map((j) => j.step), spare: 8 * GB });
    },
    local_ai_look: async ({ typed }) => {
      await wait(500);
      const id = typed.trim().replace(/^ollama (run|pull) /, "");
      if (/nothing|missing/.test(id)) throw { code: "local_ai", message: `There is no model called ${id} in the library of Ollama.` };
      const known = find(id);
      if (known) return { id, size: known.size, tools: true, fit: known.fit, needs: known.needs, context: known.context, pace: null };
      const size = 9.6 * GB;
      return { id, size, tools: !/embed/.test(id), fit: size + 2 * GB <= computer.usable ? "good" : "no", needs: size + 2 * GB, context: 65_536, pace: null };
    },
    local_ai_get: ({ id }) => void get(id),
    local_ai_stop: ({ id }) => {
      const job = coming.get(id);
      if (job) job.stopped = true;
      coming.delete(id);
      globalThis.__EMIT("local-ai", { event: "stopped", id });
    },
    local_ai_remove: ({ id }) => {
      if (find(id)) Object.assign(find(id), { here: false, speed: null });
      else others.splice(others.findIndex((m) => m.id === id), 1);
      if (loaded?.id === id) loaded = null;
      },
    local_ai_try: async ({ id }) => {
      await wait(1600);
      const speed = { reads: 560, writes: 47 };
      const m = find(id) ?? others.find((o) => o.id === id);
      if (m) m.speed = speed;
      loaded = { id, size: m?.needs ?? 10 * GB, graphics: m?.needs ?? 10 * GB };
      return speed;
    },
    local_ai_free: () => void (loaded = null),
    local_ai_remove_runner: () => void (runner.version = null),
  };
})();
