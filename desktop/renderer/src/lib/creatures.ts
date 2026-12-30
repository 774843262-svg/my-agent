/** 用代码捏出来的 3D 模型。x 朝头，y 朝上，z 朝右侧身体；鲨鱼从鼻尖到尾尖大约 2.3 个单位。 */
export type Vec = readonly [number, number, number];
export interface Mesh { vertices: Float32Array; indices: Uint16Array }
/** 每个顶点：位置 3、法线 3、材质、下巴、嘴缝。 */
export const STRIDE = 9;
const SKIN = 0, EYE = 1, WHITE = 2, MOUTH = 3, FIN = 4;

const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const times = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec): Vec => times(a, 1 / (Math.hypot(...a) || 1));
const mix = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (from: number, to: number, x: number) => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t); };
const bezier = (a: Vec, b: Vec, c: Vec, t: number) => mix(mix(a, b, t), mix(b, c, t), t);

class Builder {
  private points: Vec[] = [];
  private extra: [number, number, number][] = [];
  private faces: number[] = [];

  point(at: Vec, material: number, jaw = 0, seam = 0) {
    this.extra.push([material, jaw, seam]);
    return this.points.push(at) - 1;
  }
  /** 一圈一圈的点连成面。 */
  loft(rows: number[][], closed: boolean) {
    for (let r = 0; r + 1 < rows.length; r++) {
      const a = rows[r]!, b = rows[r + 1]!;
      for (let i = 0; i < a.length - (closed ? 0 : 1); i++) {
        const j = (i + 1) % a.length;
        this.faces.push(a[i]!, b[i]!, a[j]!, a[j]!, b[i]!, b[j]!);
      }
    }
  }
  ellipsoid(center: Vec, radius: Vec, material: number, tilt = 0, detail = 14) {
    const [c, s] = [Math.cos(tilt), Math.sin(tilt)];
    this.loft(Array.from({ length: detail + 1 }, (_, r) => {
      const a = (r / detail) * Math.PI;
      return Array.from({ length: detail * 2 }, (_, i) => {
        const b = (i / (detail * 2)) * Math.PI * 2;
        const [x, y, z] = [Math.cos(a) * radius[0], Math.sin(a) * Math.cos(b) * radius[1], Math.sin(a) * Math.sin(b) * radius[2]];
        return this.point(add(center, [x * c - y * s, x * s + y * c, z]), material);
      });
    }), true);
  }
  /** 有厚度的鳍：前缘和后缘两条曲线收到同一个尖，截面像水滴。 */
  fin(front: readonly [Vec, Vec], back: readonly [Vec, Vec], tip: Vec, thickness: number, material = FIN, swing = 0) {
    const face = unit(cross(sub(back[0], front[0]), sub(tip, front[0])));
    const rows = Array.from({ length: 19 }, (_, r) => {
      // 靠近尖端时取样更密，尖才圆润。
      const s = 1 - (1 - r / 18) ** 1.7;
      const a = bezier(front[0], front[1], tip, s);
      const b = bezier(back[0], back[1], tip, s);
      return Array.from({ length: 24 }, (_, i) => {
        const turn = (i / 24) * Math.PI * 2;
        const u = (1 - Math.cos(turn)) / 2;
        const bulge = Math.sin(turn) * (1 - u * 0.55) * thickness * Math.sqrt(1 - s * 0.96);
        return this.point(add(mix(a, b, u), times(face, bulge)), material, swing * s);
      });
    });
    this.loft(rows, true);
  }
  tube(a: Vec, b: Vec, c: Vec, radius: number, material = FIN, swing = 0, sway = 0) {
    this.loft(Array.from({ length: 13 }, (_, r) => {
      const at = bezier(a, b, c, r / 12);
      const width = radius * (1 - (r / 12) * 0.6);
      return Array.from({ length: 6 }, (_, i) => this.point(add(at, [0, Math.cos(i * 1.047) * width, Math.sin(i * 1.047) * width]), material, swing * (r / 12), sway * (r / 12) ** 1.5));
    }), true);
  }
  build(): Mesh {
    // 同一位置、同一材质的点共用法线，接缝处才光滑。
    const normals = new Map<string, Vec>();
    const keys = this.points.map((p, i) => p.map((v) => Math.round(v * 5000)).join() + "/" + this.extra[i]![0]);
    for (let i = 0; i < this.faces.length; i += 3) {
      const [a, b, c] = this.faces.slice(i, i + 3).map((n) => this.points[n]!) as [Vec, Vec, Vec];
      const normal = cross(sub(b, a), sub(c, a));
      for (let k = 0; k < 3; k++) {
        const key = keys[this.faces[i + k]!]!;
        normals.set(key, add(normals.get(key) ?? [0, 0, 0], normal));
      }
    }
    const vertices = new Float32Array(this.points.length * STRIDE);
    this.points.forEach((p, i) => vertices.set([...p, ...unit(normals.get(keys[i]!) ?? [0, 1, 0]), ...this.extra[i]!], i * STRIDE));
    return { vertices, indices: new Uint16Array(this.faces) };
  }
}

/** 身体各处的 [x, 上沿, 下沿, 半宽]，中间用平滑曲线补上。 */
type Station = readonly [number, number, number, number];
function outline(stations: readonly Station[], t: number): Station {
  const at = t * (stations.length - 1);
  const i = Math.min(stations.length - 2, Math.floor(at));
  const f = at - i;
  const get = (n: number) => stations[Math.min(stations.length - 1, Math.max(0, n))]!;
  return [0, 1, 2, 3].map((k) => {
    const [a, b, c, d] = [get(i - 1)[k]!, get(i)[k]!, get(i + 1)[k]!, get(i + 2)[k]!];
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  }) as unknown as Station;
}

const HINGE = 0.5;
export function shark(): Mesh {
  const m = new Builder();
  const stations: Station[] = [
    [1.02, 0.075, 0.035, 0.012], [0.985, 0.135, -0.015, 0.085], [0.9, 0.195, -0.085, 0.165], [0.76, 0.262, -0.175, 0.243], [0.56, 0.33, -0.268, 0.312],
    [0.32, 0.385, -0.335, 0.352], [0.05, 0.4, -0.345, 0.345], [-0.22, 0.345, -0.285, 0.282], [-0.48, 0.245, -0.185, 0.188], [-0.72, 0.15, -0.085, 0.1], [-0.92, 0.105, -0.035, 0.045],
  ];
  const rings = 70;
  const half = 22;
  const rows: number[][] = [];
  for (let r = 0; r <= rings; r++) {
    // 鼻子一头取样更密。
    const [x, top, bottom, wide] = outline(stations, (r / rings) ** 1.25);
    const middle = (top + bottom) / 2;
    const tall = (top - bottom) / 2;
    const jaw = smooth(HINGE - 0.06, HINGE + 0.16, x);
    const lip = Math.PI * (0.52 + 0.12 * smooth(HINGE, 0.95, x));
    const surface = (angle: number, side: number): Vec => {
      const s = Math.sin(angle);
      // 截面略方，背宽肚圆。
      return [x, middle + Math.cos(angle) * tall, side * Math.abs(s) ** 0.9 * wide];
    };
    // 下巴比鼻子短一截，这才是鲨鱼的嘴。
    const under = (p: Vec): Vec => [p[0] - 0.1 * smooth(0.6, 1, x), p[1] + 0.01 * jaw, p[2]];
    const right: ((side: number) => number)[] = [];
    for (let i = 0; i <= half; i++) right.push((side) => m.point(surface((i / half) * (lip - 0.05), side), SKIN));
    right.push((side) => m.point(surface(lip, side), SKIN, 0, jaw));
    right.push((side) => m.point(surface(lip, side), MOUTH));
    const inner = (side: number, drop: number): Vec => [x - 0.05 * jaw, surface(lip, side)[1] + drop * jaw, side * wide * (1 - jaw)];
    right.push((side) => m.point(jaw ? inner(side, 0.05) : surface(lip, side), MOUTH));
    right.push((side) => m.point(jaw ? under(inner(side, 0.015)) : surface(lip, side), MOUTH, jaw * 0.85));
    right.push((side) => m.point(under(surface(lip, side)), MOUTH, jaw));
    right.push((side) => m.point(under(surface(lip, side)), SKIN, jaw, jaw));
    for (let i = 0; i <= half; i++) right.push((side) => m.point(under(surface(lip + 0.05 + (i / half) * (Math.PI - lip - 0.05), side)), SKIN, jaw));
    // 上排牙，合嘴时缩回去。
    if (r % 5 === 2 && x > HINGE + 0.12 && x < 0.97) for (const side of [1, -1]) {
      const root = mix(surface(lip, side), [x, middle, 0], 0.07);
      const ring = Array.from({ length: 6 }, (_, i) => m.point(add(root, [Math.cos(i * 1.047) * 0.019, 0.012, Math.sin(i * 1.047) * 0.014]), WHITE));
      m.loft([ring, ring.map(() => m.point(add(root, [0, -0.062, 0]), WHITE, 0, 1))], true);
    }
    rows.push([...right.map((make) => make(1)), ...right.map((make) => make(-1)).reverse()]);
  }
  m.loft(rows, true);
  // 背鳍、小背鳍、胸鳍、腹鳍、尾巴。
  m.fin([[0.32, 0.34, 0], [0.12, 0.7, 0]], [[-0.24, 0.29, 0], [-0.2, 0.5, 0]], [-0.22, 0.78, 0], 0.055);
  m.fin([[-0.52, 0.2, 0], [-0.6, 0.29, 0]], [[-0.68, 0.14, 0], [-0.68, 0.2, 0]], [-0.75, 0.3, 0], 0.022);
  for (const side of [1, -1]) {
    m.fin([[0.38, -0.16, 0.26 * side], [0.3, -0.28, 0.66 * side]], [[-0.04, -0.19, 0.26 * side], [-0.12, -0.3, 0.52 * side]], [-0.12, -0.4, 0.78 * side], 0.045);
    m.fin([[-0.4, -0.16, 0.1 * side], [-0.48, -0.24, 0.2 * side]], [[-0.58, -0.1, 0.08 * side], [-0.58, -0.17, 0.14 * side]], [-0.64, -0.27, 0.24 * side], 0.02);
    m.ellipsoid([0.655, 0.085, 0.262 * side], [0.074, 0.08, 0.042], EYE);
    m.ellipsoid([0.683, 0.118, 0.292 * side], [0.024, 0.026, 0.014], WHITE, 0, 8);
  }
  m.fin([[-0.74, 0.12, 0], [-1, 0.24, 0]], [[-0.98, -0.04, 0], [-1.2, 0.2, 0]], [-1.34, 0.58, 0], 0.045);
  m.fin([[-0.74, -0.05, 0], [-0.98, -0.16, 0]], [[-0.98, 0.1, 0], [-1.16, -0.08, 0]], [-1.22, -0.4, 0], 0.042);
  return m.build();
}

export function fish(): Mesh {
  const m = new Builder();
  const stations: Station[] = [[0.62, 0.03, -0.03, 0.01], [0.56, 0.13, -0.12, 0.09], [0.38, 0.27, -0.26, 0.17], [0.08, 0.34, -0.34, 0.2], [-0.24, 0.24, -0.24, 0.14], [-0.46, 0.11, -0.11, 0.06], [-0.58, 0.08, -0.08, 0.03]];
  m.loft(Array.from({ length: 33 }, (_, r) => {
    const [x, top, bottom, wide] = outline(stations, r / 32);
    return Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * Math.PI * 2; return m.point([x, (top + bottom) / 2 + Math.cos(a) * (top - bottom) / 2, Math.sin(a) * wide], SKIN); });
  }), true);
  m.fin([[0.26, 0.26, 0], [0.12, 0.52, 0]], [[-0.3, 0.18, 0], [-0.26, 0.36, 0]], [-0.24, 0.5, 0], 0.03);
  m.fin([[-0.5, 0.05, 0], [-0.66, 0.2, 0]], [[-0.56, -0.05, 0], [-0.68, 0.06, 0]], [-0.96, 0.34, 0], 0.03);
  m.fin([[-0.5, -0.05, 0], [-0.66, -0.2, 0]], [[-0.56, 0.05, 0], [-0.68, -0.06, 0]], [-0.96, -0.34, 0], 0.03);
  for (const side of [1, -1]) {
    m.fin([[0.16, -0.04, 0.17 * side], [0.08, -0.06, 0.34 * side]], [[0.04, -0.12, 0.17 * side], [-0.02, -0.14, 0.26 * side]], [-0.14, -0.14, 0.36 * side], 0.02);
    m.ellipsoid([0.385, 0.07, 0.15 * side], [0.078, 0.082, 0.045], WHITE, 0, 10);
    m.ellipsoid([0.4, 0.07, 0.178 * side], [0.048, 0.052, 0.03], EYE, 0, 10);
  }
  return m.build();
}

/** 腹部画成直的，弯多少由动画决定。下巴那一格存腿的摆动幅度，嘴缝那一格存触须的。 */
export function shrimp(): Mesh {
  const m = new Builder();
  m.ellipsoid([0.27, 0.05, 0], [0.25, 0.135, 0.12], SKIN, 0.06);
  // 额剑。
  m.fin([[0.36, 0.15, 0], [0.5, 0.2, 0]], [[0.36, 0.1, 0], [0.5, 0.13, 0]], [0.68, 0.17, 0], 0.018);
  for (let i = 0; i < 6; i++) m.ellipsoid([0.05 - i * 0.105, 0.04, 0], [0.095 - i * 0.004, 0.132 - i * 0.014, 0.118 - i * 0.013], i % 2 ? SKIN : FIN, 0, 12);
  // 尾扇张开像把小扇子。
  for (const side of [1, 0.5, 0, -0.5, -1]) m.ellipsoid([-0.66 + Math.abs(side) * 0.035, 0.035, 0.085 * side], [0.105, 0.018, 0.04], FIN, 0, 8);
  for (const side of [1, -1]) {
    m.tube([0.46, 0.09, 0.04 * side], [0.86, 0.36, 0.12 * side], [1.18, 0.08, 0.3 * side], 0.013, FIN, 0, 1);
    m.tube([0.47, 0.07, 0.05 * side], [0.7, 0.2, 0.16 * side], [0.86, 0.02, 0.26 * side], 0.011, FIN, 0, 0.7);
    // 前面细的是步足，后面成排的是划水的泳足。
    for (let i = 0; i < 4; i++) m.tube([0.38 - i * 0.07, -0.05, 0.06 * side], [0.42 - i * 0.07, -0.18, 0.12 * side], [0.33 - i * 0.08, -0.27, 0.1 * side], 0.012, FIN, 0.35);
    for (let i = 0; i < 5; i++) m.fin([[0.075 - i * 0.105, -0.05, 0.055 * side], [0.075 - i * 0.105, -0.13, 0.07 * side]], [[0.02 - i * 0.105, -0.05, 0.055 * side], [0.01 - i * 0.105, -0.13, 0.07 * side]], [0.02 - i * 0.105, -0.215 + i * 0.012, 0.075 * side], 0.014, FIN, 1);
    m.ellipsoid([0.46, 0.13, 0.095 * side], [0.036, 0.038, 0.032], EYE, 0, 8);
  }
  return m.build();
}

export function ball(): Mesh {
  const m = new Builder();
  m.ellipsoid([0, 0, 0], [1, 1, 1], SKIN, 0, 10);
  return m.build();
}
