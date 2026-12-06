import type { StoneSpec } from '../core/types.ts';

const VERT = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;      // 网格平面坐标 0..1
uniform sampler2D uHeight;           // 高度场纹理 R32F
uniform mat4 uMVP;
uniform float uRelief;               // 起伏放大
out float vHeight;
out vec2 vUv;
void main() {
  vUv = aPos;
  float h = texture(uHeight, aPos).r;
  vHeight = h;
  vec3 p = vec3(aPos.x - 0.5, aPos.y - 0.5, h * uRelief);
  gl_Position = uMVP * vec4(p, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in float vHeight;
in vec2 vUv;
uniform vec3 uStoneColor;
uniform vec3 uLightDir;
uniform sampler2D uHeight;
uniform float uTopDown;   // 1=正俯视（按高度着色），0=斜视（法线光照）
out vec4 outColor;

void main() {
  float e = 1.0 / float(textureSize(uHeight, 0).x);
  float hL = texture(uHeight, vUv - vec2(2.0 * e, 0.0)).r;
  float hR = texture(uHeight, vUv + vec2(2.0 * e, 0.0)).r;
  float hU = texture(uHeight, vUv - vec2(0.0, 2.0 * e)).r;
  float hD = texture(uHeight, vUv + vec2(0.0, 2.0 * e)).r;
  // 梯度系数压低，弱化掠射角下逐行三角面的折光条纹，保留大尺度刀痕起伏
  vec3 n = normalize(vec3(-(hR - hL) * 1.4, -(hD - hU) * 1.4, 1.0));
  vec3 l = normalize(uLightDir);
  float diff = max(dot(n, l), 0.0);

  vec3 grooveTint = vec3(0.12, 0.09, 0.06);
  vec3 raisedTint = uStoneColor * 1.05;
  vec3 base = mix(grooveTint, raisedTint, clamp(vHeight * 1.2, 0.0, 1.0));

  // 斜视：法线光照，呈现刀痕崩口的立体起伏
  vec3 lit = base * (0.55 + diff * 0.6);
  float rim = pow(1.0 - max(n.z, 0.0), 2.0);
  lit += vec3(0.12, 0.09, 0.05) * rim;
  lit += vec3(0.1, 0.07, 0.04) * smoothstep(0.9, 1.0, vHeight);

  // 正俯视：直接按高度值明暗，干净无条纹地读深浅
  vec3 heightCol = mix(grooveTint, raisedTint * 1.15, smoothstep(0.15, 0.95, vHeight));

  vec3 col = mix(lit, heightCol, uTopDown);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error('shader 编译失败: ' + gl.getShaderInfoLog(sh));
  }
  return sh;
}

/**
 * 两遍可分离三抽头高斯（水平+垂直各一轮，迭代两次 ≈ 7×7 等效），
 * 仅用于三维显示，消除 NEAREST 放大的行带摩尔纹；不改原始高度场。
 */
function boxBlur3(src: Float32Array, N: number): Float32Array {
  let cur = src;
  // 三轮可分离高斯 ≈ 9×9 等效，充分压平逐行颗粒
  for (let pass = 0; pass < 3; pass++) {
    const tmp = new Float32Array(N * N);
    const out = new Float32Array(N * N);
    // 水平
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const xl = Math.max(0, x - 1);
        const xr = Math.min(N - 1, x + 1);
        const i = y * N + x;
        tmp[i] = cur[y * N + xl] * 0.25 + cur[i] * 0.5 + cur[y * N + xr] * 0.25;
      }
    }
    // 垂直
    for (let y = 0; y < N; y++) {
      const yu = Math.max(0, y - 1);
      const yd = Math.min(N - 1, y + 1);
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        out[i] = tmp[yu * N + x] * 0.25 + tmp[i] * 0.5 + tmp[yd * N + x] * 0.25;
      }
    }
    cur = out;
  }
  return cur;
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

function mat4Multiply(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function mat4RotateX(rad: number): Float32Array {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
}

function mat4RotateY(rad: number): Float32Array {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
}

function mat4Translate(x: number, y: number, z: number): Float32Array {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
}

export class SurfaceRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private heightTex: WebGLTexture;
  private gridN = 0;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private yaw = 0.35;
  private pitch = 0.62;
  private relief = 0.14;
  private stone: StoneSpec;
  private raf = 0;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, stone: StoneSpec) {
    const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('当前浏览器不支持 WebGL2');
    this.gl = gl;
    this.stone = stone;

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    const program = gl.createProgram()!;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error('program 链接失败: ' + gl.getProgramInfoLog(program));
    }
    this.program = program;
    gl.useProgram(program);
    for (const name of ['uHeight', 'uMVP', 'uRelief', 'uStoneColor', 'uLightDir', 'uTopDown']) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }

    this.vao = gl.createVertexArray()!;
    this.heightTex = gl.createTexture()!;
    gl.bindVertexArray(this.vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    // 位置缓冲先占位，updateHeight 时重建
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0.13, 0.11, 0.09, 1);
    this.bindInteraction(canvas);
  }

  /** 正俯视：直接看印面深浅分布 */
  setTopView(): void {
    this.yaw = 0;
    this.pitch = 0.06;
  }

  /** 透视斜视图：看立体起伏 */
  setPerspectiveView(): void {
    this.yaw = 0.35;
    this.pitch = 0.62;
  }

  private bindInteraction(canvas: HTMLCanvasElement): void {
    let dragging = false;
    let lx = 0;
    let ly = 0;
    canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      lx = e.clientX;
      ly = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      this.yaw += (e.clientX - lx) * 0.01;
      this.pitch = Math.max(0.15, Math.min(1.45, this.pitch + (e.clientY - ly) * 0.01));
      lx = e.clientX;
      ly = e.clientY;
    });
    canvas.addEventListener('pointerup', () => (dragging = false));
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.relief = Math.max(0.05, Math.min(0.6, this.relief + e.deltaY * 0.0004));
    }, { passive: false });
  }

  setStone(stone: StoneSpec): void {
    this.stone = stone;
  }

  updateHeight(height: Float32Array, gridN: number): void {
    const gl = this.gl;
    this.gridN = gridN;

    // 位置缓冲：网格顶点（高度纹理在片元阶段采样）
    const verts: number[] = [];
    for (let y = 0; y < gridN; y++) {
      for (let x = 0; x < gridN; x++) {
        verts.push(x / (gridN - 1), 1 - y / (gridN - 1));
      }
    }
    gl.bindVertexArray(this.vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // 仅用于三维显示的盒式平滑副本：消除 NEAREST 放大的行带，
    // 原始 height 不改动，钤印接触判定仍用原始高度场（一一对应不受影响）
    const display = boxBlur3(height, gridN);

    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.texImage2D(
      gl.TEXTURE_2D, 0, gl.R32F, gridN, gridN, 0, gl.RED, gl.FLOAT, display,
    );
    // NEAREST：R32F 浮点纹理在部分 SwiftShader 驱动上 LINEAR 过滤不可用，
    // 会使纹理不完整而采样返回边缘常量；高度场本身也无需插值
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  render(): void {
    if (this.disposed || this.gridN === 0) return;
    const gl = this.gl;
    const canvas = gl.canvas as HTMLCanvasElement;
    const dpr = Math.min(window.devicePixelRatio, 2);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = canvas.width / canvas.height;
    const proj = mat4Perspective(Math.PI / 4, aspect, 0.05, 10);
    const view = mat4Translate(0, 0, -1.35);
    const rot = mat4Multiply(mat4RotateX(this.pitch), mat4RotateY(this.yaw));
    const mvp = mat4Multiply(mat4Multiply(proj, view), rot);

    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uniforms.uMVP, false, mvp);
    gl.uniform1f(this.uniforms.uRelief, this.relief);
    gl.uniform3fv(this.uniforms.uStoneColor, this.stone.baseColor);
    gl.uniform3f(this.uniforms.uLightDir, 0.4, 0.6, 0.9);
    // 俯仰角越接近正俯视，越偏向纯高度着色，消除法线条纹
    const topDown = Math.max(0, Math.min(1, (0.35 - this.pitch) / 0.3));
    gl.uniform1f(this.uniforms.uTopDown, topDown);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.uniform1i(this.uniforms.uHeight, 0);

    gl.bindVertexArray(this.vao);
    // 网格逐行绘制三角形带，共 gridN-1 条
    for (let y = 0; y < this.gridN - 1; y++) {
      gl.drawArrays(gl.TRIANGLE_STRIP, y * this.gridN, this.gridN * 2);
    }
  }

  startLoop(): void {
    const loop = () => {
      if (this.disposed) return;
      this.render();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    const gl = this.gl;
    gl.deleteTexture(this.heightTex);
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
  }
}
