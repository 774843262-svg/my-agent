/** 鲨鱼的四个部分，画在 512×512 的格子里，头朝右。圆角和接缝由 merge 像水滴一样融在一起。 */
const PARTS = [
  "M152 242C128 192 88 140 36 116C84 198 102 292 68 370C106 350 132 316 152 286Z",
  "M372 226C348 160 304 104 226 78C254 126 264 176 254 232Z",
  "M380 290C370 352 330 402 258 432C292 384 300 342 292 290Z",
  "M478 244C436 220 380 194 314 194C238 194 174 222 114 248L114 282C174 294 248 330 326 330C394 330 446 288 478 244Z",
];
const TILT = -0.19;
const CENTER = { x: 257, y: 255 };

type Ctx = CanvasRenderingContext2D;
const layer = (size: number, options?: CanvasRenderingContext2DSettings) => Object.assign(document.createElement("canvas"), { width: size, height: size }).getContext("2d", options)!;

/** 鲨鱼的剪影：先糊开再收紧边缘，尖角变圆，接缝变成平滑的弧。 */
export function silhouette(size: number): HTMLCanvasElement {
  const sharp = layer(size);
  sharp.scale(size / 512, size / 512);
  sharp.translate(CENTER.x, CENTER.y);
  sharp.rotate(TILT);
  sharp.translate(-CENTER.x, -CENTER.y);
  for (const part of PARTS) sharp.fill(new Path2D(part));
  const soft = layer(size, { willReadFrequently: true });
  soft.filter = `blur(${(9 * size) / 512}px)`;
  soft.drawImage(sharp.canvas, 0, 0);
  const pixels = soft.getImageData(0, 0, size, size);
  const edge = Math.max(4, size / 24);
  for (let i = 3; i < pixels.data.length; i += 4) {
    pixels.data[i] = 255 * Math.min(1, Math.max(0, (pixels.data[i]! / 255 - 0.4) * edge + 0.5));
  }
  soft.putImageData(pixels, 0, 0);
  return soft.canvas;
}

/** 流动的色团：位置、半径、颜色，和各自绕圈的快慢。 */
const BLOBS = [
  { x: 0.62, y: 0.3, r: 0.5, color: "0 98 255", wx: 0.16, wy: 0.1, pace: 0.7, phase: 0 },
  { x: 0.2, y: 0.35, r: 0.42, color: "104 92 255", wx: 0.1, wy: 0.14, pace: 0.55, phase: 2 },
  { x: 0.42, y: 0.72, r: 0.4, color: "0 226 255", wx: 0.2, wy: 0.09, pace: 0.8, phase: 4 },
  { x: 0.8, y: 0.62, r: 0.32, color: "150 250 255", wx: 0.14, wy: 0.1, pace: 0.62, phase: 1 },
  { x: 0.5, y: 0.5, r: 0.2, color: "214 255 255", wx: 0.34, wy: 0.16, pace: 0.9, phase: 5 },
] as const;

/** 画一帧流光渐变，铺满 size×size。 */
export function flow(ctx: Ctx, size: number, time: number): void {
  ctx.fillStyle = "#0A9BFF";
  ctx.fillRect(0, 0, size, size);
  for (const { x, y, r, color, wx, wy, pace, phase } of BLOBS) {
    const cx = (x + wx * Math.sin(time * pace + phase)) * size;
    const cy = (y + wy * Math.cos(time * pace * 1.3 + phase)) * size;
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * size);
    glow.addColorStop(0, `rgb(${color} / 0.95)`);
    glow.addColorStop(0.45, `rgb(${color} / 0.5)`);
    glow.addColorStop(1, `rgb(${color} / 0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
  }
}

interface Mote { x: number; y: number; pace: number; size: number; phase: number; life: number; free: boolean }

/** 会游的流光鲨鱼。身体里有细小的光点往尾部流，出了身体就散开变淡。 */
export function createShark(size: number, count = 170, random = Math.random) {
  const read = silhouette(size);
  // 每帧都要用，另存一份在显卡上。
  const mask = layer(size);
  mask.drawImage(read, 0, 0);
  const alpha = read.getContext("2d")!.getImageData(0, 0, size, size).data;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && alpha[(Math.floor(y) * size + Math.floor(x)) * 4 + 3]! > 128;
  const body = layer(size);
  // 渐变没有细节，画小了再放大，看不出区别。
  const small = layer(64);
  const spawn = (mote: Mote) => {
    do {
      mote.x = random() * size;
      mote.y = random() * size;
    } while (!inside(mote.x, mote.y));
    return Object.assign(mote, { life: 0, free: false });
  };
  const motes = Array.from({ length: count }, () => {
    const mote = spawn({ x: 0, y: 0, pace: 0.03 + random() * 0.07, size: 0.0016 + random() ** 3 * 0.005, phase: random() * 7, life: 0, free: false });
    mote.life = random();
    return mote;
  });
  // 越靠近尾巴摆动越大。
  const sway = (x: number, time: number) => 0.034 * size * Math.max(0, 0.86 - x / size) ** 1.6 * Math.sin(time * 2.3 + (x / size) * 3.4);

  /** 画在 ctx 的 (0, 0) 到 (size, size)。pointer 是鼠标位置，光点会让开。 */
  return function draw(ctx: Ctx, time: number, dt: number, pointer?: { x: number; y: number }): void {
    body.globalCompositeOperation = "source-over";
    flow(small, 64, time);
    body.drawImage(small.canvas, 0, 0, size, size);
    body.globalCompositeOperation = "destination-in";
    body.drawImage(mask.canvas, 0, 0);

    const step = Math.max(1, Math.round(size / 92));
    for (let x = 0; x < size; x += step) ctx.drawImage(body.canvas, x, 0, step, size, x, sway(x, time), step, size);

    for (const mote of motes) {
      mote.x -= mote.pace * size * dt * (mote.free ? 1.3 : 1);
      mote.y += (0.012 + (mote.free ? 0.02 : 0)) * size * dt * (1 + Math.sin(time + mote.phase) * 1.6);
      mote.free ||= !inside(mote.x, mote.y);
      mote.life = mote.free ? mote.life - dt * 0.8 : Math.min(1, mote.life + dt);
      if (mote.life <= 0 && mote.free) spawn(mote);
      let { x } = mote;
      let y = mote.y + sway(x, time);
      if (pointer) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        const far = Math.hypot(dx, dy) || 1;
        const push = 0.09 * size * Math.exp(-((far / size) ** 2) / 0.016);
        x += (dx / far) * push;
        y += (dy / far) * push;
      }
      const twinkle = 0.55 + 0.45 * Math.sin(time * 2.4 + mote.phase * 3);
      ctx.globalAlpha = Math.max(0, mote.life) * (mote.free ? 0.8 : twinkle * 0.85);
      ctx.fillStyle = mote.free ? (mote.phase > 3.5 ? "#4FA8FF" : "#38D9F5") : "#FFFFFF";
      ctx.beginPath();
      ctx.arc(x, y, mote.size * size, 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };
}
