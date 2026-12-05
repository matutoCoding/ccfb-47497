/**
 * WebGL2 三维印面渲染器。
 * 高度场以 R32F 纹理传入，顶点着色器位移网格，片元按法线+石料基色着色，
 * 另带一圈石章侧壁。自己实现简易轨道控制（拖拽旋转、滚轮缩放）。
 */
import type { HeightField, Stone } from '../core/types';
import { KIND_INDEX } from '../core/types';

const VERT = `#version 300 es
precision highp float;
in vec2 aPos;          // 网格 xz 平面坐标 [0,1]
uniform sampler2D uHeight;
uniform float uSizeMM;
uniform float uHeightScale;
uniform mat4 uMVP;
out float vHeight;
out vec3 vNormal;
out vec2 vUv;

float hAt(vec2 uv) {
  return texture(uHeight, uv).r;
}

void main() {
  vUv = aPos;
  float h = hAt(aPos);
  vHeight = h;
  // 法线：高度场有限差分（物理单位）
  float px = 1.0 / float(textureSize(uHeight, 0).x);
  float hL = hAt(aPos - vec2(px, 0.0));
  float hR = hAt(aPos + vec2(px, 0.0));
  float hD = hAt(aPos - vec2(0.0, px));
  float hU = hAt(aPos + vec2(0.0, px));
  float stepMM = uSizeMM * px;
  vec3 n = normalize(vec3((hL - hR) / stepMM, 2.0, (hD - hU) / stepMM));
  vNormal = n;

  vec3 world = vec3((aPos.x - 0.5) * uSizeMM, h * uHeightScale, (aPos.y - 0.5) * uSizeMM);
  gl_Position = uMVP * vec4(world, 1.0);
}
`;

const FRAG = `#version 300 es
precision highp float;
in float vHeight;
in vec3 vNormal;
in vec2 vUv;
uniform vec3 uStoneColor;
uniform float uMaxDepth;
uniform int uShowKinds;
uniform highp usampler2D uKinds;
out vec4 outColor;

void main() {
  vec3 lightDir = normalize(vec3(0.35, 0.9, 0.55));
  float diff = max(dot(normalize(vNormal), lightDir), 0.0);
  vec3 base = uStoneColor;
  if (uShowKinds == 1) {
    float k = float(texture(uKinds, vUv).r);
    if (k > 2.5 && k < 3.5) base = vec3(0.72, 0.16, 0.14);       // 白文槽：朱砂提示
    else if (k > 0.5 && k < 1.5) base = vec3(0.78, 0.62, 0.45);  // 朱区脊面
    else if (k > 1.5 && k < 2.5) base = vec3(0.55, 0.5, 0.44);   // 白区
    else base = vec3(0.22, 0.2, 0.18);
  } else {
    // 深度直接压暗（独立于法线，保证正俯视也能读出刻槽深浅）
    float depthT = clamp(-vHeight / max(uMaxDepth, 0.001), 0.0, 1.0);
    base = mix(base, base * vec3(0.28, 0.24, 0.2), pow(depthT, 0.75));
    // 高度等值线：俯视时直接"读"出深浅层次
    float contour = abs(fract(depthT * 5.0) - 0.5);
    float line = smoothstep(0.44, 0.5, contour);
    base *= mix(0.8, 1.0, line);
    // 槽壁法线倾斜再压暗，斜视时强化 V 槽轮廓
    float wallT = 1.0 - clamp(vNormal.y, 0.0, 1.0);
    base *= 1.0 - wallT * 0.4;
  }
  vec3 col = base * (0.45 + diff * 0.75);
  // 高光
  vec3 viewDir = vec3(0.0, 1.0, 0.0);
  vec3 halfDir = normalize(lightDir + viewDir);
  float spec = pow(max(dot(normalize(vNormal), halfDir), 0.0), 24.0) * 0.18;
  col += spec;
  outColor = vec4(col, 1.0);
}
`;

const SIDE_VERT = `#version 300 es
precision highp float;
in vec3 aPos;
uniform mat4 uMVP;
void main() { gl_Position = uMVP * vec4(aPos, 1.0); }
`;
const SIDE_FRAG = `#version 300 es
precision highp float;
uniform vec3 uStoneColor;
out vec4 outColor;
void main() { outColor = vec4(uStoneColor * 0.6, 1.0); }
`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error('Shader 编译失败: ' + gl.getShaderInfoLog(sh));
  }
  return sh;
}

function program(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('Program 链接失败: ' + gl.getProgramInfoLog(p));
  }
  return p;
}

function mat4Perspective(fovy: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function mat4Mul(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function mat4Translate(x: number, y: number, z: number): Float32Array {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
}

function mat4RotX(a: number): Float32Array {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
}

function mat4RotY(a: number): Float32Array {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
}

export class SealGLRenderer {
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private sideProg: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private sideVao: WebGLVertexArrayObject;
  private heightTex: WebGLTexture | null = null;
  private kindsTex: WebGLTexture | null = null;
  private gridN = 0;
  private hf: HeightField | null = null;
  private stone: Stone | null = null;
  private raf = 0;
  private disposed = false;

  // 轨道控制（pitch 为仰角弧度：越大越接近正俯视）
  private yaw = 0.55;
  private pitch = 1.3;
  private dist = 0;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  showKinds = false;
  heightScale = 6; // 深度视觉放大倍数（只影响显示，不改几何数据）

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true });
    if (!gl) throw new Error('当前浏览器不支持 WebGL2');
    this.gl = gl;
    this.prog = program(gl, VERT, FRAG);
    this.sideProg = program(gl, SIDE_VERT, SIDE_FRAG);
    this.vao = gl.createVertexArray()!;
    this.sideVao = gl.createVertexArray()!;
    this.bindControls();
  }

  private bindControls(): void {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.yaw += dx * 0.01;
      this.pitch = Math.max(-0.3, Math.min(1.35, this.pitch - dy * 0.01));
    });
    c.addEventListener('pointerup', () => { this.dragging = false; });
    c.addEventListener('pointerleave', () => { this.dragging = false; });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.dist *= 1 + Math.sign(e.deltaY) * 0.08;
      this.dist = Math.max(20, Math.min(200, this.dist));
    }, { passive: false });
  }

  setHeightField(hf: HeightField, stone: Stone): void {
    this.hf = hf;
    this.stone = stone;
    const gl = this.gl;
    const N = hf.resolution;

    if (N !== this.gridN) {
      this.gridN = N;
      // 网格顶点（含三角形索引）
      const verts = new Float32Array(N * N * 2);
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          const i = y * N + x;
          verts[i * 2] = (x + 0.5) / N;
          verts[i * 2 + 1] = (y + 0.5) / N;
        }
      }
      const indices = new Uint32Array((N - 1) * (N - 1) * 6);
      let k = 0;
      for (let y = 0; y < N - 1; y++) {
        for (let x = 0; x < N - 1; x++) {
          const a = y * N + x;
          indices[k++] = a;
          indices[k++] = a + 1;
          indices[k++] = a + N;
          indices[k++] = a + 1;
          indices[k++] = a + N + 1;
          indices[k++] = a + N;
        }
      }
      gl.bindVertexArray(this.vao);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(this.prog, 'aPos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

      // 侧壁：环绕印面一周的三角带（顶部边 + 下沉底部边）
      const half = hf.sizeMM / 2;
      const depth = hf.sizeMM * 0.55;
      const ring: [number, number][] = [
        [-half, -half], [half, -half], [half, half], [-half, half], [-half, -half],
      ];
      const sideVerts: number[] = [];
      for (const [x, z] of ring) {
        sideVerts.push(x, 0, z);       // 顶边
        sideVerts.push(x, -depth, z);  // 底边
      }
      gl.bindVertexArray(this.sideVao);
      const svbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, svbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(sideVerts), gl.STATIC_DRAW);
      const sloc = gl.getAttribLocation(this.sideProg, 'aPos');
      gl.enableVertexAttribArray(sloc);
      gl.vertexAttribPointer(sloc, 3, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
    }

    // 高度纹理 R16F 半浮点（WebGL2 核心保证可滤波，兼容性优于 R32F）
    if (!this.heightTex) this.heightTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    const half = floatToHalfArray(hf.heights);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, N, N, 0, gl.RED, gl.HALF_FLOAT, half);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // kinds 纹理 R8UI
    if (!this.kindsTex) this.kindsTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.kindsTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8UI, N, N, 0, gl.RED_INTEGER, gl.UNSIGNED_BYTE, hf.kinds);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    if (this.dist === 0) this.dist = hf.sizeMM * 1.9;
    this.loop();
  }

  setView(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = pitch;
  }

  /** 预设视角：top 正俯视 / oblique 斜视 / side 侧视 */
  presetView(name: 'top' | 'oblique' | 'side'): void {
    if (name === 'top') { this.yaw = 0.4; this.pitch = 1.42; }
    if (name === 'oblique') { this.yaw = 0.6; this.pitch = 0.85; }
    if (name === 'side') { this.yaw = 0.6; this.pitch = 0.12; }
  }

  private loop = (): void => {
    if (this.disposed || !this.hf) return;
    this.render();
    this.raf = requestAnimationFrame(this.loop);
  };

  private render(): void {
    const gl = this.gl;
    const hf = this.hf!;
    const stone = this.stone!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.floor(this.canvas.clientWidth * dpr);
    const h = Math.floor(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0.13, 0.12, 0.11, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    const proj = mat4Perspective(Math.PI / 4, aspect, 0.1, 1000);
    // 目标点在印面（y=0），相机 y 为正 = 从斜上方俯视刻面
    const targetY = 0;
    const horiz = Math.cos(this.pitch) * this.dist;
    const eyeY = Math.sin(this.pitch) * this.dist;
    const eyeX = Math.sin(this.yaw) * horiz;
    const eyeZ = Math.cos(this.yaw) * horiz;
    const view = lookAt(eyeX, eyeY, eyeZ, 0, targetY, 0);
    const mvp = mat4Mul(proj, view);

    // 顶面
    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.prog, 'uMVP'), false, mvp);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'uSizeMM'), hf.sizeMM);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'uHeightScale'), this.heightScale);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'uMaxDepth'), Math.max(0.5, -Math.min(...hf.heights)));
    gl.uniform3fv(gl.getUniformLocation(this.prog, 'uStoneColor'), stone.baseColor);
    gl.uniform1i(gl.getUniformLocation(this.prog, 'uShowKinds'), this.showKinds ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.uniform1i(gl.getUniformLocation(this.prog, 'uHeight'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.kindsTex);
    gl.uniform1i(gl.getUniformLocation(this.prog, 'uKinds'), 1);
    gl.bindVertexArray(this.vao);
    gl.drawElements(gl.TRIANGLES, (this.gridN - 1) * (this.gridN - 1) * 6, gl.UNSIGNED_INT, 0);

    // 侧壁
    gl.useProgram(this.sideProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.sideProg, 'uMVP'), false, mvp);
    gl.uniform3fv(gl.getUniformLocation(this.sideProg, 'uStoneColor'), stone.baseColor);
    gl.bindVertexArray(this.sideVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 10);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    const ext = this.gl.getExtension('WEBGL_lose_context');
    ext?.loseContext();
  }
}

function lookAt(eyeX: number, eyeY: number, eyeZ: number, cx: number, cy: number, cz: number): Float32Array {
  let zx = eyeX - cx;
  let zy = eyeY - cy;
  let zz = eyeZ - cz;
  const len = Math.hypot(zx, zy, zz);
  zx /= len; zy /= len; zz /= len;
  let xx = zy * 0 - zz * 1; // up=(0,1,0) cross z
  let xy = zz * 0 - zx * 0;
  let xz = zx * 1 - zy * 0;
  // x = normalize(cross(up, z))
  xx = 0 * zz - 1 * zy;
  xy = 1 * zx - 0 * zz;
  xz = 0 * zy - 0 * zx;
  const xl = Math.hypot(xx, xy, xz) || 1;
  xx /= xl; xy /= xl; xz /= xl;
  // y = cross(z, x)
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  return new Float32Array([
    xx, yx, zx, 0,
    xy, yy, zy, 0,
    xz, yz, zz, 0,
    -(xx * eyeX + xy * eyeY + xz * eyeZ),
    -(yx * eyeX + yy * eyeY + yz * eyeZ),
    -(zx * eyeX + zy * eyeY + zz * eyeZ),
    1,
  ]);
}

export function kindAt(hf: HeightField, x: number, y: number): number {
  const N = hf.resolution;
  const i = Math.max(0, Math.min(N * N - 1, y * N + x));
  return hf.kinds[i] ?? KIND_INDEX.outside;
}

/** Float32Array → Uint16Array（IEEE 754 半精度），用于 R16F 纹理上传 */
function floatToHalfArray(src: Float32Array): Uint16Array {
  const out = new Uint16Array(src.length);
  for (let i = 0; i < src.length; i++) out[i] = f32ToF16(src[i]);
  return out;
}

function f32ToF16(val: number): number {
  const floatView = new DataView(new ArrayBuffer(4));
  floatView.setFloat32(0, val, true);
  const x = floatView.getUint32(0, true);
  const bits = x >>> 0;
  const sign = (bits >>> 16) & 0x8000;
  let mantissa = bits & 0x7fffff;
  let exponent = (bits >>> 23) & 0xff;
  if (exponent === 0xff) {
    // Inf / NaN
    return sign | 0x7c00 | (mantissa ? 0x200 : 0);
  }
  let f16exp = exponent - 127 + 15;
  if (f16exp >= 0x1f) {
    return sign | 0x7c00; // 溢出 → Inf
  }
  if (f16exp <= 0) {
    if (f16exp < -10) return sign; // 过小 → 0
    mantissa |= 0x800000;
    const shift = 14 - f16exp;
    let h = mantissa >>> shift;
    // 舍入
    if ((mantissa >>> (shift - 1)) & 1) h += 1;
    return sign | h;
  }
  let hMantissa = mantissa >>> 13;
  // 舍入
  if ((mantissa & 0x1fff) > 0x1000) {
    hMantissa += 1;
    if (hMantissa > 0x3ff) {
      hMantissa = 0;
      f16exp += 1;
      if (f16exp >= 0x1f) return sign | 0x7c00;
    }
  }
  return sign | (f16exp << 10) | hMantissa;
}
