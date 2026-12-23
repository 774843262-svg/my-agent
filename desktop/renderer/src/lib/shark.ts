/** 鲨鱼的侧面轮廓，画在 100×100 的格子里，头朝右。 */
export const SHARK = "M95 45C88 37 75 32 60 31.500C56 24.500 50 18 40 14.500C42 21.500 42 27.500 41 34.500C32 37 25 40.500 19.500 44.500C16 37.500 11 31 4 26C7 34.500 9 42 9.800 50C8.500 57 6.500 63 3 69C10 65.500 16.500 60.500 21.500 54.500C24 55.200 26.500 55.900 29 56.500C28.500 59 27 61.500 25 63.500C29 62.500 32.500 60.500 35 57.800C40 58.800 46 59.500 52 59.500C50.500 67.500 46.500 74.500 39 81C51 78.500 61 71 66.500 59C74 58 81 56 86.500 53C83 52.500 79.500 51.500 76.500 49.800C83 50.500 90 49 95 45Z";
const EYE = { x: 80, y: 41 };
const GILLS = [64, 67, 70] as const;

type Rgb = readonly [number, number, number];
/** 从尾到头的颜色。 */
const LIGHT: readonly Rgb[] = [[124, 77, 255], [37, 99, 255], [0, 170, 255]];
const DARK: readonly Rgb[] = [[150, 110, 255], [60, 140, 255], [90, 235, 255]];

interface Particle { x: number; y: number; speed: number; size: number; phase: number; life: number; out: boolean }

function mix(stops: readonly Rgb[], at: number, white: number): string {
  const place = Math.min(0.999, Math.max(0, at)) * (stops.length - 1);
  const from = stops[Math.floor(place)]!;
  const to = stops[Math.floor(place) + 1]!;
  const [r, g, b] = from.map((value, i) => {
    const base = value + (to[i]! - value) * (place % 1);
    return Math.round(base + (255 - base) * white);
  });
  return `rgb(${r} ${g} ${b})`;
}

/**
 * 一条由粒子组成的鲨鱼。粒子从头流向尾，出了轮廓就拖成一道光再消失；一条亮带沿身体扫过。
 * 坐标都在 100×100 里，调用方先设好缩放。
 */
export function createShark(count = 1100, random = Math.random) {
  const path = new Path2D(SHARK);
  const probe = document.createElement("canvas").getContext("2d")!;
  const inside = (x: number, y: number) => probe.isPointInPath(path, x, y);

  const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
  line.setAttribute("d", SHARK);
  const length = line.getTotalLength();
  const outline = Array.from({ length: 300 }, (_, i) => line.getPointAtLength((i / 300) * length));

  const spawn = (p: Particle) => {
    do {
      // 粒子一直往尾部流，所以多从前半身补充，头部才不会空。
      p.x = 100 * Math.max(random(), random() * 0.96);
      p.y = 8 + random() * 80;
    } while (!inside(p.x, p.y));
    p.life = 0;
    p.out = false;
    return p;
  };
  const particles = Array.from({ length: count }, () => {
    const p = spawn({ x: 0, y: 0, speed: 5 + random() * 13, size: 0.18 + random() ** 2 * 0.62, phase: random() * 7, life: 0, out: false });
    p.life = random();
    return p;
  });
  // 越靠近尾巴摆动越大。
  const sway = (x: number, time: number) => 3.4 * ((95 - x) / 95) ** 2 * Math.sin(time * 2.6 + x * 0.055);

  return function draw(ctx: CanvasRenderingContext2D, time: number, dt: number, { dark = false, pointer }: { dark?: boolean; pointer?: { x: number; y: number } | undefined } = {}) {
    const stops = dark ? DARK : LIGHT;
    const band = 120 - ((time * 42) % 175);
    const glow = (x: number) => Math.exp(-(((x - band) / 11) ** 2));
    ctx.lineCap = "round";
    ctx.globalCompositeOperation = dark ? "lighter" : "source-over";

    const body = ctx.createLinearGradient(0, 0, 100, 0);
    stops.forEach((_, i) => body.addColorStop(i / (stops.length - 1), mix(stops, i / (stops.length - 1), 0)));
    ctx.beginPath();
    outline.forEach(({ x, y }, i) => ctx[i ? "lineTo" : "moveTo"](x, y + sway(x, time)));
    ctx.closePath();
    ctx.fillStyle = body;
    ctx.globalAlpha = dark ? 0.22 : 0.2;
    ctx.fill();
    ctx.strokeStyle = body;
    ctx.lineWidth = 0.45;
    ctx.globalAlpha = 0.55;
    ctx.stroke();

    for (const p of particles) {
      p.x -= p.speed * dt * (p.out ? 1.5 : 1);
      p.y += Math.sin(time * 1.3 + p.phase) * dt * 1.2;
      if (!p.out && !inside(p.x, p.y)) p.out = true;
      p.life = p.out ? p.life - dt * 1.9 : Math.min(1, p.life + dt * 2.2);
      if (p.life <= 0 && p.out) spawn(p);
      let x = p.x;
      let y = p.y + sway(p.x, time);
      if (pointer) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        const push = 9 * Math.exp(-(dx * dx + dy * dy) / 130);
        const far = Math.hypot(dx, dy) || 1;
        x += (dx / far) * push;
        y += (dy / far) * push;
      }
      const light = glow(p.x);
      ctx.strokeStyle = mix(stops, p.x / 95, light * (dark ? 0.75 : 0.35));
      ctx.lineWidth = p.size * (1 + light * 0.7);
      ctx.globalAlpha = Math.max(0, p.life) * (0.55 + light * 0.45);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + p.speed * (p.out ? 0.42 : 0.2), y);
      ctx.stroke();
    }

    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = dark ? 0.75 : 0.6;
    ctx.strokeStyle = dark ? "#D9F7FF" : "#FFFFFF";
    ctx.lineWidth = 0.8;
    for (const x of GILLS) {
      ctx.beginPath();
      ctx.moveTo(x, 42 + sway(x, time));
      ctx.quadraticCurveTo(x - 1.6, 46, x, 50 + sway(x, time));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = dark ? "#FFFFFF" : "#0A1E4A";
    ctx.beginPath();
    ctx.ellipse(EYE.x, EYE.y + sway(EYE.x, time), 1.7, 1.05, 0.25, 0, 7);
    ctx.fill();
  };
}
