import { createShark } from "./shark";

/** 首页的小海：鲨鱼到处游，小鱼小虾随机游进来，鲨鱼追上去吃掉。坐标都是页面像素。 */
type Ctx = CanvasRenderingContext2D;
interface Prey { kind: "fish" | "shrimp"; x: number; y: number; vx: number; vy: number; size: number; hue: number; phase: number; age: number }
interface Bit { x: number; y: number; vx: number; vy: number; size: number; life: number; color: string; ring: boolean }

export const SHARK = 200;
const MAX_PREY = 5;
const FISH = ["#FF9A3D", "#FFC93D", "#FF6F91", "#35D0A5", "#9B7BFF"] as const;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** 每秒靠近目标的比例，和帧率无关。 */
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

function drawFish(ctx: Ctx, { size, hue, phase }: Prey, time: number) {
  const wag = Math.sin(time * 11 + phase) * 0.32;
  const color = FISH[hue % FISH.length]!;
  ctx.fillStyle = color;
  ctx.save();
  ctx.translate(-size * 0.42, 0);
  ctx.rotate(wag);
  ctx.beginPath();
  ctx.moveTo(size * 0.1, 0);
  ctx.quadraticCurveTo(-size * 0.2, -size * 0.36, -size * 0.42, -size * 0.32);
  ctx.quadraticCurveTo(-size * 0.28, 0, -size * 0.42, size * 0.32);
  ctx.quadraticCurveTo(-size * 0.2, size * 0.36, size * 0.1, 0);
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(-size * 0.1, -size * 0.24);
  ctx.quadraticCurveTo(size * 0.02, -size * 0.5, size * 0.2, -size * 0.2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.5, size * 0.29, 0, 0, 7);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = "rgb(255 255 255 / 0.38)";
  ctx.beginPath();
  ctx.ellipse(size * 0.05, size * 0.24, size * 0.46, size * 0.18, 0, 0, 7);
  ctx.fill();
  ctx.fillStyle = "rgb(255 255 255 / 0.5)";
  ctx.fillRect(-size * 0.02, -size, size * 0.07, size * 2);
  ctx.restore();
  eye(ctx, size * 0.28, -size * 0.05, size * 0.065);
}

function drawShrimp(ctx: Ctx, { size, phase }: Prey, time: number) {
  const kick = Math.sin(time * 7 + phase);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // 须和脚。
  ctx.strokeStyle = "#FF8E72";
  ctx.lineWidth = size * 0.035;
  ctx.beginPath();
  for (const lift of [-0.42, -0.24]) {
    ctx.moveTo(size * 0.36, -size * 0.12);
    ctx.quadraticCurveTo(size * 0.62, size * (lift - 0.08), size * 0.82, size * (lift + 0.12 + kick * 0.05));
  }
  for (let i = 0; i < 4; i++) {
    const x = size * (0.2 - i * 0.13);
    ctx.moveTo(x, size * 0.06);
    ctx.lineTo(x - size * (0.05 + kick * 0.05 * (i % 2 ? 1 : -1)), size * 0.24);
  }
  ctx.stroke();
  // 一节一节弓起来的身体，越往尾巴越细。
  const curl = 0.92 + kick * 0.1;
  for (let i = 6; i >= 0; i--) {
    const t = i / 6;
    const angle = -Math.PI * 0.32 - t * Math.PI * curl * 0.72;
    const x = Math.cos(angle) * size * 0.34 + size * 0.06;
    const y = Math.sin(angle) * size * 0.3 + size * 0.2;
    ctx.fillStyle = i % 2 ? "#FF7A5C" : "#FF9A7E";
    ctx.beginPath();
    ctx.ellipse(x, y, size * (0.17 - t * 0.075), size * (0.15 - t * 0.06), angle, 0, 7);
    ctx.fill();
    if (i === 6) {
      ctx.fillStyle = "#FF6A4D";
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - size * 0.2, y + size * 0.02);
      ctx.lineTo(x - size * 0.08, y + size * 0.18);
      ctx.fill();
    }
  }
  eye(ctx, size * 0.32, -size * 0.09, size * 0.045);
}

function eye(ctx: Ctx, x: number, y: number, r: number) {
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath(); ctx.arc(x, y, r * 1.45, 0, 7); ctx.fill();
  ctx.fillStyle = "#16233F";
  ctx.beginPath(); ctx.arc(x + r * 0.2, y, r, 0, 7); ctx.fill();
}

export function createSea(scale: number, random = Math.random) {
  const pixels = Math.round(SHARK * scale);
  const drawShark = createShark(pixels, 70, random);
  const sprite = Object.assign(document.createElement("canvas"), { width: pixels, height: pixels });
  const brush = sprite.getContext("2d")!;
  // turn 从 1 到 -1：身体横向压扁再展开，看起来像转身。
  const shark = { x: NaN, y: NaN, vx: 50, vy: 0, face: 1, turn: 1, tilt: 0, open: 0, gulp: 0, goal: { x: 0, y: 0 }, rest: 1.2 };
  let prey: Prey[] = [];
  let bits: Bit[] = [];
  let next = 1.5;
  let eaten = 0;

  /** 上面或下面的空处，避开中间的标题和输入框。 */
  const open = (above = random() < 0.6) => above ? 0.14 + random() * 0.18 : 0.78 + random() * 0.12;

  function spawn(width: number, height: number) {
    const left = random() < 0.5;
    const kind = random() < 0.62 ? "fish" : "shrimp";
    const speed = kind === "fish" ? 26 + random() * 30 : 14 + random() * 14;
    const one: Prey = { kind, x: left ? -30 : width + 30, y: height * open(), vx: left ? speed : -speed, vy: 0, size: kind === "fish" ? 24 + random() * 14 : 25 + random() * 9, hue: Math.floor(random() * 5), phase: random() * 7, age: 0 };
    prey.push(one);
    // 小鱼有时成群。
    if (kind === "fish" && random() < 0.3) for (let i = 0; i < 2 && prey.length < MAX_PREY; i++) prey.push({ ...one, x: one.x - Math.sign(one.vx) * (28 + i * 24), y: one.y + (i ? 20 : -18), size: one.size * 0.85, phase: random() * 7 });
  }
  function burst(x: number, y: number, color: string) {
    for (let i = 0; i < 12; i++) {
      const angle = random() * 7;
      const speed = 20 + random() * 70;
      bits.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, size: 1.2 + random() * 2.4, life: 0.5 + random() * 0.5, color, ring: false });
    }
    for (let i = 0; i < 5; i++) bits.push({ x: x + (random() - 0.5) * 20, y, vx: (random() - 0.5) * 12, vy: -26 - random() * 30, size: 2.5 + random() * 4, life: 1.2 + random() * 0.8, color: "#7CC4FF", ring: true });
  }

  function move(width: number, height: number, time: number, dt: number) {
    const reach = SHARK * 0.42;
    if (Number.isNaN(shark.x)) Object.assign(shark, { x: width / 2, y: height * 0.3 });
    next -= dt;
    if (next <= 0 && prey.length < MAX_PREY) { spawn(width, height); next = 1.6 + random() * 3.4; }

    const mouth = { x: shark.x + shark.face * reach * Math.cos(shark.tilt), y: shark.y + 14 + reach * Math.sin(shark.tilt) };
    let target: Prey | undefined;
    let best = Infinity;
    for (const one of prey) {
      const far = Math.hypot(one.x - shark.x, one.y - shark.y);
      // 刚进来的先放过，让它游一会儿；回头要多花力气。
      const cost = far + (Math.sign(one.x - shark.x) === shark.face ? 0 : 130);
      if (one.age > 1.4 && one.x > 20 && one.x < width - 20 && cost < best) { best = cost; target = one; }
    }
    shark.rest -= dt;
    if (shark.rest > 0) target = undefined;
    let speed = 58;
    if (target) {
      shark.goal = { x: target.x - shark.face * reach * 0.8, y: target.y - 12 };
      const near = Math.hypot(target.x - mouth.x, target.y - mouth.y);
      speed = near < 170 ? 215 : 135;
      shark.open += ((near < 120 ? 1 : 0) - shark.open) * ease(9, dt);
    } else {
      shark.open += -shark.open * ease(8, dt);
      if (Math.hypot(shark.goal.x - shark.x, shark.goal.y - shark.y) < 60 || !shark.goal.x) {
        shark.goal = { x: width * (0.14 + random() * 0.72), y: height * open(shark.y < height * 0.52) };
      }
    }
    const dx = shark.goal.x - shark.x;
    const dy = shark.goal.y - shark.y;
    const far = Math.hypot(dx, dy) || 1;
    const pace = speed * Math.min(1, far / 40);
    shark.vx += ((dx / far) * pace - shark.vx) * ease(2.6, dt);
    shark.vy += ((dy / far) * pace - shark.vy) * ease(2.6, dt);
    shark.x = clamp(shark.x + shark.vx * dt, SHARK * 0.3, width - SHARK * 0.3);
    shark.y = clamp(shark.y + shark.vy * dt + Math.sin(time * 1.5) * 5 * dt, SHARK * 0.28, height - SHARK * 0.28);
    if (target ? (target.x - shark.x) * shark.face < -30 : shark.vx * shark.face < -12) shark.face = -shark.face;
    shark.turn += (shark.face - shark.turn) * ease(7, dt);
    shark.tilt += (clamp(Math.atan2(shark.vy, Math.abs(shark.vx) + 60), -0.34, 0.34) - shark.tilt) * ease(5, dt);
    shark.gulp = Math.max(0, shark.gulp - dt * 2.6);

    prey = prey.filter((one) => {
      one.age += dt;
      const gapX = one.x - mouth.x;
      const gapY = one.y - mouth.y;
      const gap = Math.hypot(gapX, gapY) || 1;
      if (gap < 30 && one.age > 1.4 && shark.rest <= 0) {
        burst(one.x, one.y, one.kind === "fish" ? FISH[one.hue % FISH.length]! : "#FF8E72");
        Object.assign(shark, { gulp: 1, rest: 0.7 + random() * 1.6 });
        eaten++;
        return false;
      }
      // 鲨鱼靠近会逃，但逃不快。
      const scare = gap < 150 ? (1 - gap / 150) * (one.kind === "fish" ? 150 : 90) : 0;
      const cruise = Math.sign(one.vx || 1) * (one.kind === "fish" ? 42 : 20);
      one.vx += (cruise + (gapX / gap) * scare - one.vx) * ease(2.2, dt);
      one.vy += (Math.sin(time * 1.4 + one.phase) * 12 + (gapY / gap) * scare - one.vy) * ease(2.2, dt);
      one.x += one.vx * dt;
      one.y = clamp(one.y + one.vy * dt, 24, height - 24);
      return one.x > -110 && one.x < width + 110;
    });
    bits = bits.filter((bit) => {
      bit.life -= dt;
      bit.x += bit.vx * dt;
      bit.y += bit.vy * dt;
      if (!bit.ring) { bit.vx *= 1 - 2.4 * dt; bit.vy *= 1 - 2.4 * dt; }
      return bit.life > 0;
    });
  }

  return {
    eaten: () => eaten,
    draw(ctx: Ctx, width: number, height: number, time: number, dt: number) {
      move(width, height, time, dt);
      for (const one of prey) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, one.age * 2);
        ctx.translate(one.x, one.y);
        ctx.scale(one.vx < 0 ? -1 : 1, 1);
        ctx.rotate(clamp(one.vy / 160, -0.4, 0.4));
        (one.kind === "fish" ? drawFish : drawShrimp)(ctx, one, time);
        ctx.restore();
      }
      brush.setTransform(1, 0, 0, 1, 0, 0);
      brush.clearRect(0, 0, pixels, pixels);
      drawShark(brush, time * (1 + Math.min(1, Math.hypot(shark.vx, shark.vy) / 260)), dt, undefined, shark.open);
      ctx.save();
      ctx.translate(shark.x, shark.y);
      const squash = Math.abs(shark.turn) < 0.12 ? 0.12 * shark.face : shark.turn;
      const gulp = Math.sin(shark.gulp * Math.PI) * 0.06;
      ctx.scale(squash * (1 + gulp), 1 + gulp);
      ctx.rotate(shark.tilt);
      ctx.drawImage(sprite, -SHARK / 2, -SHARK / 2, SHARK, SHARK);
      ctx.restore();
      for (const bit of bits) {
        ctx.globalAlpha = Math.min(1, bit.life * 1.6) * (bit.ring ? 0.7 : 1);
        ctx.beginPath();
        ctx.arc(bit.x, bit.y, bit.size, 0, 7);
        if (bit.ring) { ctx.strokeStyle = bit.color; ctx.lineWidth = 1.2; ctx.stroke(); } else { ctx.fillStyle = bit.color; ctx.fill(); }
      }
      ctx.globalAlpha = 1;
    },
  };
}
