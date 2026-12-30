import type { Thing } from "./ocean";

/** 首页的小海：鲨鱼到处游，小鱼小虾随机游进来，鲨鱼追上去吃掉。坐标都是页面像素，y 向下。 */
interface Swimmer { x: number; y: number; vy: number; pace: number; yaw: number; spin: number; pitch: number; phase: number; face: 1 | -1 }
interface Prey extends Swimmer { kind: "fish" | "shrimp"; size: number; colors: readonly [string, string]; age: number; depth: number; /** 虾：离上次弹开多久，和尾巴卷起的程度。 */ flick: number; curl: number }
interface Bit { kind: "bubble" | "spark"; x: number; y: number; vx: number; vy: number; size: number; life: number; color: string }

/** 模型一个单位对应的像素，鲨鱼全长约 2.3 个单位。 */
export const SHARK = 98;
const MAX_PREY = 5;
const FISH = [["#FF9A3D", "#FFE1A8"], ["#FFC21F", "#FFF1B8"], ["#FF6F91", "#FFD3DE"], ["#2FCBA0", "#C9FFE9"], ["#9B7BFF", "#E4DBFF"]] as const;
const SHRIMP = ["#FF9A7E", "#FF6F52"] as const;
/** 侧身时朝看的人偏一点，看得出立体。 */
const LEAN = 0.32;
const heading = (face: 1 | -1, lean = LEAN) => face > 0 ? -lean : lean - Math.PI;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** 每秒靠近目标的比例，和帧率无关。 */
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** 转身像弹簧一样加速再收住，始终从正脸这边转过去。身体真的转向后才往那边游，所以走的是弧线。 */
function steer(one: Swimmer, stiffness: number, dt: number, lean = LEAN) {
  one.spin += ((heading(one.face, lean) - one.yaw) * stiffness - one.spin * 2 * Math.sqrt(stiffness)) * dt;
  one.yaw += one.spin * dt;
  one.x += one.pace * Math.cos(one.yaw) * dt;
  one.y += one.vy * dt;
  one.pitch += (clamp(Math.atan2(-one.vy, Math.abs(one.pace) + 60), -0.42, 0.42) - one.pitch) * ease(4.5, dt);
}

export function createSea(random = Math.random) {
  const shark: Swimmer = { x: NaN, y: NaN, vy: 0, pace: 60, yaw: -LEAN, spin: 0, pitch: 0, phase: 0, face: 1 };
  let goal: { x: number; y: number } | undefined;
  let open = 0;
  let gulp = 0;
  let rest = 1.2;
  let prey: Prey[] = [];
  let bits: Bit[] = [];
  let next = 1.5;
  let eaten = 0;

  /** 上面或下面的空处，避开中间的标题和输入框。 */
  const band = (above = random() < 0.6) => above ? 0.14 + random() * 0.18 : 0.78 + random() * 0.12;

  function spawn(width: number, height: number) {
    const face = random() < 0.5 ? 1 : -1;
    const kind = random() < 0.62 ? "fish" : "shrimp";
    const one: Prey = {
      kind, face, x: face > 0 ? -40 : width + 40, y: height * band(), vy: 0, pace: kind === "fish" ? 45 : 24, yaw: heading(face, 0.45), spin: 0, pitch: 0,
      phase: random() * 7, size: kind === "fish" ? 27 + random() * 12 : 36 + random() * 10, colors: kind === "fish" ? FISH[Math.floor(random() * FISH.length)]! : SHRIMP, age: 0, depth: random() * 80 - 40, flick: 9, curl: 2,
    };
    prey.push(one);
    // 小鱼有时成群。
    if (kind === "fish" && random() < 0.35) for (let i = 0; i < 2 && prey.length < MAX_PREY; i++) {
      prey.push({ ...one, x: one.x - face * (30 + i * 26), y: one.y + (i ? 24 : -20), size: one.size * 0.82, phase: random() * 7, depth: one.depth + 30 });
    }
  }
  function burst(x: number, y: number, color: string) {
    for (let i = 0; i < 12; i++) {
      const angle = random() * 7;
      const speed = 25 + random() * 80;
      bits.push({ kind: "spark", x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, size: 1.2 + random() * 1.8, life: 0.4 + random() * 0.5, color });
    }
    for (let i = 0; i < 7; i++) bubble(x + (random() - 0.5) * 26, y, 3 + random() * 5.5);
  }
  function bubble(x: number, y: number, size: number) {
    bits.push({ kind: "bubble", x, y, vx: (random() - 0.5) * 14, vy: -26 - random() * 32, size, life: 1.4 + random() * 1.1, color: "#5DB4FF" });
  }

  function hunt(width: number, height: number, time: number, dt: number) {
    const reach = SHARK * 0.86;
    const mouth = { x: shark.x + Math.cos(shark.yaw) * reach, y: shark.y - Math.sin(shark.pitch) * reach + 6 };
    let target: Prey | undefined;
    let best = Infinity;
    rest -= dt;
    if (rest <= 0) for (const one of prey) {
      // 刚进来的先放过，让它游一会儿；回头要多花力气。
      const cost = Math.hypot(one.x - shark.x, one.y - shark.y) + ((one.x - shark.x) * shark.face > 0 ? 0 : 220);
      if (one.age > 1.4 && one.x > 30 && one.x < width - 30 && cost < best) { best = cost; target = one; }
    }
    let speed = 62;
    let gap = Infinity;
    if (target) {
      goal = { x: target.x, y: target.y - 6 };
      gap = Math.hypot(target.x - mouth.x, target.y - mouth.y);
      speed = gap < 190 ? 235 : 150;
    } else if (!goal || Math.abs(goal.x - shark.x) < 90 || rest > 0.05 && gulp > 0.9) {
      goal = { x: width * (0.12 + random() * 0.76), y: height * band(shark.y < height * 0.52) };
    }
    const settled = Math.abs(heading(shark.face) - shark.yaw) < 0.5;
    const behind = (goal.x - shark.x) * shark.face;
    // 转稳了才决定要不要再回头，免得来回晃。
    if (settled && (behind < -40 || shark.x < SHARK * 1.1 && shark.face < 0 || shark.x > width - SHARK * 1.1 && shark.face > 0)) shark.face = shark.face > 0 ? -1 : 1;
    const wanted = settled ? speed : Math.min(speed, 120);
    shark.pace += (wanted - shark.pace) * ease(settled ? 2.2 : 3.5, dt);
    const drop = clamp((goal.y - (target ? mouth.y : shark.y)) * 1.6, -150, 150);
    shark.vy += (drop + Math.sin(time * 1.3) * 7 - shark.vy) * ease(3, dt);
    steer(shark, 15, dt);
    shark.x = clamp(shark.x, SHARK * 0.7, width - SHARK * 0.7);
    shark.y = clamp(shark.y, SHARK * 0.75, height - SHARK * 0.6);
    // 游得快，尾巴摆得也快。
    shark.phase += dt * (3.2 + shark.pace * 0.045 + Math.abs(shark.spin) * 2);
    open += ((gap < 125 ? 1 : 0) - open) * ease(gap < 125 ? 9 : 13, dt);
    gulp = Math.max(0, gulp - dt * 2.4);
    if (random() < dt * 0.35) bubble(mouth.x, mouth.y, 2.5 + random() * 3);
    return mouth;
  }

  /** 虾平时慢慢漂，划几下歇一歇。鲨鱼靠近就猛卷尾巴，头朝着危险往后弹。 */
  function drift(one: Prey, awayX: number, awayY: number, gap: number, time: number, dt: number, height: number) {
    one.flick += dt;
    if (gap < 135 && one.flick > 0.75) {
      one.flick = 0;
      if (awayX * one.face > 0.25) one.face = one.face > 0 ? -1 : 1;
      one.vy = clamp(awayY * 150 - 40, -170, 120);
    }
    const kick = Math.exp(-one.flick * 5.5);
    const stroke = 0.5 + 0.5 * Math.sin(time * 1.1 + one.phase * 0.02);
    // 弹开时整只往后退，之后被水慢慢拖住。
    const speed = one.flick < 0.7 ? -330 * kick : 12 + stroke * 26;
    one.pace += (speed - one.pace) * ease(one.flick < 0.7 ? 26 : 1.8, dt);
    one.vy += (Math.sin(time * 0.9 + one.y * 0.004) * 9 - one.vy) * ease(one.flick < 0.7 ? 2.4 : 1.4, dt);
    steer(one, 16, dt, 0.5);
    one.pitch += (0.16 + 0.07 * Math.sin(time * 0.8 + one.x * 0.01) - one.pitch) * ease(5, dt);
    one.y = clamp(one.y, 30, height - 30);
    const tail = one.flick < 0.16 ? 5.2 : 1.75 + 0.35 * Math.sin(time * 1.5 + one.depth);
    one.curl += (tail - one.curl) * ease(one.flick < 0.16 ? 34 : 5, dt);
    one.phase += dt * (5.5 + stroke * 6 + kick * 10);
  }

  function move(width: number, height: number, time: number, dt: number) {
    if (Number.isNaN(shark.x)) {
      Object.assign(shark, { x: width * 0.46, y: height * 0.25 });
      goal = { x: width * 0.82, y: shark.y };
    }
    next -= dt;
    if (next <= 0 && prey.length < MAX_PREY) { spawn(width, height); next = 1.6 + random() * 3.2; }
    const mouth = hunt(width, height, time, dt);
    prey = prey.filter((one) => {
      one.age += dt;
      const gapX = one.x - mouth.x;
      const gapY = one.y - mouth.y;
      const gap = Math.hypot(gapX, gapY) || 1;
      if (gap < 32 && one.age > 1.4 && rest <= 0) {
        burst(one.x, one.y, one.colors[0]);
        gulp = 1;
        rest = 0.7 + random() * 1.6;
        eaten++;
        return false;
      }
      if (one.kind === "shrimp") {
        drift(one, gapX / gap, gapY / gap, gap, time, dt, height);
        return one.x > -130 && one.x < width + 130;
      }
      const scare = clamp(1 - gap / 160, 0, 1);
      // 鲨鱼从正面来，小鱼会掉头逃，只是逃不快。
      if (scare > 0.15 && gapX * one.face < 0 && Math.abs(heading(one.face, 0.45) - one.yaw) < 0.4) one.face = one.face > 0 ? -1 : 1;
      one.pace += (45 + scare * 135 - one.pace) * ease(3, dt);
      one.vy += (Math.sin(time * 1.4 + one.phase) * 13 + (gapY / gap) * scare * 110 - one.vy) * ease(2.5, dt);
      steer(one, 34, dt, 0.45);
      one.y = clamp(one.y, 30, height - 30);
      one.phase += dt * (6 + one.pace * 0.09);
      return one.x > -130 && one.x < width + 130;
    });
    bits = bits.filter((bit) => {
      bit.life -= dt;
      bit.x += bit.vx * dt + (bit.kind === "bubble" ? Math.sin(time * 4 + bit.size * 9) * 12 * dt : 0);
      bit.y += bit.vy * dt;
      if (bit.kind === "spark") { bit.vx *= 1 - 2.4 * dt; bit.vy *= 1 - 2.4 * dt; }
      return bit.life > 0;
    });
  }

  return {
    eaten: () => eaten,
    shark: () => shark,
    /** 往前走 dt 秒，返回要画的东西。半透明的泡泡在最后。 */
    step(width: number, height: number, time: number, dt: number): Thing[] {
      move(width, height, time, dt);
      const swell = 1 + Math.sin(gulp * Math.PI) * 0.07;
      return [
        { kind: "shark", x: shark.x, y: shark.y, size: SHARK * swell, yaw: shark.yaw, pitch: shark.pitch, roll: clamp(shark.spin * 0.07, -0.25, 0.25), phase: shark.phase, swim: 0.75 + shark.pace / 320, bend: clamp(shark.spin * 0.2, -0.6, 0.6), open },
        ...prey.map(({ kind, x, y, size, yaw, pitch, phase, spin, colors, depth, age, curl }): Thing => ({ kind, x, y, size, yaw, pitch, phase, colors, depth, swim: 1.1, bend: kind === "shrimp" ? curl : clamp(spin * 0.12, -0.5, 0.5), alpha: Math.min(1, age * 2) })),
        ...bits.map(({ kind, x, y, size, life, color }): Thing => ({ kind, x, y, size, yaw: 0, depth: -400, alpha: Math.min(1, life * 1.8), colors: [color, "#FFFFFF"] })),
      ];
    },
  };
}
