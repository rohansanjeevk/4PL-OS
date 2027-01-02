// A small particle drawer for the process flows (#835): WebGPU where the browser has it, WebGL 2 where it does not,
// and plain 2D canvas when neither starts. All three draw the same particles from kernel/processflow.ts and move
// them the same way (`particleAt`, copied into the shaders), so the picture does not depend on the device.
// No library: the shaders are a few lines, and nothing loads until a flow is opened.
import { PARTICLE, PARTICLE_STRIDE, particleAt } from '@/kernel/processflow';
import { traceMark, type MarkShape } from '../markshape';

export type Drawer = 'webgpu' | 'webgl' | '2d';
export type Rgba = [number, number, number, number];

/** Overdue work asks for action, so it is a triangle beside its red (#1556); waiting and ordinary items stay circles. */
export const particleShape = (kind: number): MarkShape => (Math.round(kind) === PARTICLE.overdue ? 'triangle' : 'circle');

export interface ParticleView {
  kind: Drawer;
  canvas: HTMLCanvasElement;
  set(data: Float32Array): void;
  /** palette by particle kind: item, waiting, overdue, stream (0 to 1, not premultiplied) */
  colors(c: Rgba[]): void;
  resize(w: number, h: number, dpr: number): void;
  draw(t: number): void;
  dispose(): void;
}

/** A design token (a CSS custom property) as RGBA, read through the browser so light-dark() resolves. */
export function tokenRgba(el: Element, name: string, alpha = 1): Rgba {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  probe.style.display = 'none';
  el.appendChild(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
  // modern colour syntax may come back as color(srgb r g b) in 0..1
  const unit = /^color\(/.test(c);
  const [r, g, b] = unit ? m.slice(0, 3) : m.slice(0, 3).map((v) => v / 255);
  const a = m.length > 3 ? m[3] : 1;
  return [r, g, b, a * alpha];
}

const WGSL = /* wgsl */ `
struct U { res: vec2f, time: f32, dpr: f32, col: array<vec4f, 4> };
@group(0) @binding(0) var<uniform> u: U;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) col: vec4f, @location(2) kind: f32 };
const HALO = 2.2;
@vertex fn vs(@builtin(vertex_index) vi: u32, @location(0) a: vec4f, @location(1) b: vec4f) -> VO {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let c = corners[vi];
  let size = b.x; let kind = b.y; let phase = b.z; let speed = b.w;
  var p: vec2f;
  if (kind > 2.5) {
    let s = fract(phase + u.time * speed);
    p = mix(a.xy, a.zw, s) + vec2f(0.0, sin(s * 6.2832) * 2.0);
  } else {
    var m = 1.0;
    if (kind > 1.5) { m = 2.0; }
    let ang = phase * 6.2832 + u.time * speed * m;
    p = a.xy + vec2f(cos(ang) * a.z, sin(ang * 1.3) * a.w);
  }
  let px = p + c * size * 0.5 * HALO;
  var o: VO;
  o.pos = vec4f(px.x / u.res.x * 2.0 - 1.0, 1.0 - px.y / u.res.y * 2.0, 0.0, 1.0);
  o.uv = c * HALO;
  o.col = u.col[min(u32(kind + 0.5), 3u)];
  o.kind = kind;
  return o;
}
fn seg(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a; let ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
fn triDist(p: vec2f) -> f32 {
  // markshape.ts triangle for a circle of radius 1: corners 1.42 from the middle, foot at y = 0.71
  let a = vec2f(0.0, -1.42); let b = vec2f(1.23, 0.71); let c = vec2f(-1.23, 0.71);
  let d = min(seg(p, a, b), min(seg(p, b, c), seg(p, c, a)));
  let inside = p.y <= 0.71 && p.y >= -1.42 + 1.73 * abs(p.x);
  return select(d, -d, inside);
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let r = length(i.uv);
  var core = smoothstep(1.0, 0.75, r);
  var glow = max(0.0, 1.0 - r / HALO);
  if (i.kind > 1.5 && i.kind < 2.5) {
    let d = triDist(i.uv);
    core = smoothstep(0.12, -0.12, d);
    glow = max(0.0, 1.0 - max(d, 0.0) / 1.2);
  }
  let a = i.col.a * max(core, glow * glow * 0.6);
  return vec4f(i.col.rgb * a, a);
}`;

const GLSL_VS = `#version 300 es
in vec4 a; in vec4 b;
uniform vec2 res; uniform float time; uniform float dpr;
out float vKind;
const float HALO = 2.2;
void main() {
  float size = b.x, kind = b.y, phase = b.z, speed = b.w;
  vec2 p;
  if (kind > 2.5) { float s = fract(phase + time * speed); p = mix(a.xy, a.zw, s) + vec2(0.0, sin(s * 6.2832) * 2.0); }
  else { float m = kind > 1.5 ? 2.0 : 1.0; float ang = phase * 6.2832 + time * speed * m; p = a.xy + vec2(cos(ang) * a.z, sin(ang * 1.3) * a.w); }
  gl_Position = vec4(p.x / res.x * 2.0 - 1.0, 1.0 - p.y / res.y * 2.0, 0.0, 1.0);
  gl_PointSize = size * HALO * dpr;
  vKind = kind;
}`;
const GLSL_FS = `#version 300 es
precision mediump float;
in float vKind; uniform vec4 col[4]; out vec4 o;
const float HALO = 2.2;
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a; vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
float triDist(vec2 p) {
  vec2 a = vec2(0.0, -1.42); vec2 b = vec2(1.23, 0.71); vec2 c = vec2(-1.23, 0.71);
  float d = min(seg(p, a, b), min(seg(p, b, c), seg(p, c, a)));
  bool inside = p.y <= 0.71 && p.y >= -1.42 + 1.73 * abs(p.x);
  return inside ? -d : d;
}
void main() {
  vec4 c = col[int(min(vKind + 0.5, 3.0))];
  vec2 uv = (gl_PointCoord * 2.0 - 1.0) * HALO;
  float r = length(uv);
  float core = smoothstep(1.0, 0.75, r);
  float g = max(0.0, 1.0 - r / HALO);
  if (vKind > 1.5 && vKind < 2.5) {
    float d = triDist(uv);
    core = smoothstep(0.12, -0.12, d);
    g = max(0.0, 1.0 - max(d, 0.0) / 1.2);
  }
  float al = c.a * max(core, g * g * 0.6);
  o = vec4(c.rgb * al, al);
}`;

function makeCanvas(host: HTMLElement) {
  const c = document.createElement('canvas');
  c.style.position = 'absolute';
  c.style.inset = '0';
  c.style.width = '100%';
  c.style.height = '100%';
  c.style.pointerEvents = 'none';
  c.style.zIndex = '1'; // over the stage buttons, so their hover tint never dims the dots; clicks pass through
  c.setAttribute('aria-hidden', 'true');
  host.prepend(c);
  return c;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function webgpu(host: HTMLElement): Promise<ParticleView | null> {
  const gpu = (navigator as any).gpu;
  if (!gpu) return null;
  const adapter = await gpu.requestAdapter().catch(() => null);
  if (!adapter) return null;
  const device = await adapter.requestDevice().catch(() => null);
  if (!device) return null;
  const canvas = makeCanvas(host);
  const ctx = canvas.getContext('webgpu') as any;
  if (!ctx) {
    canvas.remove();
    device.destroy?.();
    return null;
  }
  const format = gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: 'premultiplied' });
  const S = (globalThis as any).GPUShaderStage ?? { VERTEX: 1, FRAGMENT: 2 };
  const B = (globalThis as any).GPUBufferUsage ?? { VERTEX: 32, UNIFORM: 64, COPY_DST: 8 };
  const module = device.createShaderModule({ code: WGSL });
  const layout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  // a shader or pipeline the device refuses rejects here, so the caller falls back instead of drawing nothing
  const pipeline = await device.createRenderPipelineAsync({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: {
      module,
      entryPoint: 'vs',
      buffers: [{ arrayStride: PARTICLE_STRIDE * 4, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32x4' }] }],
    },
    fragment: { module, entryPoint: 'fs', targets: [{ format, blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
    primitive: { topology: 'triangle-list' },
  }).catch(() => null);
  if (!pipeline) {
    canvas.remove();
    device.destroy?.();
    return null;
  }
  const uni = new Float32Array(20);
  const ubuf = device.createBuffer({ size: uni.byteLength, usage: B.UNIFORM | B.COPY_DST });
  const bind = device.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: ubuf } }] });
  let vbuf: any = null;
  let count = 0;
  let w = 1,
    h = 1;
  return {
    kind: 'webgpu',
    canvas,
    set(data) {
      vbuf?.destroy();
      count = data.length / PARTICLE_STRIDE;
      vbuf = count ? device.createBuffer({ size: Math.max(16, data.byteLength), usage: B.VERTEX | B.COPY_DST }) : null;
      if (vbuf) device.queue.writeBuffer(vbuf, 0, data);
    },
    colors(c) {
      c.slice(0, 4).forEach((v, i) => uni.set(v, 4 + i * 4));
    },
    resize(cw, ch, dpr) {
      w = cw;
      h = ch;
      canvas.width = Math.max(1, Math.round(cw * dpr));
      canvas.height = Math.max(1, Math.round(ch * dpr));
      uni[3] = dpr;
    },
    draw(t) {
      uni[0] = w;
      uni[1] = h;
      uni[2] = t;
      device.queue.writeBuffer(ubuf, 0, uni);
      const enc = device.createCommandEncoder();
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }] });
      if (vbuf && count) {
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bind);
        pass.setVertexBuffer(0, vbuf);
        pass.draw(6, count);
      }
      pass.end();
      device.queue.submit([enc.finish()]);
    },
    dispose() {
      vbuf?.destroy();
      ubuf.destroy();
      device.destroy?.();
      canvas.remove();
    },
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

function webgl(host: HTMLElement): ParticleView | null {
  const canvas = makeCanvas(host);
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: true, alpha: true });
  if (!gl) {
    canvas.remove();
    return null;
  }
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  let prog: WebGLProgram;
  try {
    prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, GLSL_VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, GLSL_FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
  } catch {
    canvas.remove();
    return null;
  }
  const vao = gl.createVertexArray();
  const buf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  const la = gl.getAttribLocation(prog, 'a');
  const lb = gl.getAttribLocation(prog, 'b');
  gl.enableVertexAttribArray(la);
  gl.vertexAttribPointer(la, 4, gl.FLOAT, false, PARTICLE_STRIDE * 4, 0);
  gl.enableVertexAttribArray(lb);
  gl.vertexAttribPointer(lb, 4, gl.FLOAT, false, PARTICLE_STRIDE * 4, 16);
  const U = { res: gl.getUniformLocation(prog, 'res'), time: gl.getUniformLocation(prog, 'time'), dpr: gl.getUniformLocation(prog, 'dpr'), col: gl.getUniformLocation(prog, 'col') };
  let count = 0;
  let w = 1,
    h = 1,
    dp = 1;
  let col = new Float32Array(16);
  return {
    kind: 'webgl',
    canvas,
    set(data) {
      count = data.length / PARTICLE_STRIDE;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    },
    colors(c) {
      col = new Float32Array(c.slice(0, 4).flat());
    },
    resize(cw, ch, dpr) {
      w = cw;
      h = ch;
      dp = dpr;
      canvas.width = Math.max(1, Math.round(cw * dpr));
      canvas.height = Math.max(1, Math.round(ch * dpr));
    },
    draw(t) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!count) return;
      gl.useProgram(prog);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform2f(U.res, w, h);
      gl.uniform1f(U.time, t);
      gl.uniform1f(U.dpr, dp);
      gl.uniform4fv(U.col, col);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.POINTS, 0, count);
    },
    dispose() {
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    },
  };
}

function plain(host: HTMLElement): ParticleView | null {
  const canvas = makeCanvas(host);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return null;
  }
  let data: Float32Array = new Float32Array(0);
  let col: Rgba[] = [];
  let dp = 1,
    w = 1,
    h = 1;
  const css = (c: Rgba, a = c[3]) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;
  return {
    kind: '2d',
    canvas,
    set(d) {
      data = d;
    },
    colors(c) {
      col = c;
    },
    resize(cw, ch, dpr) {
      w = cw;
      h = ch;
      dp = dpr;
      canvas.width = Math.max(1, Math.round(cw * dpr));
      canvas.height = Math.max(1, Math.round(ch * dpr));
    },
    draw(t) {
      ctx.setTransform(dp, 0, 0, dp, 0, 0);
      ctx.clearRect(0, 0, w, h);
      for (let o = 0; o < data.length; o += PARTICLE_STRIDE) {
        const c = col[Math.min(3, Math.round(data[o + 5]))];
        if (!c) continue;
        const [x, y] = particleAt(data, o, t);
        const r = data[o + 4] / 2;
        const shape = particleShape(data[o + 5]);
        ctx.fillStyle = css(c, c[3] * 0.18);
        traceMark(ctx, shape, x, y, r * 2);
        ctx.fill();
        ctx.fillStyle = css(c);
        traceMark(ctx, shape, x, y, r);
        ctx.fill();
      }
    },
    dispose() {
      canvas.remove();
    },
  };
}

/** The best drawer this browser starts, tried in order from `prefer` down: WebGPU, WebGL 2, then 2D. */
export async function createParticleView(host: HTMLElement, prefer: Drawer = 'webgpu'): Promise<ParticleView | null> {
  const order: Drawer[] = prefer === 'webgpu' ? ['webgpu', 'webgl', '2d'] : prefer === 'webgl' ? ['webgl', '2d'] : ['2d'];
  for (const d of order) {
    try {
      const v = d === 'webgpu' ? await webgpu(host) : d === 'webgl' ? webgl(host) : plain(host);
      if (v) return v;
    } catch {
      /* try the next drawer */
    }
  }
  return null;
}

export const DRAWER_TEXT: Record<Drawer, string> = { webgpu: 'Drawn with WebGPU', webgl: 'Drawn with WebGL', '2d': 'Drawn in 2D' };

/** True when the person asked for less motion: the drawings then show one still frame. */
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A drawer can be chosen for testing or for a slow screen: `?drawing=2d` or `?drawing=webgl` in the address. */
export function preferredDrawer(): Drawer {
  try {
    const q = new URLSearchParams(location.search).get('drawing') ?? localStorage.getItem('4pl.drawing');
    if (q === '2d' || q === 'webgl' || q === 'webgpu') return q;
  } catch {
    /* no storage */
  }
  return 'webgpu';
}
