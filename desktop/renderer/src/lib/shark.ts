/** 小鲨鱼，画在 512×512 的格子里，头朝右。身体、尾巴和背鳍融成一整块，胸鳍单独盖在上面。 */
const BODY = [
  "M494 250C462 184 388 132 300 130C214 130 154 176 104 238C154 320 222 380 312 380C392 380 452 334 494 250Z",
  "M140 214C112 190 92 152 50 118C36 107 20 116 25 134C36 172 50 206 48 240C46 276 30 306 18 344C13 361 28 372 43 361C86 330 112 298 144 270Z",
  "M352 146C314 122 280 84 232 52C218 43 203 52 207 69C216 108 216 140 200 176Z",
];
const FIN = "M322 304C306 350 270 396 220 424C206 432 193 421 199 406C214 370 222 338 224 300C254 282 300 284 322 304Z";
const BELLY = "M500 262C444 292 396 302 340 300C262 298 190 284 118 252C160 330 222 392 312 392C404 392 480 340 500 262Z";
const GILLS = ["M306 214C296 234 296 256 306 276", "M284 220C275 237 275 254 284 271", "M263 226C256 239 256 252 263 265"];
const SMILE = "M450 296C434 314 412 322 390 318";
const EYE = { x: 390, y: 220, r: 18 };
const TILT = -0.1;
const CENTER = { x: 256, y: 242 };

type Ctx = CanvasRenderingContext2D;
const layer = (size: number, options?: CanvasRenderingContext2DSettings) => Object.assign(document.createElement("canvas"), { width: size, height: size }).getContext("2d", options)!;

/** 在 512 的格子里画，整条鱼微微抬头。 */
function posed(ctx: Ctx, size: number, draw: () => void) {
  ctx.save();
  ctx.scale(size / 512, size / 512);
  ctx.translate(256, 256);
  ctx.rotate(TILT);
  ctx.translate(-CENTER.x, -CENTER.y);
  draw();
  ctx.restore();
}

/** 糊开再收紧边缘：尖角变圆，接缝变成平滑的弧。 */
function melt(size: number, shapes: readonly string[], soften: number): Ctx {
  const sharp = layer(size);
  posed(sharp, size, () => { for (const shape of shapes) sharp.fill(new Path2D(shape)); });
  const soft = layer(size, { willReadFrequently: true });
  soft.filter = `blur(${(soften * size) / 512}px)`;
  soft.drawImage(sharp.canvas, 0, 0);
  const pixels = soft.getImageData(0, 0, size, size);
  const edge = Math.max(4, size / 24);
  for (let i = 3; i < pixels.data.length; i += 4) {
    pixels.data[i] = 255 * Math.min(1, Math.max(0, (pixels.data[i]! / 255 - 0.46) * edge + 0.5));
  }
  soft.putImageData(pixels, 0, 0);
  return soft;
}

/** 单色剪影，眼睛镂空。菜单栏图标用。 */
export function silhouette(size: number): HTMLCanvasElement {
  const shape = melt(size, [...BODY, FIN], 8);
  shape.filter = "none";
  shape.globalCompositeOperation = "destination-out";
  posed(shape, size, () => { shape.beginPath(); shape.arc(EYE.x, EYE.y, EYE.r * 1.35, 0, 7); shape.fill(); });
  return shape.canvas;
}

/** 流动的色团：位置、半径、颜色，和各自绕圈的快慢。 */
const BLOBS = [
  { x: 0.66, y: 0.26, r: 0.5, color: "0 112 255", wx: 0.12, wy: 0.08, pace: 0.7, phase: 0 },
  { x: 0.16, y: 0.36, r: 0.4, color: "116 84 255", wx: 0.08, wy: 0.14, pace: 0.55, phase: 2 },
  { x: 0.4, y: 0.7, r: 0.38, color: "0 214 255", wx: 0.18, wy: 0.08, pace: 0.8, phase: 4 },
  { x: 0.86, y: 0.56, r: 0.3, color: "60 214 255", wx: 0.1, wy: 0.1, pace: 0.62, phase: 1 },
  { x: 0.46, y: 0.34, r: 0.2, color: "120 226 255", wx: 0.26, wy: 0.1, pace: 0.9, phase: 5 },
] as const;

/** 铺满画布的流光渐变。 */
export function flow(ctx: Ctx, size: number, time: number): void {
  ctx.fillStyle = "#2A6CFF";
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

/** 准备好各层，返回上色函数：渐变、肚皮、受光、胸鳍、五官。detail 关掉时不画细线，给很小的图标用。 */
export function painter(size: number, detail = true) {
  const body = melt(size, BODY, 8).canvas;
  const fin = melt(size, [FIN], 6).canvas;
  const belly = layer(size);
  belly.filter = `blur(${(5 * size) / 512}px)`;
  posed(belly, size, () => { belly.fillStyle = "#FFFFFF"; belly.fill(new Path2D(BELLY)); });
  // 背上的一道柔光，让身体有体积。
  const light = layer(size);
  light.filter = `blur(${(13 * size) / 512}px)`;
  posed(light, size, () => {
    light.lineCap = "round"; light.lineWidth = 24; light.strokeStyle = "#FFFFFF";
    light.stroke(new Path2D("M226 176C286 148 366 152 416 190"));
  });
  const small = layer(64);
  const coat = layer(size);
  const limb = layer(size);
  const face = layer(size);
  posed(face, size, () => {
    face.lineCap = "round";
    if (detail) {
      face.strokeStyle = "rgb(255 255 255 / 0.72)"; face.lineWidth = 7;
      for (const gill of GILLS) face.stroke(new Path2D(gill));
      face.strokeStyle = "rgb(8 40 120 / 0.62)"; face.lineWidth = 7;
      face.stroke(new Path2D(SMILE));
    }
    const r = detail ? EYE.r : EYE.r * 1.5;
    face.fillStyle = "#0A1F55"; face.beginPath(); face.arc(EYE.x, EYE.y, r, 0, 7); face.fill();
    face.fillStyle = "#FFFFFF"; face.beginPath(); face.arc(EYE.x + r * 0.34, EYE.y - r * 0.36, r * 0.36, 0, 7); face.fill();
  });

  const features = (ctx: Ctx, shut: boolean, open: number) => posed(ctx, size, () => {
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    if (shut) {
      ctx.lineWidth = 8; ctx.strokeStyle = "#0A1F55";
      ctx.stroke(new Path2D("M372 222C382 232 398 232 408 222"));
    } else {
      ctx.fillStyle = "#0A1F55"; ctx.beginPath(); ctx.arc(EYE.x, EYE.y, EYE.r, 0, 7); ctx.fill();
      ctx.fillStyle = "#FFFFFF"; ctx.beginPath(); ctx.arc(EYE.x + EYE.r * 0.34, EYE.y - EYE.r * 0.36, EYE.r * 0.36, 0, 7); ctx.fill();
    }
    ctx.lineWidth = 7; ctx.strokeStyle = "rgb(255 255 255 / 0.72)";
    for (const gill of GILLS) ctx.stroke(new Path2D(gill));
    // 张嘴：从嘴角往鼻尖掰开，上下各一排小牙。
    const drop = 52 * open;
    ctx.fillStyle = "#8E1F45";
    ctx.beginPath(); ctx.moveTo(372, 300); ctx.quadraticCurveTo(430, 296, 482, 268); ctx.quadraticCurveTo(476, 290 + drop, 432, 306 + drop); ctx.quadraticCurveTo(388, 312 + drop * 0.7, 372, 300); ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    for (let i = 0; i < 4; i++) {
      const x = 398 + i * 20;
      const y = 299 - i * 5.5;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 17, y - 5); ctx.lineTo(x + 9, y + 17 * open); ctx.fill();
    }
  });

  /** blink 是眼睛闭上的程度，open 是嘴张开的程度，都是 0 到 1。 */
  return function paint(time: number, blink = 0, open = 0): HTMLCanvasElement {
    flow(small, 64, time);
    coat.globalCompositeOperation = "source-over";
    coat.globalAlpha = 1;
    coat.imageSmoothingQuality = "high";
    coat.drawImage(small.canvas, 0, 0, size, size);
    coat.globalAlpha = 0.6;
    coat.drawImage(belly.canvas, 0, 0);
    coat.globalAlpha = 0.34;
    coat.drawImage(light.canvas, 0, 0);
    coat.globalAlpha = 1;
    coat.globalCompositeOperation = "destination-in";
    coat.drawImage(body, 0, 0);

    limb.globalCompositeOperation = "source-over";
    limb.drawImage(small.canvas, 0, 0, size, size);
    limb.fillStyle = "rgb(20 60 235 / 0.42)";
    limb.fillRect(0, 0, size, size);
    limb.globalCompositeOperation = "destination-in";
    limb.drawImage(fin, 0, 0);

    coat.globalCompositeOperation = "source-over";
    coat.drawImage(limb.canvas, 0, 0);
    if (open > 0.06) features(coat, blink >= 0.5, open);
    else if (blink < 0.5) coat.drawImage(face.canvas, 0, 0);
    else posed(coat, size, () => {
      coat.lineCap = "round"; coat.lineWidth = 8; coat.strokeStyle = "#0A1F55";
      coat.stroke(new Path2D("M372 222C382 232 398 232 408 222"));
      coat.lineWidth = 7; coat.strokeStyle = "rgb(8 40 120 / 0.62)"; coat.stroke(new Path2D(SMILE));
      coat.strokeStyle = "rgb(255 255 255 / 0.72)";
      for (const gill of GILLS) coat.stroke(new Path2D(gill));
    });
    return coat.canvas;
  };
}

interface Mote { x: number; y: number; pace: number; size: number; phase: number; life: number; free: boolean }

/** 会游的流光鲨鱼。会眨眼，细小的光点往尾部流，出了身体就散开变淡。 */
export function createShark(size: number, count = 90, random = Math.random) {
  const paint = painter(size);
  const alpha = melt(size, [...BODY, FIN], 8).getImageData(0, 0, size, size).data;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && alpha[(Math.floor(y) * size + Math.floor(x)) * 4 + 3]! > 128;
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

  /** 画在 ctx 的 (0, 0) 到 (size, size)。pointer 是鼠标位置，光点会让开；open 是嘴张开的程度。 */
  return function draw(ctx: Ctx, time: number, dt: number, pointer?: { x: number; y: number }, open = 0): void {
    // 每隔几秒眨一下眼。
    const body = paint(time, time % 4.6 > 4.45 ? 1 : 0, open);
    const step = Math.max(1, Math.round(size / 92));
    for (let x = 0; x < size; x += step) ctx.drawImage(body, x, 0, step, size, x, sway(x, time), step, size);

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
