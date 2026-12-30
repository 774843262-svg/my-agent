import { ball, fish, shark, shrimp, STRIDE, type Mesh } from "./creatures";

/** 画 3D 模型的小引擎。只认识这几种东西，不依赖任何库。 */
export type Kind = "shark" | "fish" | "shrimp" | "bubble" | "spark";
export interface Thing {
  kind: Kind;
  /** 页面像素，y 向下。size 是模型一个单位对应多少像素。 */
  x: number; y: number; size: number;
  /** 0 朝右，-π/2 正对着看的人，-π 朝左。 */
  yaw: number; pitch?: number; roll?: number;
  /** 摆尾的相位和幅度，身体往一侧弯的程度（虾是尾巴往下卷的程度），嘴张开的程度。 */
  phase?: number; swim?: number; bend?: number; open?: number;
  alpha?: number; depth?: number; colors?: readonly [string, string];
}

const VERTEX = `#version 300 es
in vec3 aPos; in vec3 aNormal; in vec3 aExtra;
uniform vec4 uPlace; uniform vec2 uView; uniform vec3 uTurn; uniform vec4 uPose; uniform int uKind;
out vec3 vRest; out vec3 vNormal; out vec3 vWorld; out vec2 vSeam; flat out int vMaterial;
mat2 spin(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float side(float x) {
  float back = clamp((0.75 - x) / 2.0, 0.0, 1.0);
  return uPose.y * (0.025 + 0.24 * pow(back, 1.7)) * sin(uPose.x + x * 2.4) + uPose.z * x * x * 0.42;
}
void main() {
  vec3 p = aPos, n = aNormal;
  vRest = p; vMaterial = int(aExtra.x + 0.5); vSeam = vec2(aExtra.z, uPose.w);
  if (uKind == 0 && aExtra.y > 0.0) {
    mat2 jaw = spin(-0.62 * uPose.w * aExtra.y);
    vec2 hinge = vec2(0.5, 0.0);
    p.xy = jaw * (p.xy - hinge) + hinge; n.xy = jaw * n.xy;
  }
  if (uKind == 0 && vMaterial == 2) p.y += aExtra.z * 0.075 * (1.0 - uPose.w);
  if (uKind == 2) {
    // 泳足从后往前依次划水，去得快回得慢；触须慢慢飘。
    float beat = uPose.x + p.x * 11.0;
    p.x += aExtra.y * (0.075 * sin(beat) + 0.03 * sin(2.0 * beat)) * uPose.y;
    p.y += aExtra.y * 0.03 * max(cos(beat), 0.0) * uPose.y;
    p.y += aExtra.z * 0.13 * sin(uPose.x * 0.23 + p.x * 2.6 + sign(p.z));
    p.z += aExtra.z * 0.09 * sin(uPose.x * 0.17 + p.x * 2.0) * sign(p.z);
    // 腹部一节一节往下卷，卷多少看 uPose.z。
    float back = 0.1 - p.x;
    if (back > 0.0) {
      float k = max(uPose.z, 0.01), a = k * back, up = p.y - 0.04;
      p.xy = vec2(0.1 - sin(a) / k - up * sin(a), 0.04 - (1.0 - cos(a)) / k + up * cos(a));
      n.xy = vec2(n.x * cos(a) - n.y * sin(a), n.x * sin(a) + n.y * cos(a));
    }
  }
  else if (uKind < 2) {
    float slope = (side(p.x + 0.01) - side(p.x - 0.01)) / 0.02;
    p.z += side(p.x); n.x -= slope * n.z;
  }
  mat2 roll = spin(uTurn.z), pitch = spin(uTurn.y), yaw = spin(-uTurn.x);
  p.yz = roll * p.yz; n.yz = roll * n.yz;
  p.xy = pitch * p.xy; n.xy = pitch * n.xy;
  p.xz = yaw * p.xz; n.xz = yaw * n.xz;
  vNormal = n; vWorld = p;
  // 近大远小，正脸时才有纵深。
  vec2 at = uPlace.xy + vec2(p.x, -p.y) * uPlace.z / (1.0 - p.z * 0.16);
  gl_Position = vec4(at.x / uView.x * 2.0 - 1.0, 1.0 - at.y / uView.y * 2.0, clamp((uPlace.w - p.z * uPlace.z) / 1200.0, -1.0, 1.0), 1.0);
}`;
const FRAGMENT = `#version 300 es
precision highp float; precision highp int;
in vec3 vRest; in vec3 vNormal; in vec3 vWorld; in vec2 vSeam; flat in int vMaterial;
uniform int uKind; uniform float uTime; uniform float uAlpha; uniform vec3 uMain; uniform vec3 uSecond;
out vec4 color;
vec3 flow(vec3 p) {
  float t = uTime;
  vec3 c = mix(vec3(0.09, 0.45, 1.0), vec3(0.42, 0.34, 1.0), smoothstep(0.05, -1.25, p.x + 0.22 * sin(t * 0.5 + p.y * 2.0)));
  c = mix(c, vec3(0.02, 0.70, 1.0), 0.75 * smoothstep(0.25, 1.05, p.x + 0.16 * sin(t * 0.7 + p.y * 3.0)));
  float glow = sin(p.x * 3.1 - t * 0.9 + p.y * 1.7) * sin(p.y * 3.7 + t * 0.6 + p.x);
  return mix(c, vec3(0.20, 0.84, 1.0), 0.42 * smoothstep(0.25, 1.0, glow));
}
void main() {
  vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal);
  vec3 key = normalize(vec3(-0.35, 0.85, 0.62));
  float facing = max(n.z, 0.0);
  if (uKind == 3) {
    if (vNormal.z < 0.0) discard;
    float rim = pow(1.0 - facing, 2.2);
    float shine = pow(max(dot(n, normalize(vec3(-0.5, 0.6, 0.62))), 0.0), 40.0);
    float a = (0.10 + 0.62 * rim + shine) * uAlpha;
    color = vec4(mix(uMain, vec3(1.0), shine) * a, a);
    return;
  }
  if (uKind == 4) { color = vec4(uMain, 1.0) * uAlpha; return; }
  vec3 base; float gloss = 0.35;
  if (vMaterial == 1) { base = vec3(0.03, 0.07, 0.20); gloss = 1.0; }
  else if (vMaterial == 2) { base = vec3(1.0); gloss = 0.2; }
  else if (vMaterial == 3) { base = mix(vec3(0.42, 0.06, 0.20), vec3(0.95, 0.36, 0.46), smoothstep(0.62, 0.95, vRest.x)); base = mix(vec3(0.42, 0.62, 0.98), base, smoothstep(0.02, 0.22, vSeam.y)); gloss = 0.4; }
  else if (uKind == 0) {
    base = flow(vRest);
    if (vMaterial == 4) base = mix(base, vec3(0.10, 0.22, 0.86), 0.34);
    else {
      // 肚皮：从嘴角沿身体往后收。
      float line = -0.06 - 0.05 * smoothstep(0.3, -0.7, vRest.x) + 0.05 * smoothstep(0.55, 1.0, vRest.x);
      float belly = smoothstep(line + 0.035, line - 0.05, vRest.y);
      base = mix(base, vec3(0.90, 0.96, 1.0), belly * 0.94);
      // 三道鳃。
      for (int i = 0; i < 3; i++) {
        float at = 0.36 - float(i) * 0.075;
        float y = vRest.y - 0.05;
        float d = abs(vRest.x - at + 2.4 * y * y);
        float w = fwidth(vRest.x) + 0.0001;
        base = mix(base, vec3(0.04, 0.16, 0.62), 0.62 * smoothstep(0.013 + w, 0.013 - w, d) * smoothstep(0.125 - float(i) * 0.012, 0.09 - float(i) * 0.012, abs(y)) * step(0.05, abs(vRest.z)));
      }
      base = mix(base, vec3(0.05, 0.15, 0.46), 0.8 * smoothstep(0.25, 0.8, vSeam.x));
    }
  } else if (uKind == 1) {
    base = mix(uMain, uSecond, vMaterial == 4 ? 0.55 : smoothstep(0.02, -0.30, vRest.y));
    if (vMaterial == 0) base = mix(base, vec3(1.0), 0.85 * (smoothstep(0.05, 0.035, abs(vRest.x - 0.16)) + smoothstep(0.045, 0.03, abs(vRest.x + 0.2))));
  } else base = vMaterial == 4 ? uSecond : uMain;

  float light = dot(n, key);
  float wrap = smoothstep(-0.75, 1.0, light);
  vec3 lit = base * mix(vec3(0.50, 0.56, 0.80), vec3(1.10, 1.09, 1.05), wrap);
  // 水面透下来的光纹，只落在背上。
  float ripple = sin(vWorld.x * 7.0 + uTime * 1.3 + sin(vWorld.z * 6.0 + uTime)) * sin(vWorld.z * 8.0 - uTime * 1.1 + vWorld.x * 3.0);
  lit += base * 0.22 * smoothstep(0.45, 1.0, ripple) * smoothstep(0.35, 0.95, n.y);
  lit += vec3(0.55, 0.86, 1.0) * pow(1.0 - facing, 3.0) * 0.42;
  vec3 halfway = normalize(key + vec3(0.0, 0.0, 1.0));
  lit += vec3(1.0) * gloss * pow(max(dot(n, halfway), 0.0), vMaterial == 1 ? 90.0 : 34.0) * 0.8;
  color = vec4(clamp(lit, 0.0, 1.0), 1.0) * uAlpha;
}`;

const KINDS: Record<Kind, number> = { shark: 0, fish: 1, shrimp: 2, bubble: 3, spark: 4 };
const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

/** 没有 WebGL 时返回 undefined，首页就不显示动画。 */
export function createOcean(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "low-power" });
  if (!gl) return undefined;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const part = gl.createShader(type)!;
    gl.shaderSource(part, source);
    gl.compileShader(part);
    if (!gl.getShaderParameter(part, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(part) ?? "shader");
    gl.attachShader(program, part);
  }
  ["aPos", "aNormal", "aExtra"].forEach((name, i) => gl.bindAttribLocation(program, i, name));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program) ?? "program");
  gl.useProgram(program);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const uniforms = { place: at("uPlace"), view: at("uView"), turn: at("uTurn"), pose: at("uPose"), kind: at("uKind"), time: at("uTime"), alpha: at("uAlpha"), main: at("uMain"), second: at("uSecond") };
  const upload = ({ vertices, indices }: Mesh) => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, STRIDE * 4, i * 12);
    }
    return { array, count: indices.length };
  };
  const round = upload(ball());
  const meshes = { shark: upload(shark()), fish: upload(fish()), shrimp: upload(shrimp()), bubble: round, spark: round };
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  return {
    /** 尺寸是页面像素，scale 是屏幕的像素密度。透明的东西要排在最后。 */
    draw(things: readonly Thing[], width: number, height: number, scale: number, time: number) {
      const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
      if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform2f(uniforms.view, width, height);
      gl.uniform1f(uniforms.time, time);
      for (const { kind, x, y, size, yaw, pitch = 0, roll = 0, phase = 0, swim = 1, bend = 0, open = 0, alpha = 1, depth = 0, colors = ["#7CC4FF", "#FFFFFF"] } of things) {
        const { array, count } = meshes[kind];
        gl.uniform4f(uniforms.place, x, y, size, depth);
        gl.uniform3f(uniforms.turn, yaw, pitch, roll);
        gl.uniform4f(uniforms.pose, phase, swim, bend, open);
        gl.uniform1i(uniforms.kind, KINDS[kind]);
        gl.uniform1f(uniforms.alpha, alpha);
        gl.uniform3fv(uniforms.main, rgb(colors[0]));
        gl.uniform3fv(uniforms.second, rgb(colors[1]));
        gl.bindVertexArray(array);
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
      }
    },
    /** 浏览器同时只允许十几个 WebGL 画面，用完要还。 */
    dispose() { gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}
export type Ocean = NonNullable<ReturnType<typeof createOcean>>;
