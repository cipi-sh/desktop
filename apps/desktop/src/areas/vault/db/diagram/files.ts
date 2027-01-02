/** The marks of a drawing as a picture or as a document. */
import { PAPER, type Bounds, type Ink, type Mark } from "./marks";

const FONT = "'JetBrains Mono', ui-monospace, Menlo, Consolas, 'DejaVu Sans Mono', monospace";
const safe = (text: string): string => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function toSvgMarks(marks: readonly Mark[], ink: Record<Ink, string>): string {
  return marks
    .map((m) => {
      const line = "line" in m && m.line ? ` stroke="${ink[m.line]}" stroke-width="${"width" in m ? (m.width ?? 1) : 1.3}"${"dash" in m && m.dash ? ` stroke-dasharray="${m.dash}"` : ""}` : "";
      if (m.is === "box") return `<rect x="${m.x}" y="${m.y}" width="${m.w}" height="${m.h}" fill="${m.fill ? ink[m.fill] : "none"}"${line}/>`;
      if (m.is === "way") return `<path d="${m.d}" fill="none"${line}/>`;
      if (m.is === "dot") return `<circle cx="${m.x}" cy="${m.y}" r="${m.r}" fill="${ink[m.fill]}"${line}/>`;
      return `<text x="${m.x}" y="${m.y}" font-size="${m.size}" fill="${ink[m.ink]}"${m.bold ? ' font-weight="600"' : ""}${m.end ? ' text-anchor="end"' : ""} xml:space="preserve">${safe(m.text)}</text>`;
    })
    .join("");
}

export function toSvg(marks: readonly Mark[], b: Bounds, title = ""): string {
  const ground = `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${PAPER.paper}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x} ${b.y} ${b.w} ${b.h}" width="${Math.ceil(b.w)}" height="${Math.ceil(b.h)}" font-family="${FONT}">${title ? `<title>${safe(title)}</title>` : ""}${ground}${toSvgMarks(marks, PAPER)}</svg>`;
}

/** No side of a picture is longer: past this the webview gives up. */
const MOST = 8000;
export async function toPng(marks: readonly Mark[], b: Bounds): Promise<Uint8Array> {
  const scale = Math.min(2, MOST / b.w, MOST / b.h);
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.ceil(b.w * scale), height: Math.ceil(b.h * scale) });
  const to = canvas.getContext("2d");
  if (!to) throw new Error("The picture is too large to be made here. SVG and PDF have no such limit.");
  const face = (size: number, bold: boolean): string => `${bold ? 600 : 400} ${size}px ${FONT}`;
  await Promise.all([document.fonts?.load?.(face(12, false)), document.fonts?.load?.(face(12, true))]).catch(() => undefined);
  to.fillStyle = PAPER.paper;
  to.fillRect(0, 0, canvas.width, canvas.height);
  to.setTransform(scale, 0, 0, scale, -b.x * scale, -b.y * scale);
  for (const m of marks) {
    if (m.is === "text") {
      to.font = face(m.size, !!m.bold);
      to.textAlign = m.end ? "right" : "left";
      to.fillStyle = PAPER[m.ink];
      to.fillText(m.text, m.x, m.y);
      continue;
    }
    const path = new Path2D(m.is === "way" ? m.d : undefined);
    if (m.is === "box") path.rect(m.x, m.y, m.w, m.h);
    if (m.is === "dot") path.arc(m.x, m.y, m.r, 0, Math.PI * 2);
    if (m.is !== "way" && m.fill) {
      to.fillStyle = PAPER[m.fill];
      to.fill(path);
    }
    if (!m.line) continue;
    to.strokeStyle = PAPER[m.line];
    to.lineWidth = "width" in m ? (m.width ?? 1) : 1.3;
    to.setLineDash("dash" in m && m.dash ? m.dash.split(" ").map(Number) : []);
    to.stroke(path);
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("The picture is too large to be made here. SVG and PDF have no such limit.");
  return new Uint8Array(await blob.arrayBuffer());
}

// ── PDF: lines that stay sharp at any size, and text one can search ──

const num = (v: number): string => String(Math.round(v * 100) / 100);
const rgb = (hex: string): string => [1, 3, 5].map((i) => num(parseInt(hex.slice(i, i + 2), 16) / 255)).join(" ");
/** The fonts every reader has write Latin letters: the others become a ?. */
const LATIN: Record<string, number> = { "…": 0x85, "€": 0x80, "’": 0x92, "“": 0x93, "”": 0x94, "–": 0x96, "—": 0x97 };
function letters(text: string): string {
  return [...text]
    .map((c) => {
      const code = LATIN[c] ?? c.charCodeAt(0);
      const byte = c.length === 1 && code < 256 ? code : 63;
      return byte < 32 || byte > 126 || "()\\".includes(c) ? `\\${byte.toString(8).padStart(3, "0")}` : c;
    })
    .join("");
}
/** A page is at most 200 inches on a side. */
const PAGE = 14_400;

export function toPdf(marks: readonly Mark[], b: Bounds, title: string): Uint8Array {
  const scale = Math.min(0.75, PAGE / b.w, PAGE / b.h);
  const [w, h] = [b.w * scale, b.h * scale];
  const out = [`${num(scale)} 0 0 ${num(-scale)} ${num(-b.x * scale)} ${num(h + b.y * scale)} cm`];
  for (const m of marks) {
    if (m.is === "text") {
      const x = m.end ? m.x - [...m.text].length * m.size * 0.6 : m.x;
      out.push(`BT ${rgb(PAPER[m.ink])} rg /${m.bold ? "B" : "R"} ${num(m.size)} Tf 1 0 0 -1 ${num(x)} ${num(m.y)} Tm (${letters(m.text)}) Tj ET`);
      continue;
    }
    if (m.line) out.push(`${rgb(PAPER[m.line])} RG ${num("width" in m ? (m.width ?? 1) : 1.3)} w [${"dash" in m && m.dash ? m.dash : ""}] 0 d`);
    if (m.is !== "way" && m.fill) out.push(`${rgb(PAPER[m.fill])} rg`);
    if (m.is === "box") out.push(`${num(m.x)} ${num(m.y)} ${num(m.w)} ${num(m.h)} re`);
    else if (m.is === "way") {
      for (const [, op, rest = ""] of m.d.matchAll(/([MLC])([^MLC]*)/g)) out.push(`${rest.trim()} ${op === "M" ? "m" : op === "L" ? "l" : "c"}`);
    } else {
      const [k, { x, y, r }] = [m.r * 0.5523, m];
      const arc = (...v: number[]): string => `${v.map(num).join(" ")} c`;
      out.push(`${num(x + r)} ${num(y)} m`, arc(x + r, y + k, x + k, y + r, x, y + r), arc(x - k, y + r, x - r, y + k, x - r, y), arc(x - r, y - k, x - k, y - r, x, y - r), arc(x + k, y - r, x + r, y - k, x + r, y));
    }
    out.push(m.is === "way" ? "S" : m.fill && m.line ? "B" : m.fill ? "f" : "S");
  }
  const body = out.join("\n");
  const font = (name: string): string => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(w)} ${num(h)}] /Resources << /Font << /R 5 0 R /B 6 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    font("Courier"),
    font("Courier-Bold"),
    `<< /Title (${letters(title)}) /Producer (Cipi) >>`,
  ];
  let text = "%PDF-1.4\n";
  const at = objects.map((o, i) => {
    const start = text.length;
    text += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return start;
  });
  const end = text.length;
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${end}\n%%EOF\n`;
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

// ── on paper ──

type Part = [x: number, y: number, w: number, h: number];
/** Whether a mark is in a part of the drawing, or may be. */
export function within(m: Mark, [x, y, w, h]: Part): boolean {
  let [left, top, right, bottom] = [0, 0, 0, 0];
  if (m.is === "way") {
    const all = (m.d.match(/-?[\d.]+/g) ?? []).map(Number);
    const [xs, ys] = [all.filter((_, i) => i % 2 === 0), all.filter((_, i) => i % 2)];
    [left, top, right, bottom] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  } else if (m.is === "text") {
    const wide = m.text.length * m.size * 0.62;
    [left, top, right, bottom] = [m.end ? m.x - wide : m.x, m.y - m.size, m.end ? m.x : m.x + wide, m.y + m.size / 2];
  } else {
    const r = m.is === "dot" ? m.r : 0;
    [left, top, right, bottom] = m.is === "box" ? [m.x, m.y, m.x + m.w, m.y + m.h] : [m.x - r, m.y - r, m.x + r, m.y + r];
  }
  return right >= x - 2 && left <= x + w + 2 && bottom >= y - 2 && top <= y + h + 2;
}

/** Puts the drawing in the page, on one sheet or on as many as it takes to be
 *  read, and prints only that. */
export function print(marks: readonly Mark[], b: Bounds, title: string, readable: boolean): void {
  document.getElementById("print-sheets")?.remove();
  const wide = b.w >= b.h;
  // What is printed of an A4 or a Letter, at a size that can be read.
  const [w, h] = wide ? [1290, 840] : [860, 1230];
  const [across, down] = readable ? [Math.ceil(b.w / w), Math.ceil(b.h / h)] : [1, 1];
  const host = Object.assign(document.createElement("div"), { id: "print-sheets" });
  for (let y = 0; y < down; y++) {
    for (let x = 0; x < across; x++) {
      const box: Part = readable ? [b.x + x * w, b.y + y * h, w, h] : [b.x, b.y, b.w, b.h];
      const here = readable ? marks.filter((m) => within(m, box)) : marks;
      // A sheet with nothing on it, or only ties that pass by, is not printed.
      if (readable && !here.some((m) => m.is !== "way")) continue;
      const page = across * down > 1 ? `, ${y * across + x + 1} of ${across * down}: row ${y + 1}, column ${x + 1}` : "";
      host.insertAdjacentHTML("beforeend", `<section><p>${safe(title)}${page}</p><svg viewBox="${box.join(" ")}" font-family="${FONT}">${toSvgMarks(here, PAPER)}</svg></section>`);
    }
  }
  const style = document.createElement("style");
  style.textContent = `#print-sheets{display:none}@media print{@page{size:${wide ? "landscape" : "portrait"};margin:9mm}html,body{height:auto!important;overflow:visible!important;background:#fff!important}body>*:not(#print-sheets){display:none!important}#print-sheets{display:block}#print-sheets section{height:calc(100vh - 1px);display:flex;flex-direction:column;break-after:page;overflow:hidden}#print-sheets section:last-child{break-after:auto}#print-sheets p{font:9pt sans-serif;color:#51605a;margin:0 0 2mm}#print-sheets svg{flex:1;min-height:0;width:100%}}`;
  host.append(style);
  document.body.append(host);
  // The system's window opens after this returns: the sheets stay until the
  // user is back here.
  const done = (): void => {
    window.removeEventListener("afterprint", later);
    window.removeEventListener("pointerdown", later, true);
    host.remove();
  };
  const later = (): void => void setTimeout(done, 300);
  setTimeout(() => {
    window.addEventListener("afterprint", later);
    window.addEventListener("pointerdown", later, true);
    window.print();
  }, 50);
}
