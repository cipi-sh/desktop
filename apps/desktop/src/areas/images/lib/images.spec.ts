import { describe, expect, it } from "vitest";

import rust from "../../../../../../crates/cipi-image/src/encode.rs?raw";
import { hex, rgb } from "./colour";
import { develop } from "./develop";
import { AS_IT_IS, isSeeThrough, isTouched, reset, COLOUR, type Edit, type Pixels } from "./edit";
import { enhance } from "./enhance";
import { addressOf, compared, copiesFor, formatOf, FORMATS, isCopyOfWordPress, isMoving, lookFor, renamed, tagOf } from "./files";
import { at, back, dragged, flipped, frameOf, matrixOf, sizeOf, turned, withRatio } from "./geometry";
import { LOOKS } from "./looks";
import { both, colourAround, maskSize, something, stroke, taken, withoutColour } from "./mask";

const edit = (more: Partial<Edit>): Edit => ({ ...AS_IT_IS, ...more });
type Paint = (x: number, y: number) => [number, number, number, number?];
function paint(width: number, height: number, of: Paint): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = of(x, y);
      data.set([r, g, b, a], (y * width + x) * 4);
    }
  return { width, height, data };
}
const pixel = ({ width, data }: Pixels, x: number, y: number): number[] => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 4)];
const one = (colour: [number, number, number, number?], more: Partial<Edit>): number[] => pixel(develop(paint(9, 9, () => colour), edit(more)), 4, 4);

describe("where each pixel goes", () => {
  const size = { width: 400, height: 200 };
  const corner = (e: Edit, x: number, y: number) => {
    const p = at(matrixOf(size, e), { x, y });
    return [Math.round(p.x) + 0, Math.round(p.y) + 0];
  };
  it("turns by quarters, clockwise", () => {
    expect(sizeOf(size, edit({ turn: 1 }))).toEqual({ width: 200, height: 400 });
    expect(corner(edit({ turn: 1 }), 0, 0)).toEqual([200, 0]);
    expect(corner(edit({ turn: 2 }), 0, 0)).toEqual([400, 200]);
    expect(corner(edit({ flipX: true }), 0, 0)).toEqual([400, 0]);
  });
  it("turns what is mirrored the way it is seen", () => {
    const mirrored = edit({ flipX: true });
    const then = { ...mirrored, ...turned(mirrored) };
    // The corner at the top right goes to the bottom right.
    expect(corner(mirrored, 0, 0)).toEqual([400, 0]);
    expect(corner(then, 0, 0)).toEqual([200, 400]);
  });
  it("comes back where it was after four quarters", () => {
    let e = edit({ crop: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 } });
    for (let i = 0; i < 4; i++) e = { ...e, ...turned(e) };
    expect(e.turn).toBe(0);
    expect(e.crop!.x).toBeCloseTo(0.1);
    expect(e.crop!.height).toBeCloseTo(0.4);
  });
  it("has no empty corner when it is tilted", () => {
    for (const tilt of [-30, -7, 3, 45]) {
      const e = edit({ tilt });
      const frame = frameOf(size, e);
      expect(frame.width / frame.height).toBeCloseTo(2);
      const inside = back(matrixOf(size, e));
      for (const [x, y] of [[0, 0], [frame.width, 0], [0, frame.height], [frame.width, frame.height]]) {
        const p = at(inside, { x: x!, y: y! });
        expect(p.x).toBeGreaterThan(-0.01);
        expect(p.x).toBeLessThan(size.width + 0.01);
        expect(p.y).toBeGreaterThan(-0.01);
        expect(p.y).toBeLessThan(size.height + 0.01);
      }
    }
    expect(frameOf(size, edit({ tilt: 45, corners: true })).width).toBeCloseTo(600 * Math.SQRT1_2);
  });
  it("goes back from what is seen to the picture", () => {
    const m = matrixOf(size, edit({ turn: 1, tilt: 12, flipY: true, crop: { x: 0.2, y: 0.1, width: 0.5, height: 0.5 } }));
    const p = at(back(m), at(m, { x: 130, y: 40 }));
    expect(p.x).toBeCloseTo(130);
    expect(p.y).toBeCloseTo(40);
  });
  it("mirrors the tilt and the crop too", () => {
    const more = flipped(edit({ tilt: 10, crop: { x: 0.1, y: 0, width: 0.2, height: 1 } }), true);
    expect(more.tilt).toBe(-10);
    expect(more.crop!.x).toBeCloseTo(0.7);
  });
  it("crops in a shape", () => {
    const box = withRatio(null, 1, size);
    expect(box).toEqual({ x: 0.25, y: 0, width: 0.5, height: 1 });
    expect(sizeOf(size, edit({ crop: box }))).toEqual({ width: 200, height: 200 });
  });
  it("drags a corner and stays inside", () => {
    const least = { width: 0.05, height: 0.05 };
    const box = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 };
    expect(dragged(box, "se", 2, 2, null, least)).toEqual({ x: 0.2, y: 0.2, width: 0.8, height: 0.8 });
    expect(dragged(box, "w", 1, 0, null, least).width).toBeCloseTo(0.05);
    expect(dragged(box, "move", -1, 1, null, least)).toMatchObject({ x: 0, y: 0.6 });
    const fixed = dragged(box, "e", 0.9, 0, 0.5, least);
    expect(fixed.width / fixed.height).toBeCloseTo(0.5);
    expect(fixed.y + fixed.height).toBeLessThanOrEqual(1.0001);
  });
});

describe("the colours", () => {
  it("leaves alone what was not asked for", () => {
    const from = paint(8, 8, (x, y) => [x * 30, y * 30, 120, 200]);
    expect([...develop({ ...from, data: from.data.slice() }, AS_IT_IS).data]).toEqual([...from.data]);
  });
  it("moves each one the way its name says", () => {
    const grey: [number, number, number] = [120, 120, 120];
    expect(one(grey, { light: 50 })[0]).toBeGreaterThan(125);
    expect(one(grey, { light: -50 })[0]).toBeLessThan(115);
    expect(one([60, 60, 60], { contrast: 50 })[0]).toBeLessThan(60);
    expect(one([200, 200, 200], { contrast: 50 })[0]).toBeGreaterThan(200);
    expect(one([50, 50, 50], { shadows: 80 })[0]).toBeGreaterThan(55);
    expect(one([225, 225, 225], { highlights: -80 })[0]).toBeLessThan(222);
    const warm = one(grey, { warmth: 60 });
    expect(warm[0]! - warm[2]!).toBeGreaterThan(10);
    const grass = one([90, 140, 80], { saturation: -100 });
    expect(Math.max(...grass.slice(0, 3)) - Math.min(...grass.slice(0, 3))).toBeLessThan(3);
    const spun = one([200, 40, 40], { hue: 120 });
    expect(spun[1]).toBeGreaterThan(spun[0]!);
  });
  it("has no look that leaves a picture as it was, but the first", () => {
    for (const { id } of LOOKS) {
      const now = one([180, 90, 60], { look: id });
      if (id === "none") expect(now).toEqual([180, 90, 60, 255]);
      else expect(now.slice(0, 3), id).not.toEqual([180, 90, 60]);
      expect(one([180, 90, 60], { look: id, lookAmount: 0 }), id).toEqual([180, 90, 60, 255]);
    }
  });
  it("paints a drawing in one colour", () => {
    expect(one([10, 20, 30, 128], { paint: "solid", paintColour: "#84cc16" })).toEqual([132, 204, 22, 128]);
  });
  it("puts a colour behind what is see-through", () => {
    expect(one([0, 0, 0, 0], { behind: "#ff0000" })).toEqual([255, 0, 0, 255]);
    expect(one([0, 0, 0, 255], { opacity: 50 })[3]).toBeCloseTo(128, -1);
  });
  it("rounds the corners", () => {
    const round = develop(paint(40, 40, () => [9, 9, 9]), edit({ round: 100 }));
    expect(pixel(round, 0, 0)[3]).toBe(0);
    expect(pixel(round, 20, 0)[3]).toBeGreaterThan(200);
    expect(pixel(round, 20, 20)[3]).toBe(255);
  });
  it("blurs without bringing in the colour of what is not there", () => {
    const half = develop(paint(40, 10, (x) => (x < 20 ? [255, 255, 255, 255] : [0, 0, 0, 0])), edit({ blur: 60 }));
    const [r, , , a] = pixel(half, 20, 5);
    expect(a).toBeLessThan(255);
    expect(a).toBeGreaterThan(0);
    expect(r).toBeGreaterThan(245);
  });
  it("reads and writes them", () => {
    expect(rgb("#84cc16")).toEqual([132, 204, 22]);
    expect(hex([132, 204, 22])).toBe("#84cc16");
  });
});

describe("what makes it better", () => {
  it("lights a dark photo and leaves a drawing alone", () => {
    const more = enhance(paint(64, 64, (x, y) => [20 + x, 18 + x, 22 + y]));
    expect(more.light).toBeGreaterThan(10);
    expect(more.whites).toBe(60);
    expect(enhance(paint(64, 64, (x) => (x < 30 ? [255, 255, 255] : [20, 90, 40])))).toEqual({});
  });
  it("does not darken much what is bright", () => {
    expect(enhance(paint(64, 64, (x, y) => [150 + x + y / 2, 150 + x, 150 + y])).light).toBeGreaterThanOrEqual(-20);
  });
});

describe("what is taken away", () => {
  const ring = paint(60, 60, (x, y) => {
    const d = Math.hypot(x - 30, y - 30);
    return d < 20 && d > 8 ? [20, 90, 60] : [255, 255, 255];
  });
  it("takes a colour where it touches, or everywhere", () => {
    const near = withoutColour(ring, [255, 255, 255], 12, { x: 0, y: 0 });
    expect(near.data[0]).toBe(0);
    expect(near.data[30 * 60 + 30]).toBe(255);
    const all = withoutColour(ring, [255, 255, 255], 12, null);
    expect(all.data[30 * 60 + 30]).toBe(0);
    expect(all.data[30 * 60 + 16]).toBe(255);
    expect(taken(all)).toBeGreaterThan(taken(near));
  });
  it("knows the colour around it, and where there is something", () => {
    expect(colourAround(ring)).toEqual([255, 255, 255]);
    const box = something(ring)!;
    expect(box.x * 60).toBe(11);
    expect(box.width * 60).toBeCloseTo(39);
    expect(something(paint(20, 20, (x, y) => [x * 12, y * 12, 0]))).toBeNull();
  });
  it("erases and brings back with the brush, without changing the mask there was", () => {
    const size = { width: 40, height: 40 };
    const gone = stroke(null, size, [{ x: 10, y: 20 }, { x: 30, y: 20 }], 5, 0, false);
    expect(gone.data[20 * 40 + 20]).toBe(0);
    expect(gone.data[5 * 40 + 20]).toBe(255);
    const again = stroke(gone, size, [{ x: 20, y: 20 }], 4, 0, true);
    expect(again.data[20 * 40 + 20]).toBe(255);
    expect(gone.data[20 * 40 + 20]).toBe(0);
    expect(both(gone, again).data[20 * 40 + 20]).toBe(0);
  });
  it("keeps the mask of a large photo small", () => {
    expect(maskSize({ width: 6000, height: 4000 })).toEqual({ width: 2400, height: 1600 });
    expect(maskSize({ width: 300, height: 200 })).toEqual({ width: 300, height: 200 });
  });
  it("knows when a JPEG would fill something", () => {
    expect(isSeeThrough(AS_IT_IS)).toBe(false);
    expect(isSeeThrough(edit({ round: 10 }))).toBe(true);
    expect(isSeeThrough(edit({ round: 10, behind: "#ffffff" }))).toBe(false);
  });
  it("goes back to how it was, in part", () => {
    const e = edit({ light: 20, turn: 1 });
    expect(isTouched(e, COLOUR)).toBe(true);
    expect({ ...e, ...reset(COLOUR) }).toEqual(edit({ turn: 1 }));
  });
});

describe("the files", () => {
  it("has the same kinds as Rust", () => {
    const kinds = /enum Format \{([^}]*)\}/.exec(rust)![1]!.match(/^\s+[A-Z]\w+,/gm)!.map((k) => k.trim().replace(",", "").toLowerCase());
    expect(FORMATS.map((f) => f.id).sort()).toEqual(kinds.sort());
  });
  it("names them", () => {
    expect(renamed("public/a.b/hero.jpg", "webp")).toBe("public/a.b/hero.webp");
    expect(renamed("hero.jpeg", "jpeg", "-640")).toBe("hero-640.jpeg");
    expect(renamed("hero.webp", null, "-640")).toBe("hero-640.webp");
    expect(formatOf("LOGO.PNG")).toBe("png");
    expect(formatOf("logo.svg")).toBeNull();
    expect(lookFor("public/images/hero.jpg")).toBe("images/hero.jpg");
  });
  it("says where a page finds them", () => {
    expect(addressOf("public/images/hero.jpg", "laravel", "public").text).toBe("/images/hero.jpg");
    expect(addressOf("storage/app/public/products/mug.jpg", "laravel", "public").text).toBe("/storage/products/mug.jpg");
    expect(addressOf("resources/images/a.jpg", "laravel", "public")).toEqual({ text: "{{ Vite::asset('resources/images/a.jpg') }}", blade: true });
    expect(addressOf("wp-content/uploads/a.jpg", "wordpress", "").text).toBe("/wp-content/uploads/a.jpg");
  });
  it("writes the tag, with its copies", () => {
    expect(copiesFor(1920)).toEqual([640, 1280]);
    expect(copiesFor(700)).toEqual([]);
    expect(tagOf("/a.webp", { width: 1920, height: 1080 }, [{ src: "/a-640.webp", width: 640 }])).toBe('<img src="/a.webp" srcset="/a-640.webp 640w, /a.webp 1920w" sizes="(min-width: 1920px) 1920px, 100vw" width="1920" height="1080" alt="" loading="lazy">');
  });
  it("leaves out the sizes WordPress made, and nothing else", () => {
    const all = new Set(["wp-content/uploads/a.jpg", "wp-content/uploads/b-scaled.jpg", "public/c.jpg"]);
    expect(isCopyOfWordPress("wp-content/uploads/a-300x200.jpg", all)).toBe(true);
    expect(isCopyOfWordPress("wp-content/uploads/b-300x200.jpg", all)).toBe(true);
    expect(isCopyOfWordPress("wp-content/uploads/z-300x200.jpg", all)).toBe(false);
    expect(isCopyOfWordPress("public/c-300x200.jpg", all)).toBe(false);
  });
  it("knows the ones that move", () => {
    const frame = [0x21, 0xf9, 4, 0, 0, 0, 0, 0];
    const gif = (...rest: number[]) => new Uint8Array([...[..."GIF89a"].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, 0, 0, 0, ...rest, 0, 0, 0, 0]);
    expect(isMoving(gif(...frame))).toBe(false);
    expect(isMoving(gif(...frame, ...frame))).toBe(true);
  });
  it("compares their weight", () => {
    expect(compared(1000, 580)).toBe("42% smaller");
    expect(compared(1000, 1000)).toBe("As large as before");
    expect(compared(1000, 1500)).toBe("50% larger");
    expect(compared(1000, 3000)).toBe("3 times larger");
    expect(compared(0, 10)).toBe("");
  });
});
