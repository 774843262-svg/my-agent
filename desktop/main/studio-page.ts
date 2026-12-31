/**
 * Runs inside the hidden drawing page. Everything it needs is in this function,
 * because only its source text reaches the page.
 */
export interface DrawInput { width: number; height: number; kind: string; svg?: string | undefined; script?: string | undefined }
export interface Drawn { svg: string; png: string; problems: string[]; facts: string }

export async function drawInPage({ width, height, kind, svg: source, script }: DrawInput): Promise<Drawn | { error: string }> {
  const NS = "http://www.w3.org/2000/svg";
  const short = (text: string) => JSON.stringify(text.replace(/\s+/g, " ").trim().slice(0, 40));
  const round = (value: number) => Math.round(value * 10) / 10;
  document.body.replaceChildren();
  document.body.style.margin = "0";

  let root: SVGSVGElement;
  if (source !== undefined) {
    // Models often forget the namespace, and without it nothing is a shape.
    const complete = source.trim().replace(/^<svg(?![^>]*\sxmlns=)/, `<svg xmlns="${NS}"`).replace(/^<svg(?=[^>]*>[\s\S]*\sxlink:)(?![^>]*\sxmlns:xlink=)/, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
    const parsed = new DOMParser().parseFromString(complete, "image/svg+xml");
    const broken = parsed.querySelector("parsererror");
    if (broken) return { error: "The SVG is not valid XML: " + (broken.textContent ?? "").replace(/\s+/g, " ").slice(0, 300) };
    if (parsed.documentElement.localName !== "svg") return { error: "The markup must be one <svg> element." };
    root = document.importNode(parsed.documentElement, true) as unknown as SVGSVGElement;
    if (!root.hasAttribute("viewBox")) root.setAttribute("viewBox", `0 0 ${width} ${height}`);
  } else {
    root = document.createElementNS(NS, "svg");
    root.setAttribute("viewBox", `0 0 ${width} ${height}`);
  }
  root.setAttribute("width", String(width));
  root.setAttribute("height", String(height));
  root.setAttribute("font-family", root.getAttribute("font-family") ?? "PingFang SC, Helvetica Neue, Arial, sans-serif");
  document.body.append(root);

  // The kit for scripts. Small pieces that are tedious or error-prone to write as raw markup.
  if (script !== undefined) {
    type Attrs = Record<string, unknown>;
    type Point = [number, number];
    let ids = 0;
    const defs = document.createElementNS(NS, "defs");
    root.append(defs);
    const el = (tag: string, attrs: Attrs = {}, parent: Element = root) => {
      const node = document.createElementNS(NS, tag);
      for (const [name, value] of Object.entries(attrs)) if (value !== undefined && value !== null) node.setAttribute(name, String(value));
      parent.append(node);
      return node;
    };
    let state = 7;
    const rand = () => {
      state = state + 0x6d2b79f5 | 0;
      let t = Math.imul(state ^ state >>> 15, 1 | state);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
    const between = (low: number, high: number) => low + rand() * (high - low);
    const rgb = (color: string) => {
      const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1];
      if (!hex) throw Error(`Colors for mix, shade and tint must be #rgb or #rrggbb, not ${short(String(color))}`);
      const full = hex.length === 3 ? [...hex].map(c => c + c).join("") : hex;
      return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16));
    };
    const mix = (a: string, b: string, t = 0.5) => {
      const [from, to] = [rgb(a), rgb(b)];
      return "#" + from.map((value, i) => Math.round(value + (to[i]! - value) * t).toString(16).padStart(2, "0")).join("");
    };
    const stops = (node: Element, colors: (string | [number, string, number?])[]) => colors.forEach((stop, i) => {
      const [offset, color, opacity] = typeof stop === "string" ? [i / Math.max(1, colors.length - 1), stop] : stop;
      el("stop", { offset, "stop-color": color, "stop-opacity": opacity }, node);
    });
    const smooth = (points: Point[], closed = false) => {
      const at = (i: number) => closed ? points[(i + points.length) % points.length]! : points[Math.max(0, Math.min(points.length - 1, i))]!;
      let d = `M${round(points[0]![0])} ${round(points[0]![1])}`;
      for (let i = 0; i < (closed ? points.length : points.length - 1); i++) {
        const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        d += `C${round(p1[0] + (p2[0] - p0[0]) / 6)} ${round(p1[1] + (p2[1] - p0[1]) / 6)} ${round(p2[0] - (p3[0] - p1[0]) / 6)} ${round(p2[1] - (p3[1] - p1[1]) / 6)} ${round(p2[0])} ${round(p2[1])}`;
      }
      return d + (closed ? "Z" : "");
    };
    const filter = (build: (node: Element) => void) => {
      const id = "f" + ++ids;
      build(el("filter", { id, x: "-50%", y: "-50%", width: "200%", height: "200%" }, defs));
      return `url(#${id})`;
    };
    const art = {
      w: width, h: height, svg: root, defs, el, rand, between, mix, smooth,
      seed: (value: number) => { state = value | 0; },
      pick: <T>(list: T[]) => list[Math.floor(rand() * list.length)]!,
      shade: (color: string, amount = 0.2) => mix(color, "#000000", amount),
      tint: (color: string, amount = 0.2) => mix(color, "#ffffff", amount),
      group: (attrs: Attrs = {}, parent: Element = root) => el("g", attrs, parent),
      linear(colors: (string | [number, string, number?])[], angle = 90) {
        const id = "g" + ++ids;
        const [x, y] = [Math.cos(angle * Math.PI / 180) / 2, Math.sin(angle * Math.PI / 180) / 2];
        stops(el("linearGradient", { id, x1: round((0.5 - x) * 100) + "%", y1: round((0.5 - y) * 100) + "%", x2: round((0.5 + x) * 100) + "%", y2: round((0.5 + y) * 100) + "%" }, defs), colors);
        return `url(#${id})`;
      },
      radial(colors: (string | [number, string, number?])[], cx = 0.5, cy = 0.5, r = 0.5) {
        const id = "g" + ++ids;
        stops(el("radialGradient", { id, cx, cy, r }, defs), colors);
        return `url(#${id})`;
      },
      blob(cx: number, cy: number, r: number, wobble = 0.12, count = 9) {
        return smooth(Array.from({ length: count }, (_, i): Point => {
          const angle = i / count * Math.PI * 2;
          const reach = r * (1 + between(-wobble, wobble));
          return [cx + Math.cos(angle) * reach, cy + Math.sin(angle) * reach];
        }), true);
      },
      /** A hill or mountain line across the canvas, closed at the bottom. */
      ridge(y: number, rise: number, count = 7, bottom = height) {
        const points = Array.from({ length: count + 1 }, (_, i): Point => [i / count * width, y - rise * (i % 2 ? between(0.55, 1) : between(0, 0.4))]);
        points[0]![0] = -10;
        points[count]![0] = width + 10;
        return `${smooth(points)}L${width + 10} ${bottom}L-10 ${bottom}Z`;
      },
      scatter(count: number, area: { x: number; y: number; w: number; h: number }, gap: number, place: (x: number, y: number, i: number) => void) {
        const used: Point[] = [];
        for (let tries = 0; tries < count * 30 && used.length < count; tries++) {
          const point: Point = [between(area.x, area.x + area.w), between(area.y, area.y + area.h)];
          if (used.some(([x, y]) => Math.hypot(x - point[0], y - point[1]) < gap)) continue;
          place(point[0], point[1], used.length);
          used.push(point);
        }
      },
      shadow: (blur = 12, dy = 6, opacity = 0.25, color = "#000000") => filter(node => el("feDropShadow", { dx: 0, dy, stdDeviation: blur, "flood-color": color, "flood-opacity": opacity }, node)),
      blur: (amount = 8) => filter(node => el("feGaussianBlur", { stdDeviation: amount }, node)),
      glow: (amount = 12) => filter(node => {
        el("feGaussianBlur", { stdDeviation: amount, result: "b" }, node);
        const merge = el("feMerge", {}, node);
        el("feMergeNode", { in: "b" }, merge);
        el("feMergeNode", { in: "SourceGraphic" }, merge);
      }),
      grain(opacity = 0.08) {
        const id = "f" + ++ids;
        const node = el("filter", { id, x: 0, y: 0, width: "100%", height: "100%" }, defs);
        el("feTurbulence", { type: "fractalNoise", baseFrequency: 0.8, numOctaves: 2, seed: 3 }, node);
        el("feColorMatrix", { type: "saturate", values: 0 }, node);
        return el("rect", { width, height, filter: `url(#${id})`, opacity, style: "mix-blend-mode:overlay" });
      },
      /** Wraps to maxWidth. y is the top of the first line. Returns the bottom of the last one. */
      text(content: string, { x, y, size = 24, maxWidth = Infinity, lineHeight = 1.35, parent = root, ...attrs }: Attrs & { x: number; y: number; size?: number; maxWidth?: number; lineHeight?: number; parent?: Element }) {
        const node = el("text", { "font-size": size, ...attrs }, parent) as SVGTextElement;
        const lines: string[] = [];
        for (const paragraph of String(content).split("\n")) {
          let line = "";
          for (const part of paragraph.match(/[a-zA-Z0-9.,:;!?'"%()+/&@#$_-]+\s*|\s+|./gu) ?? []) {
            node.textContent = (line + part).trimEnd();
            if (line && node.getComputedTextLength() > maxWidth) {
              lines.push(line.trimEnd());
              line = part.trimStart();
            } else line += part;
          }
          lines.push(line.trimEnd());
        }
        node.textContent = "";
        lines.forEach((line, i) => { el("tspan", { x, y: round(y + size * 0.88 + i * size * lineHeight) }, node).textContent = line; });
        return y + size * (1 + (lines.length - 1) * lineHeight);
      },
    };
    try {
      await (new Function("art", `"use strict";return (async()=>{${script}\n})()`) as (kit: typeof art) => Promise<unknown>)(art);
    } catch (error) {
      return { error: "The script stopped: " + (error instanceof Error ? error.name + ": " + error.message : String(error)).slice(0, 400) };
    }
  }

  // What is saved must be a picture and nothing else.
  for (const node of root.querySelectorAll("script, foreignObject, iframe, animate, animateTransform, animateMotion, set")) node.remove();
  for (const node of [root, ...root.querySelectorAll("*")]) {
    for (const { name, value } of [...node.attributes]) {
      if (/^on/i.test(name) || /(^|:)href$/i.test(name) && !/^\s*(#|data:image\/(png|jpeg|webp);)/i.test(value) || /url\(\s*['"]?\s*(?!['"]?#)/i.test(value)) node.removeAttribute(name);
    }
    if (node.localName === "style" && /@import|url\(\s*['"]?\s*(?!#)/i.test(node.textContent ?? "")) node.remove();
  }

  const scale = Math.max(1, Math.min(2, 4096 / Math.max(width, height)));
  const markup = () => {
    root.setAttribute("xmlns", NS);
    return new XMLSerializer().serializeToString(root);
  };
  async function paint(factor: number) {
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(markup());
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * factor);
    canvas.height = Math.round(height * factor);
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { canvas, context };
  }

  let final: Awaited<ReturnType<typeof paint>>;
  try {
    final = await paint(scale);
  } catch {
    return { error: "The picture could not be painted. Look for broken filters, gradients or paths." };
  }
  const problems: string[] = [];
  const shapes = [...root.querySelectorAll<SVGGraphicsElement>("path, rect, circle, ellipse, line, polyline, polygon, text, use, image")].filter(node => !node.closest("defs, clipPath, mask, pattern, symbol, marker"));
  const texts = shapes.filter(node => node.localName === "text" && node.textContent?.trim());
  const box = (node: Element) => node.getBoundingClientRect();
  const base = box(root);
  const place = (rect: DOMRect) => `x ${Math.round(rect.left - base.left)}–${Math.round(rect.right - base.left)}, y ${Math.round(rect.top - base.top)}–${Math.round(rect.bottom - base.top)}`;

  const outside = texts.filter(node => { const r = box(node); return r.left < base.left - 1 || r.top < base.top - 1 || r.right > base.right + 1 || r.bottom > base.bottom + 1; });
  for (const node of outside.slice(0, 5)) problems.push(`Text ${short(node.textContent!)} runs off the canvas (${place(box(node))}; the canvas is ${width}×${height}).`);

  // Several <text> with one word each are normal, so only clear overlaps count.
  let overlaps = 0;
  // A text box includes the line spacing. The letters fill roughly the middle of it.
  const letters = (node: Element) => { const r = box(node); return new DOMRect(r.x, r.y + r.height * 0.16, r.width, r.height * 0.66); };
  texts.forEach((node, i) => {
    const a = letters(node);
    for (const other of texts.slice(i + 1)) {
      const b = letters(other);
      const shared = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      if (shared > 0.18 * Math.min(a.width * a.height, b.width * b.height) && node.textContent !== other.textContent && ++overlaps <= 5) problems.push(`Text ${short(node.textContent!)} overlaps ${short(other.textContent!)} (${place(a)} and ${place(b)}).`);
    }
  });

  const rects = shapes.filter(node => node.localName === "rect").map(box);
  let spills = 0;
  for (const node of texts) {
    const r = box(node);
    const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
    const home = rects.filter(b => x > b.left && x < b.right && y > b.top && y < b.bottom).sort((a, b) => a.width * a.height - b.width * b.height)[0];
    if (home && (r.width > home.width + 1 || r.left < home.left - 1 || r.right > home.right + 1) && r.height < home.height && ++spills <= 5) problems.push(`Text ${short(node.textContent!)} is wider than its box (text ${place(r)}; box ${place(home)}).`);
  }

  const smallest = Math.max(9, Math.min(width, height) * 0.014);
  const tiny = texts.filter(node => parseFloat(getComputedStyle(node).fontSize) * (node.getScreenCTM()?.a ?? 1) < smallest);
  if (tiny.length) problems.push(`${tiny.length} text(s) too small to read, for example ${short(tiny[0]!.textContent!)}. Use at least ${Math.ceil(smallest)} px on this canvas.`);

  // Contrast against what is really behind the letters.
  const quick = Math.min(1, 1000 / Math.max(width, height));
  if (texts.length) {
    for (const node of texts) node.style.visibility = "hidden";
    const behind = await paint(quick);
    for (const node of texts) node.style.visibility = "";
    const light = (r: number, g: number, b: number) => [r, g, b].map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
    let faint = 0;
    for (const node of texts) {
      const fill = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(getComputedStyle(node.querySelector("tspan") ?? node).fill);
      const r = box(node);
      const [x, y, w, h] = [r.left - base.left, r.top - base.top, r.width, r.height].map(v => Math.round(v * quick)) as [number, number, number, number];
      if (!fill || w < 1 || h < 1 || node.hasAttribute("stroke")) continue;
      const { data } = behind.context.getImageData(Math.max(0, x), Math.max(0, y), w, h);
      const sum = [0, 0, 0];
      for (let i = 0; i < data.length; i += 4) for (const c of [0, 1, 2]) sum[c]! += (data[i + c]! * data[i + 3]! + 255 * (255 - data[i + 3]!)) / 255;
      const [a, b] = [light(+fill[1]!, +fill[2]!, +fill[3]!), light(...sum.map(v => v / (data.length / 4)) as [number, number, number])];
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < 2.6 && ++faint <= 5) problems.push(`Text ${short(node.textContent!)} is hard to read on what is behind it (contrast ${ratio.toFixed(1)}, needs 3 or more).`);
    }
  }

  const broken = [...root.querySelectorAll("*")].filter(node => [...node.attributes].some(({ value }) => /\b(NaN|undefined|Infinity)\b|\[object /.test(value)));
  if (broken.length) problems.push(`${broken.length} element(s) have NaN or undefined in an attribute, for example <${broken[0]!.localName} ${[...broken[0]!.attributes].find(({ value }) => /NaN|undefined|Infinity|object /.test(value))!.name}>. Check the variables used there.`);
  const lost = shapes.filter(node => { const r = box(node); return r.right < base.left || r.bottom < base.top || r.left > base.right || r.top > base.bottom; });
  if (lost.length > 3 && lost.length > shapes.length * 0.15) problems.push(`${lost.length} of ${shapes.length} shapes lie completely outside the canvas. Check the coordinates.`);

  // A rough look at the pixels: how many colors, and how much of the canvas is one flat color.
  const small = document.createElement("canvas");
  small.width = small.height = 96;
  const look = small.getContext("2d", { willReadFrequently: true })!;
  look.drawImage(final.canvas, 0, 0, 96, 96);
  const { data } = look.getImageData(0, 0, 96, 96);
  const tally = new Map<string, number>();
  for (let i = 0; i < data.length; i += 4) {
    const key = data[i + 3]! < 16 ? "transparent" : "#" + [0, 1, 2].map(c => (data[i + c]! >> 4).toString(16)).join("");
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  const colors = [...tally].sort((a, b) => b[1] - a[1]);
  const share = (count: number) => Math.round(count / (96 * 96) * 100);
  const flat = share(colors[0]![1]);
  if (colors.length < 2) problems.push("The canvas is empty: every pixel has the same color.");
  else if (kind === "illustration" || kind === "poster") {
    const styled = root.querySelectorAll("linearGradient, radialGradient, filter").length;
    if (shapes.length < 25) problems.push(`Only ${shapes.length} shapes. That looks like a sketch. Build the scene in layers (background, middle, subject, foreground) with details, shadows and highlights on each.`);
    if (flat > 62) problems.push(`${flat}% of the canvas is one flat color (${colors[0]![0]}). Make the subject larger or give the background depth.`);
    if (!styled) problems.push("Nothing has a gradient, shadow or glow, so everything looks flat. Decide where the light comes from and shade the main shapes.");
  }
  const facts = `${shapes.length} shapes, ${texts.length} texts. Main colors: ${colors.slice(0, 6).map(([color, count]) => `${color} ${share(count)}%`).join(", ")}.`;
  return { svg: markup(), png: final.canvas.toDataURL("image/png").slice("data:image/png;base64,".length), problems, facts };
}
