/*
 * Fixtures for the Images area: see ../mock.js. The pictures are painted here,
 * since none can be fetched, and the browser makes the files that the app
 * makes in Rust. `finder: "new"` is before the first background is removed.
 */
(() => {
  const shot = { ...Object.fromEntries(new URLSearchParams(location.search)), ...globalThis.__SHOT };
  const wait = (time) => new Promise((done) => setTimeout(done, time));
  const now = Math.floor(Date.now() / 1000);
  const blend = (pen, x0, y0, x1, y1, ...stops) => {
    const g = pen.createLinearGradient(x0, y0, x1, y1);
    stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
    return g;
  };
  const shape = (pen, fill, draw) => {
    pen.beginPath();
    draw();
    pen.fillStyle = fill;
    pen.fill();
  };

  // ── what is painted, on a square of 1000 or on 1600 by 900 ──
  function mug(pen, only) {
    if (!only) {
      pen.fillStyle = blend(pen, 0, 0, 0, 1000, "#e9dfd0", "#d8c6ab");
      pen.fillRect(0, 0, 1000, 1000);
      pen.fillStyle = blend(pen, 0, 690, 0, 1000, "#b99a72", "#8f7149");
      pen.fillRect(0, 690, 1000, 310);
      pen.filter = "blur(18px)";
      shape(pen, "rgba(50,34,16,0.45)", () => pen.ellipse(560, 842, 300, 42, 0, 0, 7));
      pen.filter = "none";
    }
    pen.lineWidth = 46;
    pen.strokeStyle = blend(pen, 700, 400, 860, 700, "#2f6f63", "#1b463e");
    pen.beginPath();
    pen.ellipse(716, 560, 112, 128, 0, -1.5, 1.6);
    pen.stroke();
    shape(pen, blend(pen, 270, 0, 740, 0, "#1f5148", "#3f8c7d", "#2c6a5f", "#173c35"), () => {
      pen.moveTo(272, 380);
      pen.lineTo(310, 800);
      pen.quadraticCurveTo(316, 850, 380, 852);
      pen.lineTo(630, 852);
      pen.quadraticCurveTo(694, 850, 700, 800);
      pen.lineTo(738, 380);
    });
    shape(pen, "#4fa291", () => pen.ellipse(505, 380, 233, 58, 0, 0, 7));
    shape(pen, blend(pen, 300, 340, 700, 430, "#4a2c17", "#7a4a26", "#3a2110"), () => pen.ellipse(505, 386, 208, 45, 0, 0, 7));
    shape(pen, "rgba(214,170,120,0.75)", () => pen.ellipse(470, 380, 96, 18, -0.1, 0, 7));
    shape(pen, "rgba(255,255,255,0.16)", () => {
      pen.moveTo(330, 440);
      pen.lineTo(372, 446);
      pen.lineTo(396, 800);
      pen.lineTo(362, 794);
    });
    pen.fillStyle = "#e9dfd0";
    pen.font = "700 92px 'Schibsted Grotesk Variable', sans-serif";
    pen.textAlign = "center";
    pen.fillText("acme", 520, 650);
  }
  function valley(pen) {
    pen.fillStyle = blend(pen, 0, 0, 0, 620, "#31456b", "#8d7a93", "#e0a487", "#f3cf9f");
    pen.fillRect(0, 0, 1600, 900);
    shape(pen, "#fbe6bd", () => pen.arc(1130, 470, 52, 0, 7));
    const ridge = (top, high, step, colour) =>
      shape(pen, colour, () => {
        pen.moveTo(0, 900);
        for (let x = 0; x <= 1600; x += 20) pen.lineTo(x, top - Math.abs(Math.sin(x / step) + Math.sin(x / (step * 0.37) + 2) * 0.45) * high);
        pen.lineTo(1600, 900);
      });
    ridge(600, 190, 190, "#7d6a86");
    ridge(650, 150, 140, "#57506f");
    ridge(700, 110, 230, "#34395a");
    pen.fillStyle = blend(pen, 0, 690, 0, 900, "#b98b86", "#3c4666", "#1d2640");
    pen.fillRect(0, 696, 1600, 204);
    pen.globalAlpha = 0.5;
    for (let i = 0; i < 26; i++) shape(pen, "#f3cf9f", () => pen.rect(1080 + Math.sin(i * 2.4) * (20 + i * 4), 706 + i * 7, 110 - i * 2, 2.5));
    pen.globalAlpha = 1;
    for (let i = 0; i < 34; i++) {
      const [x, h] = [i * 50 + Math.sin(i * 5) * 18, 60 + Math.abs(Math.sin(i * 1.7)) * 90];
      shape(pen, "#101a24", () => {
        pen.moveTo(x - 24, 900);
        pen.lineTo(x, 900 - h);
        pen.lineTo(x + 24, 900);
      });
    }
  }
  function logo(pen) {
    pen.fillStyle = "#ffffff";
    pen.fillRect(0, 0, 1200, 400);
    shape(pen, "#1f5148", () => pen.rect(110, 100, 200, 200));
    shape(pen, "#84cc16", () => pen.arc(210, 200, 62, 0, 7));
    pen.fillStyle = "#14201a";
    pen.font = "800 170px 'Schibsted Grotesk Variable', sans-serif";
    pen.fillText("acme", 370, 258);
  }
  const plates = (colour) => (pen) => {
    pen.fillStyle = blend(pen, 0, 0, 1000, 1000, "#f2efe9", "#ddd6ca");
    pen.fillRect(0, 0, 1000, 1000);
    pen.filter = "blur(16px)";
    shape(pen, "rgba(60,50,40,0.35)", () => pen.ellipse(515, 540, 350, 345, 0, 0, 7));
    pen.filter = "none";
    shape(pen, blend(pen, 200, 200, 800, 800, colour, "#22302b"), () => pen.arc(500, 500, 340, 0, 7));
    shape(pen, colour, () => pen.arc(500, 500, 232, 0, 7));
    shape(pen, "rgba(255,255,255,0.14)", () => pen.ellipse(420, 400, 130, 70, -0.7, 0, 7));
  };
  const SCENES = { mug: { paint: mug, size: [1000, 1000] }, valley: { paint: valley, size: [1600, 900] }, logo: { paint: logo, size: [1200, 400] }, plate: { paint: plates("#c2643f"), size: [1000, 1000] }, bowl: { paint: plates("#3d6c8f"), size: [1000, 1000] }, sand: { paint: plates("#c9a35c"), size: [1000, 1000] } };

  const pictures = {
    crm: [
      ["public/images/hero.jpg", "valley", 3200, 1800, 2_914_000, 30],
      ["storage/app/public/products/mug-green.jpg", "mug", 2400, 2400, 1_862_000, 3],
      ["storage/app/public/products/plate-terracotta.jpg", "plate", 2000, 2000, 1_104_000, 3],
      ["storage/app/public/products/bowl-blue.jpg", "bowl", 2000, 2000, 1_021_000, 3],
      ["public/images/logo.png", "logo", 1200, 400, 214_000, 210],
      ["storage/app/public/products/plate-sand.webp", "sand", 1200, 1200, 61_000, 3],
      ["resources/images/login.jpg", "valley", 1600, 900, 388_000, 90],
      ["public/favicon.ico", "logo", 48, 16, 4_200, 210],
    ],
    blog: [
      ["wp-content/uploads/2026/10/valley.jpg", "valley", 2560, 1440, 1_480_000, 60],
      ["wp-content/uploads/2026/10/valley-1024x576.jpg", "valley", 1024, 576, 168_000, 60],
      ["wp-content/uploads/2026/10/valley-300x169.jpg", "valley", 300, 169, 19_000, 60],
      ["wp-content/uploads/2026/11/mug.png", "mug", 1600, 1600, 3_340_000, 20],
    ],
  };
  const found = new Map(Object.entries(pictures).flatMap(([site, list]) => list.map(([path, scene, width, height, size, days]) => [`${site}:${path}`, { site, scene, path, width, height, size, at: now - days * 86_400 }])));
  const LOCAL = new Map([["/Users/jamie/Downloads/mug.jpg", "mug"], ["/Users/jamie/Downloads/valley.jpg", "valley"]]);

  const files = new Map();
  let last = "mug";
  const TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", avif: "image/webp", png: "image/png", ico: "image/png" };
  async function draw(scene, width, height, type, only = false) {
    const canvas = new OffscreenCanvas(width, height);
    const pen = canvas.getContext("2d");
    const { paint, size } = SCENES[scene];
    pen.scale(width / size[0], height / size[1]);
    paint(pen, only);
    return only ? pen.getImageData(0, 0, width, height) : (await canvas.convertToBlob({ type, quality: 0.9 })).arrayBuffer();
  }
  /** The file of a picture, for `site.js` too. */
  async function bytesOf(key, scene, width, height) {
    if (key.includes("mug")) last = "mug";
    if (!files.has(key)) files.set(key, draw(scene, width, height, TYPES[key.split(".").pop()] ?? "image/png"));
    return (await files.get(key)).slice(0);
  }
  /** As heavy as it is said to be: what follows the end of a file is not read. */
  const padded = (file, size) => {
    if (file.byteLength >= size) return file;
    const out = new Uint8Array(size);
    out.set(new Uint8Array(file));
    return out.buffer;
  };
  globalThis.__PICTURE = (site, path) => {
    const p = found.get(`${site}:${path}`);
    return p && bytesOf(`${site}:${path}`, p.scene, p.width, p.height).then((file) => padded(file, p.size));
  };
  const fail = (code, message) => {
    throw { code, message };
  };
  const put = (options) => JSON.parse(decodeURIComponent(options.headers.put));
  const written = new Map();
  let ready = shot.finder !== "new";

  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    images_in_site: ({ site }) => ({ pictures: [...found.values()].filter((p) => p.site === site).map(({ site: _, scene: __, ...p }) => p), more: false }),
    images_look: ({ paths }) => ({ pictures: paths.filter((p) => LOCAL.has(p)).map((path) => ({ path, size: 1_240_000, width: 2000, height: LOCAL.get(path) === "mug" ? 2000 : 1125, at: now })), more: false }),
    images_read: ({ path }) => (written.has(path) ? written.get(path).slice().buffer : LOCAL.has(path) ? bytesOf(path, LOCAL.get(path), 2000, LOCAL.get(path) === "mug" ? 2000 : 1125) : fail("unreadable", "It cannot be read.")),
    images_write: (bytes, _, options) => {
      const { path, replace } = put(options);
      if (!replace && written.has(path)) fail("exists", `There is already a ${path.split("/").pop()}.`);
      written.set(path, bytes);
      return null;
    },
    images_trash: () => null,
    images_finder: () => ({ ready, size: 4_574_861 }),
    images_encode: async (bytes, _, options) => {
      const { width, height, format, quality, size } = put(options);
      const from = new OffscreenCanvas(width, height);
      from.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(bytes.slice().buffer), width, height), 0, 0);
      const [w, h] = format === "ico" ? [48, 48] : (size ?? [width, height]);
      const to = new OffscreenCanvas(w, h);
      const pen = to.getContext("2d");
      if (format === "jpeg") {
        pen.fillStyle = "#ffffff";
        pen.fillRect(0, 0, w, h);
      }
      pen.drawImage(from, 0, 0, w, h);
      return (await to.convertToBlob({ type: TYPES[format], quality: (quality / 100) * (format === "avif" ? 0.8 : 1) })).arrayBuffer();
    },
    images_cut: async (_, __, options) => {
      const { width, height } = put(options);
      if (!ready) for (let n = 1; n <= 8; n++) (globalThis.__EMIT?.("images-arriving", [Math.round((4_574_861 * n) / 8), 4_574_861]), await wait(60));
      await wait(shot.slow ? 60_000 : 250);
      ready = true;
      const { data } = await draw(last, width, height, "", true);
      return Uint8Array.from({ length: width * height }, (_, i) => data[i * 4 + 3]).buffer;
    },
  };
})();
