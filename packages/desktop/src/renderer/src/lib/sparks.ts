/**
 * The living backgrounds and the small figures of sparks in a chat, on one canvas behind the window.
 * Where a spark is comes from the time alone and is worked out on the graphics chip, so the processor has next to nothing to do. It asks for the frugal chip, so the strong one stays with the model.
 * Nothing is drawn while the window isn't in use or nobody has touched anything for a while.
 */
import type { World } from '@app/shared'
export const WORLDS: readonly World[] = ['embers', 'swarm', 'galaxy', 'lights']
export interface Box { x: number; y: number; w: number; h: number }
/** x, y, which ink (0 the colour of the theme, 1 light, 2 its neighbour), which part of the figure, and when its turn comes (0 to 1). */
export type Dot = [x: number, y: number, ink: number, part?: number, turn?: number]
type Rgb = [number, number, number]

/**
 * The swarm: flocks that cross the whole window, near and far, and fold and turn as one, as starlings do in the evening. Each spark follows the way of its flock a little later than the one before it.
 * Some of them sweep together into the logo, hold it for a while, and fly on.
 */
const SWARM = `
uniform vec4 crest; uniform vec3 tides[2]; uniform float rise, fly; uniform int extra;
vec3 way(float s, float n) {
  float f = n * 2.4; vec3 p = vec3((sin(s * .23 + f) * .8 + sin(s * .41 + f * 1.7) * .34) * wide, .03 + sin(s * .37 + f * 1.3) * .24 + sin(s * .67 + f) * .1, sin(s * .29 + f * .7) * .62);
  // While the logo stands, the first flock circles around it.
  if (n < .5) p = mix(p, vec3((crest.x - res.x * .5) / res.y + cos(s * .62) * .52 * min(1., wide * 1.4), (res.y * .5 - crest.y) / res.y + sin(s * .62) * .15, sin(s * .62) * .6), rise * .72);
  return p;
}
vec3 flown(vec4 k, float n, out float light, out float near) {
  float u = k.x * 6.2832, v = 1. - 2. * k.y, o = sqrt(max(0., 1. - v * v)), dust = step(.8, fract(k.z * 71.3)), R = .3 + .7 * pow(k.z, .4); vec3 dir = vec3(v, o * cos(u), o * sin(u));
  float s = fly - (.5 - .5 * dir.x * R) * (4.4 - n * .7) - dust * 5.5 * fract(k.z * 913.7), roll = s * .55 + dir.x * 2.3 + n; vec3 off = vec3(dir.x * .1, dir.y * .25, dir.z * .33) * R * (1. - n * .16) * (1. - dust * .35);
  off.yz = vec2(off.y * cos(roll) - off.z * sin(roll), off.y * sin(roll) + off.z * cos(roll)) * (.72 + .28 * sin(s * .6 + n)); off += .06 * vec3(sin(off.y * 13. + s * 1.3), sin(off.z * 11. - s * 1.1 + dir.x * 2.), sin(off.y * 9. + s));
  vec3 p = way(s, n) + off; near = 1. / (1.12 + p.z * .72); light = smoothstep(-.35, 1., sin(dot(dir, vec3(5.2, 3.6, 2.4)) - fly * 2.1 + n * 2.)); light *= 1. - dust * .55;
  return vec3(res.x * .5 + p.x * near * res.y, res.y * .47 - p.y * near * res.y, dust);
}`
const HEAD = `#version 300 es
precision highp float;
`
const WORLD_VS = `${HEAD}
layout(location=0) in vec4 seed;
uniform vec2 res; uniform int world; uniform vec3 inks[3]; uniform float t, px, mood, beat, power, spin, wide, halo, shade; uniform vec4 heart, mouse, lane;
${SWARM}
out vec4 ink; out float soft;
void main() {
  float a = 1., size = 1.6, r = seed.z; vec2 p; vec3 c; soft = 1.;
  if (world == 1) {
    float light, near, n = extra == 1 ? 0. : seed.w < 2.5 ? 0. : seed.w < 3.5 ? 1. : 2.; vec4 k = extra == 1 ? vec4(fract(seed.w * 57.3), fract(seed.w * 113.7 + seed.x), fract(seed.w * 31.1 + seed.y), 0.) : seed; r = k.z;
    vec3 f = flown(k, n, light, near); p = f.xy; float close = smoothstep(.62, 1.25, near), q = fract(r * 31.7);
    c = mix(tides[0], n < .5 ? inks[0] : n < 1.5 ? inks[2] : tides[1], .25 + .75 * close); c = mix(c, inks[1], .75 * light * light * step(.72, q)); a = (.3 + .7 * light) * (.42 + .58 * close); size = (1.15 + 1.7 * q * q * q + .5 * light) * near;
    if (extra == 1) {
      float late = seed.w * .5, e = smoothstep(late, late + .5, rise), cs = cos(crest.w), sn = sin(crest.w), wave = .5 + .5 * sin(seed.x * 7. - seed.y * 5. - t * 2.2); vec2 to = crest.xy + vec2(seed.x * cs + seed.y * sn, seed.x * sn - seed.y * cs) * crest.z, d = to - p;
      to += vec2(sin(t * 1.4 + seed.y * 8.), cos(t * 1.2 + seed.x * 8.)) * crest.z * .007; p = mix(p, to, e) + vec2(-d.y, d.x) * sin(e * 3.1416) * (.12 + .3 * seed.w);
      float is = smoothstep(.55, 1., e); c = mix(c, min((seed.z < .5 ? inks[0] : seed.z < 1.5 ? inks[1] : inks[2]) * (.86 + .4 * wave), vec3(1.)), is); a = mix(a, .8 + .2 * wave, is); size = mix(size, 1.5 + .7 * wave + .4 * q, is); if (halo > 0.) a *= 1. - .5 * is;
    } else if (halo > 0. && q < .5) { gl_Position = vec4(3.); gl_PointSize = 1.; ink = vec4(0.); return; }
    vec2 m = p - mouse.xy; float l = length(m) + .001; p += m / l * max(0., 150. - l) * .45 * mouse.z;
  } else if (world == 0) {
    if (seed.w < 4.5 && r < .72) {
      float n = floor(r / .72 * 4.), q = fract(r * 39.7), x = fract(seed.x + t * (.006 + .003 * n));
      p = vec2(x * res.x, res.y * (1. - n * .03 - mood * .012) - 6. + (seed.y - .5) * (9. + n * 7.) + sin(x * (12. + n * 3.) + t * (.5 + n * .12)) * (11. + n * 6.) * (1. + mood * .5 + beat * .6) + sin(x * 29. - t * .8) * 5.);
      a = (n < 1. ? .6 : .95 - n * .17) * (.42 + .58 * sin(t * 2. + seed.y * 70. + x * 40.)); c = n < 1. ? inks[2] : q > .93 ? inks[1] : inks[0]; size = 1.2 + q * q * 1.9;
      float d = p.x - mouse.x; p.y -= mouse.z * 26. * exp(-d * d / 14000.) * smoothstep(res.y * .55, res.y, mouse.y);
    } else {
      float y = fract(seed.y + t * (.02 + .045 * r) * (1. + mood * .9)); p = vec2(fract(seed.x + .02 * sin(t * .3 + r * 9.)) * res.x + sin(t * (.6 + r) + r * 60.) * 15., res.y * (1.02 - y * (.5 + .28 * mood)));
      a = 1.05 * (1. - y) * (1. - y) * smoothstep(0., .05, y) * (.6 + .4 * sin(t * 4. * (.4 + r) + r * 70.)) * step(fract(r * 91.7), .2 + .3 * mood + .5 * beat); c = r > .6 ? inks[2] : inks[0]; size = 1.3 + r * 1.8;
      vec2 m = p - mouse.xy; float l = length(m) + .001; p += m / l * max(0., 90. - l) * .5 * mouse.z;
    }
  } else if (world == 2) {
    float q = pow(fract(seed.y * 7.13 + r), .7), arm = step(.5, fract(r * 53.3)) * 3.1416, lone = step(.8, fract(r * 17.9)), off = mix((seed.x + fract(seed.x * 91.3 + r) - 1.) * (1.25 - q * .35), (seed.x - .5) * 6.2832, lone), g = arm + q * 4.6 + off + spin / (.22 + q), R = heart.z * (.07 + q) * (1. + .05 * beat * sin(q * 20. - t * 9.));
    vec2 o = vec2(cos(g), sin(g) * .44) * R; float up = (r - .5) * heart.z * .11 * exp(-q * 3.4); o.y += up; float cs = cos(-.32), sn = sin(-.32); p = heart.xy + vec2(o.x * cs - o.y * sn, o.x * sn + o.y * cs);
    float deep = .72 + .28 * sin(g); a = (.42 + 1.1 * exp(-q * 2.4)) * deep * (.55 + .45 * sin(t * (.6 + r * 1.7) + r * 90.)) * (1. - smoothstep(.86, 1., q)) * mix(exp(-off * off * .9), .4, lone); a += beat * .35 * exp(-pow(q * 3.2 - (1. - beat) * 3.4, 2.) * 4.);
    a *= 1. - heart.w * .85 * (1. - smoothstep(.05, .2, q));
    c = mix(inks[1], inks[0], smoothstep(.0, .3, q + (r - .5) * .25)); c = mix(c, inks[2], smoothstep(.55, 1., q)); size = 1.1 + 2.1 * pow(fract(r * 31.7), 5.) + .5 * exp(-q * 4.);
    vec2 m = p - mouse.xy; float l = length(m) + .001; p += m / l * max(0., 110. - l) * .35 * mouse.z;
  } else {
    float n = mod(seed.w, 4.), x = (seed.x - .5) * 1.12 + .5, wv = sin(x * (4.2 + n) + t * (.13 + .05 * n) * (1. + mood) + n * 2.1) * .5 + sin(x * (9. - n) - t * .19 + n * 4.) * .27, u = pow(fract(seed.y * 13.7 + r), 1.7);
    x += .035 * sin(wv * 3. + n); float d = x * res.x - mouse.x, tall = res.y * (.42 + .08 * n + .07 * wv) * (1. + .22 * mood + .3 * beat);
    p = vec2(x * res.x + wv * 18. * u, res.y * (.035 + .062 * n + .075 * wv) + u * tall + mouse.z * 30. * exp(-d * d / 22000.));
    float ray = .5 + .5 * sin(x * (46. + n * 13.) + t * (.5 + .17 * n) * (1. + mood * 1.5) + n) * sin(x * 21. - t * .31 + n * 3.);
    a = pow(1. - u, 1.25) * (.06 + .94 * pow(ray, 2.6)) * smoothstep(0., .05, u + .02) * (.7 + .3 * sin(t * 2.2 + r * 80.)) * (.95 - .14 * n); a = a * 1.9 + .22 * exp(-u * 20.);
    c = mix(inks[2], inks[0], smoothstep(.0, .5, u + n * .1)); c = mix(c, inks[1], .55 * exp(-u * 18.) * ray); size = 1.1 + 1.2 * r;
  }
  a *= 1. - shade * (1. - smoothstep(-20., 140., length(max(abs(p - lane.xy) - lane.zw, 0.))));
  if (halo > 0.) { size = size * 5. + 7.; a = clamp(a, 0., 1.) * halo; }
  gl_Position = vec4(p.x / res.x * 2. - 1., 1. - p.y / res.y * 2., 0., 1.); gl_PointSize = max(1., size * px); ink = vec4(c, clamp(a, 0., 1.) * power);
}`
/** The figures in the chat. Each spark flies from where it was to its place. */
const SPOT_VS = `${HEAD}
layout(location=0) in vec4 path; layout(location=1) in vec4 hue0; layout(location=2) in vec4 hue1; layout(location=3) in vec4 when; layout(location=4) in vec4 own;
uniform vec2 res, mid, ext, shift; uniform vec3 inks[3]; uniform float t, px, prog, since, hard, show; uniform vec4 mouse; uniform int fx, kind;
out vec4 ink; out float soft;
vec2 turned(vec2 d, float a) { float c = cos(a), s = sin(a); return vec2(d.x * c - d.y * s, d.x * s + d.y * c); }
void main() {
  soft = 1.; vec2 p; float a, size = own.x, r = own.y; vec3 c;
  if (kind == 1) { float g = t - when.x, q = g / when.y; if (g < 0. || q >= 1.) { gl_Position = vec4(3.); gl_PointSize = 1.; ink = vec4(0.); return; } p = path.xy + path.zw * (1. - exp(-g * 2.2)) / 2.2 + vec2(sin(t * 3. + r * 50.) * 5. * q, 0.); a = (1. - q) * (1. - q) * .9; c = hue1.rgb; }
  else {
    float q = clamp((t - when.x) / when.y, 0., 1.), e = q < .5 ? 4. * q * q * q : 1. - pow(-2. * q + 2., 3.) / 2., arc = sin(e * 3.14159), w = smoothstep(.75, 1., q), f = 1.; vec2 to = path.zw, d = to - mid;
    if (fx == 1 && own.z > .5) to = mid + turned(d, since * (1.5 + hard * 2.4)) * (1. + .05 * sin(t * 2. + r * 30.));
    if (fx == 4) { float m = smoothstep(own.w, own.w + .07, prog * 1.08), g = r * 6.2832 + since * .9, R = max(ext.x, ext.y) * (1.06 + .14 * (own.z - .5)); to = mix(mid + vec2(cos(g), sin(g)) * R, to, m); f = mix(.6 + .4 * sin(t * 3. + r * 60.), 1., m); }
    if (fx == 9) { float m = smoothstep(own.w - .05, own.w + .05, prog * 1.12); to.y = mix(mid.y + ext.y - 3. - own.z * 16. - 5. * sin(t * 2. + to.x * .05), to.y, m); f = mix(.35 + .4 * sin(t * 3. + r * 60.), .75 + .25 * sin(t * 2. + r * 40.), m); }
    p = mix(path.xy, to, e) + vec2(when.z, -when.w) * arc; a = mix(hue0.a, hue1.a, e); c = mix(hue0.rgb, hue1.rgb, smoothstep(.15, .9, e)); d = p - mid;
    if (fx == 0) { float up = clamp(-d.y / max(ext.y, 1.), 0., 1.); f = .8 + .28 * sin(t * 2.1 + p.y * .03 + r * 5.); p += w * vec2(sin(t * 1.5 + p.y * .035) * up * up * ext.y * .035 + sin(t * 1.3 + r * 40.) * .6, cos(t * 1.1 + r * 30.) * .6); }
    else if (fx == 1) f = .75 + .25 * sin(t * 5. + r * 50.);
    else if (fx == 2) { float band = mod(since * .7, 1.5) * (ext.y * 2. + 24.) - 12.; f = .7 + .7 * max(0., 1. - abs(d.y + ext.y - band) / (ext.y * .4)); }
    a *= mix(1., f, w); p += shift; vec2 m = p - mouse.xy; float l = length(m) + .001, reach = min(70., ext.x * .7); if (fx != 9) p += m / l * max(0., reach - l) * .4 * mouse.z;
  }
  gl_Position = vec4(p.x / res.x * 2. - 1., 1. - p.y / res.y * 2., 0., 1.); gl_PointSize = max(1., size * px); ink = vec4(c, clamp(a, 0., 1.) * show);
}`
const FS = `${HEAD}
in vec4 ink; in float soft; uniform float cover; out vec4 o;
void main() { float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; float a = ink.a * (1. - d * d * .75) * soft; o = vec4(ink.rgb * a, a * cover); }`

const F = 20, SPOTS = 2_600, SHOTS = 260, TIERS = 5, ACROSS = 150, ROWS = 38, rnd = Math.random
const clamp = (x: number, a = 0, b = 1): number => Math.max(a, Math.min(b, x))
export const hexRgb = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb
/** A colour, turned on the wheel by so many degrees, deep and bright enough for the ground. */
export function turned(h: string, by: number, ground: string): Rgb {
  const [r, g, b] = hexRgb(h), most = Math.max(r, g, b), least = Math.min(r, g, b), wide = most - least, light = hexRgb(ground).reduce((x, y) => x + y) > 1.5
  const at = !wide ? 0 : most === r ? ((g - b) / wide + 6) % 6 : most === g ? (b - r) / wide + 2 : (r - g) / wide + 4, hue = (at * 60 + by + 360) % 360, full = wide / (most || 1) * 0.86, v = light ? 0.62 : Math.max(0.82, most)
  return [5, 3, 1].map((n) => { const k = (n + hue / 60) % 6; return v - v * full * Math.max(0, Math.min(k, 4 - k, 1)) }) as Rgb
}
/** How long nobody has to touch anything until the picture stands still. */
const QUIET = 180_000

export interface Going { fx?: number; box: Box; count?: number; long?: number; wait?: number; lift?: number; /** Where they stand first, such as the words that were written. */ from?: Dot[]; size?: number; fade?: number; order?: (x: number, y: number) => number }
/** Where in the app somebody is: before a chat, in one, or on a page such as the settings. The more there is to read, the quieter it gets. */
export type At = 'start' | 'chat' | 'page'
export interface SparksState { world: World | null; inks: [string, string, string]; ground: string; /** How much of it shows, 0 to 1. */ power: number; /** Sparks in the chat, and a logo that gathers by itself. */ lively: boolean }

type Named = Record<string, WebGLUniformLocation | null>
interface Program { is: WebGLProgram; u: Named }

export class Sparks {
  readonly ok: boolean
  readonly #canvas: HTMLCanvasElement
  readonly #gl!: WebGL2RenderingContext
  #world!: Program; #spot!: Program
  #worldRoom!: WebGLVertexArrayObject; #logoRoom!: WebGLVertexArrayObject;
  #logoCount = 0
  readonly #spots = new Float32Array(SPOTS * F); readonly #shots = new Float32Array(SHOTS * F)
  #spotBuffer!: WebGLBuffer; #shotBuffer!: WebGLBuffer; #spotRoom!: WebGLVertexArrayObject; #shotRoom!: WebGLVertexArrayObject
  #state: SparksState = { world: null, inks: ['#ff0000', '#ffffff', '#ff8033'], ground: '#000000', power: 1, lively: true }
  #inks = new Float32Array(9); #ground: Rgb = [0, 0, 0]
  /** On a light ground a spark covers what is below it, on a dark one it adds its light. */
  #cover = 0.7; #tides = new Float32Array(6); #lane: [number, number, number, number] = [0, 0, 400, 400]; #laneWant: [number, number, number, number] = [0, 0, 400, 400]; #shade = 0; #shadeWant = 0
  #w = 1; #h = 1; #px = 1; #frame = 0; #last = 0; #shot = 0; #touched = performance.now(); #busy = 0; #gone = false
  /** The figure in the chat: what it does, its middle when it was laid out, and where its place is now. */
  #fx = 0; #at = 0; #mid = { x: 0, y: 0 }; #ext = { x: 1, y: 1 }; #shift = { x: 0, y: 0 }; #place: (() => Box | null) | null = null; #show = 0; #prog = 0; #progWant = 0; #hard = 0
  #mouse: [number, number, number, number] = [0, 0, 0, 0]; #over = false
  // What the world does: how busy it is, a jolt that fades, and where somebody is.
  #mood = 0; #moodWant = 0; #beat = 0; #spin = 0; #at_: At = 'start'; #power = 0; #dim = 1; #dimWant = 1
  /** The logo in the swarm: how much of it stands, when the next turn comes, and where it is: its middle, its size, and how far it leans. */
  #rise = 0; #up = false; #turnAt = 0; #asked = false; #crest: [number, number, number, number] = [0, 0, 1, 0]; #fly = rnd() * 200
  #heart = { x: 0, y: 0, r: 1 }; #heartWant: { x: number; y: number } | null = null; #still = false
  cost = 0; drawn = 0

  constructor(canvas: HTMLCanvasElement) {
    this.#canvas = canvas
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' })
    this.ok = !!gl
    if (!gl) return
    this.#gl = gl
    this.#build()
    this.#still = matchMedia('(prefers-reduced-motion: reduce)').matches
    canvas.addEventListener('webglcontextlost', this.#lost); canvas.addEventListener('webglcontextrestored', this.#back)
    addEventListener('resize', this.#size); addEventListener('pointermove', this.#moved, { passive: true }); addEventListener('keydown', this.#touch); addEventListener('pointerdown', this.#pressed); document.addEventListener('pointerleave', this.#left)
    this.#size()
  }
  readonly #lost = (e: Event): void => { e.preventDefault(); this.#gone = true }
  readonly #back = (): void => { this.#build(); this.#gone = false; this.set(this.#state) }
  readonly #touch = (): void => { this.#touched = performance.now(); this.#wake() }
  readonly #moved = (e: PointerEvent): void => { this.#mouse[0] = e.clientX; this.#mouse[1] = e.clientY; this.#over = true; this.stir(500); this.#touch() }
  readonly #left = (): void => { this.#over = false }
  readonly #pressed = (e: PointerEvent): void => { this.#touch(); if (this.#state.world === 'swarm') { this.#beat = Math.max(this.#beat, 0.45); this.stir(1_200) } }

  #program(vs: string): Program {
    const gl = this.#gl, is = gl.createProgram()
    for (const [kind, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, FS]] as const) {
      const s = gl.createShader(kind)!; gl.shaderSource(s, text); gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'The shader has a fault.')
      gl.attachShader(is, s)
    }
    gl.linkProgram(is)
    if (!gl.getProgramParameter(is, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(is) ?? 'The program has a fault.')
    const u: Named = {}
    for (let i = 0; i < (gl.getProgramParameter(is, gl.ACTIVE_UNIFORMS) as number); i++) { const name = gl.getActiveUniform(is, i)!.name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(is, name) }
    return { is, u }
  }
  #room(data: Float32Array, wide: number, changes = false): [WebGLVertexArrayObject, WebGLBuffer] {
    const gl = this.#gl, room = gl.createVertexArray(), buffer = gl.createBuffer()
    gl.bindVertexArray(room); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, changes ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW)
    for (let i = 0; i < wide / 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, wide * 4, i * 16) }
    return [room, buffer]
  }
  #build(): void {
    const gl = this.#gl
    this.#world = this.#program(WORLD_VS); this.#spot = this.#program(SPOT_VS)
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    const seeds = new Float32Array(TIERS * ACROSS * ROWS * 4); let n = 0
    for (let tier = 0; tier < TIERS; tier++) for (let j = 0; j < ROWS; j++) for (let i = 0; i < ACROSS; i++) { seeds[n++] = (i + 0.5 + (rnd() - 0.5) * 0.5) / ACROSS; seeds[n++] = (j + 0.5 + (rnd() - 0.5) * 0.5) / ROWS; seeds[n++] = rnd(); seeds[n++] = tier }
    this.#worldRoom = this.#room(seeds, 4)[0]
    const s = this.#spots; for (let i = 0; i < SPOTS; i++) { const o = i * F; s[o + 13] = 0.01; s[o + 16] = 1.2; s[o + 17] = rnd() }
    ;[this.#spotRoom, this.#spotBuffer] = this.#room(s, F, true); [this.#shotRoom, this.#shotBuffer] = this.#room(this.#shots, F, true)
    if (this.#logo.length) this.logo(this.#logo)
  }
  #logo: Dot[] = []
  /** The logo as dots in a square from 0 to 1. In the swarm it is what some of the sparks fly together to. */
  logo(dots: Dot[]): void {
    this.#logo = dots
    const count = Math.min(2_000, dots.length), d = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) { const [x, y, k] = dots[Math.floor(i * dots.length / count)]!; d.set([x - 0.5, 0.5 - y, k, rnd()], i * 4) }
    this.#logoCount = count; this.#logoRoom = this.#room(d, 4)[0]
  }
  readonly #size = (): void => {
    const c = this.#canvas; this.#px = Math.min(1.5, devicePixelRatio || 1); this.#w = c.clientWidth || innerWidth; this.#h = c.clientHeight || innerHeight
    c.width = Math.round(this.#w * this.#px); c.height = Math.round(this.#h * this.#px); this.stir(300)
  }

  set(state: SparksState): void {
    const first = this.#state.world !== state.world
    this.#state = state; state.inks.forEach((h, i) => this.#inks.set(hexRgb(h), i * 3)); this.#ground = hexRgb(state.ground); this.#cover = this.#ground[0] + this.#ground[1] + this.#ground[2] > 1.5 ? 1 : 0.7
    // What is far away has the neighbour of the colour, so the logo stands out.
    this.#tides.set(turned(state.inks[0], -62, state.ground)); this.#tides.set(turned(state.inks[2], 0, state.ground), 3)
    if (first) { this.#power = 0; this.#rise = 0; this.#up = false; this.#turnAt = this.#now() + 0.7 }
    this.stir(1_500)
  }
  /** `busy`: how hard it works, 0 to 1. `heart`: where the start page has its logo. */
  mood(busy: number, at: At, heart: { x: number; y: number } | null): void { if (at !== this.#at_) { this.#up = false; this.#turnAt = this.#now() + 0.9 } this.#moodWant = busy; this.#at_ = at; this.#dimWant = at === 'start' ? 1 : at === 'chat' ? 0.85 : 0.28; this.#heartWant = heart; this.stir(busy ? 600 : 1_800) }
  /** Where words stand. The background is darker behind them, and the figures in front of it are not. `strong`: how much darker, 0 to 1. */
  lane(at: Box | null, strong = 0.55): void { this.#shadeWant = at ? strong : 0; if (at) { this.#laneWant = [at.x + at.w / 2, at.y + at.h / 2, at.w / 2, at.h / 2]; if (this.#shade < 0.05) this.#lane = [...this.#laneWant] } this.stir(600) }
  /** Something happened: a jolt goes through it all. The swarm takes fright, and flies together to the logo if that isn't there. */
  jolt(strength = 1, gather = true): void { this.#beat = Math.max(this.#beat, strength); if (gather) this.#asked = true; this.stir(1_800) }
  /** One key was pressed: a small shiver. */
  tap(): void { this.#beat = Math.max(this.#beat, 0.14); this.stir(500) }

  /** The place of the figure in the page. It is asked anew for each picture, so the figure goes along when the page scrolls. */
  place(where: (() => Box | null) | null): void { this.#place = where; if (!where) this.#progWant = 0; this.stir(900) }
  progress(part: number): void { this.#progWant = clamp(part); this.stir(700) }
  hard(how: number): void { this.#hard = clamp(how) }
  get #here(): Box | null { return this.#place?.() ?? null }

  /** Where every spark is right now becomes where it starts from. The same sums as on the chip, without the small trembling. */
  #settle(): void {
    const d = this.#spots, t = this.#now(), since = t - this.#at, { x: mx, y: my } = this.#mid, { x: sx, y: sy } = this.#shift
    for (let i = 0; i < SPOTS; i++) {
      const o = i * F, q = clamp((t - d[o + 12]!) / d[o + 13]!), e = q < 0.5 ? 4 * q ** 3 : 1 - (-2 * q + 2) ** 3 / 2, arc = Math.sin(e * Math.PI), r = d[o + 17]!
      let x = d[o + 2]!, y = d[o + 3]!
      if (this.#fx === 1 && d[o + 18]! > 0.5) { const g = since * (1.5 + this.#hard * 2.4), a = x - mx, b = y - my; x = mx + a * Math.cos(g) - b * Math.sin(g); y = my + a * Math.sin(g) + b * Math.cos(g) }
      else if (this.#fx === 4) { const m0 = clamp((this.#prog * 1.08 - d[o + 19]!) / 0.07), m = m0 * m0 * (3 - 2 * m0), g = r * Math.PI * 2 + since * 0.9, R = Math.max(this.#ext.x, this.#ext.y) * (1.06 + 0.14 * (d[o + 18]! - 0.5)), a = mx + Math.cos(g) * R, b = my + Math.sin(g) * R; x = a + (x - a) * m; y = b + (y - b) * m }
      else if (this.#fx === 9) { const m0 = clamp((this.#prog * 1.12 - d[o + 19]! + 0.05) / 0.1), m = m0 * m0 * (3 - 2 * m0), low = my + this.#ext.y - 3 - d[o + 18]! * 16; y = low + (y - low) * m }
      d[o] = d[o]! + (x - d[o]!) * e + d[o + 14]! * arc + sx; d[o + 1] = d[o + 1]! + (y - d[o + 1]!) * e - d[o + 15]! * arc + sy
      for (let j = 4; j < 8; j++) d[o + j] = d[o + j]! + (d[o + j + 4]! - d[o + j]!) * e
    }
    this.#shift = { x: 0, y: 0 }
  }
  /** Everything goes to these dots, which stand where the page is right now. What is more than wanted goes out where it is. */
  go(dots: Dot[], { fx = 0, box, count = 700, long = 1, wait = 0.25, lift = 1, from, size = 1, fade = 1, order }: Going): void {
    if (!this.ok || !dots.length) return
    this.#settle()
    const d = this.#spots, t = this.#now(), pool = dots.slice()
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j]!, pool[i]!] }
    const n = Math.min(SPOTS, count), want = Array.from({ length: n }, (_, i) => pool[i % pool.length]!).sort((a, b) => a[0] - b[0] + (a[1] - b[1]) * 0.25), ids = Array.from({ length: SPOTS }, (_, i) => i)
    if (from?.length) for (let i = 0; i < n; i++) { const [x, y] = from[Math.floor(i * from.length / n)]!, o = i * F; d[o] = x; d[o + 1] = y; d.set(this.#inks.subarray(3, 6), o + 4); d[o + 7] = 1 }
    else {
      ids.sort((a, b) => d[b * F + 7]! - d[a * F + 7]! || rnd() - 0.5)
      // Nothing was lit: they rise from below the place instead of flying in from a corner.
      for (const id of ids.slice(0, n)) { const o = id * F; if (d[o + 7]! < 0.05) { d[o] = box.x + rnd() * box.w; d[o + 1] = box.y + box.h * (1 + rnd() * 0.7) } }
    }
    const used = ids.slice(0, n).sort((a, b) => d[a * F]! - d[b * F]! + (d[a * F + 1]! - d[b * F + 1]!) * 0.25), air = Math.min(1, box.w / 200) * lift
    used.forEach((id, k) => {
      const o = id * F, [x, y, ink, part = 0, turn = 0] = want[k]!, r = d[o + 17]!
      d[o + 2] = x; d[o + 3] = y; d.set(this.#inks.subarray(ink * 3, ink * 3 + 3), o + 8); d[o + 11] = fade
      d[o + 12] = t + (order ? order(x, y) : rnd() * wait); d[o + 13] = this.#still ? 0.01 : (0.75 + r * 0.5) * long; d[o + 14] = (r - 0.5) * 120 * air; d[o + 15] = (30 + r * 90) * air
      d[o + 16] = (1 + (r * 7.3 % 1) ** 2 * 1.5) * size; d[o + 18] = part; d[o + 19] = turn
    })
    for (const id of ids.slice(n)) { const o = id * F, r = d[o + 17]!; if (d[o + 7]! < 0.02) { d[o + 11] = 0; continue } d[o + 2] = d[o]! + (r - 0.5) * 60; d[o + 3] = d[o + 1]! - 20 - r * 50; d.set(this.#inks.subarray(6, 9), o + 8); d[o + 11] = 0; d[o + 12] = t + r * 0.2; d[o + 13] = 0.4 + r * 0.5; d[o + 14] = d[o + 15] = d[o + 18] = d[o + 19] = 0 }
    this.#fx = fx; this.#at = t; this.#mid = { x: box.x + box.w / 2, y: box.y + box.h / 2 }; this.#ext = { x: box.w / 2, y: box.h / 2 }; this.#shift = { x: 0, y: 0 }; if (fx === 4 || fx === 9) this.#prog = Math.min(this.#prog, this.#progWant)
    const gl = this.#gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.#spotBuffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d); this.stir(1_600 * long + wait * 1_000)
  }
  /** A few sparks fly off, such as from the end of a line that is being written. */
  spit(x: number, y: number, n = 1, { speed = 46, spread = 0.7, dir = -Math.PI / 2, long = 0.7, ink = 2 } = {}): void {
    if (!this.ok || this.#still || !this.#state.lively) return
    const d = this.#shots, t = this.#now()
    for (let i = 0; i < n; i++) { const o = this.#shot++ % SHOTS * F, a = dir + (rnd() - 0.5) * 2 * spread, v = speed * (0.3 + rnd()); d[o] = x; d[o + 1] = y; d[o + 2] = Math.cos(a) * v; d[o + 3] = Math.sin(a) * v; d.set(this.#inks.subarray(ink * 3, ink * 3 + 3), o + 8); d[o + 12] = t; d[o + 13] = long * (0.5 + rnd()); d[o + 16] = 1 + rnd() * 1.4; d[o + 17] = rnd() }
    const gl = this.#gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.#shotBuffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d); this.stir(long * 1_500)
  }

  #now(): number { return performance.now() / 1_000 }
  /** Something moves for the next while, so it is drawn as often as it can be seen. Otherwise half as often, and not at all once it rests. */
  stir(ms: number): void { this.#busy = Math.max(this.#busy, performance.now() + ms); this.#wake() }
  #wake(): void { if (!this.#frame && this.ok) this.#frame = requestAnimationFrame(this.#draw) }
  /** The logo in the swarm: some of the sparks fly together, stay for a while, and scatter again, which startles the others. */
  #gathers(t: number, dt: number): void {
    const works = this.#moodWant > 0.3, start = this.#at_ === 'start', free = this.#lane[0] + this.#lane[2], room = this.#w - free
    if (!this.#up && t > this.#turnAt && this.#rise < 0.02 && (start || ((works || this.#asked) && this.#at_ === 'chat' && room > 150))) {
      // On the start page it has the place of the logo there. In a chat it keeps beside the words, and is small.
      const px = start ? Math.min(250, this.#h * 0.29) : Math.min(125, room - 30), p = start ? this.#heartWant ?? { x: this.#w / 2, y: this.#h * 0.32 } : { x: free + room / 2, y: this.#h * (0.3 + rnd() * 0.3) }
      this.#crest = [p.x, p.y, px, (rnd() - 0.5) * 0.08]; this.#up = true; this.#turnAt = t + (start ? 17 + rnd() * 6 : 6 + rnd() * 3)
    } else if (this.#up && (t > this.#turnAt || this.#at_ === 'page')) { this.#up = false; this.#turnAt = t + (start ? 5 : 6) + rnd() * 3; this.#beat = Math.max(this.#beat, start ? 0.7 : 0.35) }
    // The window changed its size, or the page its order.
    if (this.#up && start && this.#heartWant) { this.#crest[0] += (this.#heartWant.x - this.#crest[0]) * Math.min(1, dt * 6); this.#crest[1] += (this.#heartWant.y - this.#crest[1]) * Math.min(1, dt * 6) }
    this.#asked = false
    const step = clamp((this.#up ? 1 : 0) - this.#rise, -dt / 1.5, dt / 2.1); this.#rise += step
    if (step) this.stir(200)
  }

  readonly #draw = (): void => {
    this.#frame = 0
    const at = performance.now(), calm = at > this.#busy, { world, lively } = this.#state
    const rests = document.hidden || this.#gone || (this.#power > 0.99 && calm && (!document.hasFocus() || this.#still || at - this.#touched > QUIET || !world))
    if (rests) return
    this.#frame = requestAnimationFrame(this.#draw)
    if (at - this.#last < (calm ? 31 : 15)) return
    const gl = this.#gl, t = this.#now(), dt = Math.min(0.1, (at - this.#last) / 1_000), ease = (k: number): number => 1 - Math.exp(-dt * k)
    this.#last = at
    this.#mood += (this.#moodWant - this.#mood) * ease(2); this.#beat *= Math.exp(-dt * 1.5); this.#dim += (this.#dimWant - this.#dim) * ease(2.5); this.#shade += (this.#shadeWant - this.#shade) * ease(2.5); for (let i = 0; i < 4; i++) this.#lane[i]! += (this.#laneWant[i]! - this.#lane[i]!) * ease(7); this.#power += (1.02 - this.#power) * ease(1.8); this.#prog += (this.#progWant - this.#prog) * ease(5)
    this.#mouse[2] += ((this.#over ? 1 : 0) - this.#mouse[2]) * ease(8); this.#spin += dt * (0.05 + this.#mood * 0.22 + this.#beat * 0.1)
    const heart = this.#heartWant ?? { x: this.#w * 0.7, y: this.#h * 0.4 }; if (!this.#heart.x) this.#heart = { ...heart, r: 1 }; this.#heart.x += (heart.x - this.#heart.x) * ease(2.2); this.#heart.y += (heart.y - this.#heart.y) * ease(2.2); this.#heart.r = Math.min(this.#w * 0.46, this.#h * 0.8)
    this.#fly += dt * (1 + this.#mood * 0.8 + this.#beat * 1.7)
    if (world === 'swarm' && lively && !this.#still) this.#gathers(t, dt); else this.#rise = 0
    gl.viewport(0, 0, this.#canvas.width, this.#canvas.height); gl.clearColor(...this.#ground, 1); gl.clear(gl.COLOR_BUFFER_BIT)
    if (world) {
      const which = WORLDS.indexOf(world), { is, u } = this.#world, swarm = world === 'swarm', n = TIERS * ACROSS * ROWS
      gl.useProgram(is); gl.uniform2f(u['res']!, this.#w, this.#h); gl.uniform1f(u['px']!, this.#px); gl.uniform1f(u['t']!, t); gl.uniform1f(u['mood']!, this.#mood); gl.uniform1f(u['beat']!, this.#beat); gl.uniform1i(u['world']!, which); gl.uniform1f(u['spin']!, this.#spin)
      gl.uniform3fv(u['inks']!, this.#inks); gl.uniform1f(u['power']!, this.#state.power * this.#dim * Math.min(1, this.#power)); gl.uniform1f(u['cover']!, this.#cover); gl.uniform4f(u['lane']!, ...this.#lane); gl.uniform1f(u['shade']!, this.#shade); gl.uniform4fv(u['mouse']!, this.#mouse)
      gl.uniform4f(u['heart']!, this.#heart.x, this.#heart.y, this.#heart.r, /* The logo stands in its middle, so there it is dark. */ lively && this.#heartWant ? 1 : 0)
      gl.uniform1i(u['extra']!, 0); if (swarm) { gl.uniform1f(u['wide']!, this.#w / this.#h / 2); gl.uniform4f(u['crest']!, ...this.#crest); gl.uniform1f(u['rise']!, this.#rise); gl.uniform1f(u['fly']!, this.#fly); gl.uniform3fv(u['tides']!, this.#tides) }
      for (const halo of [[0.045, 0.055, 0.05, 0.085][which]!, 0]) {
        gl.uniform1f(u['halo']!, halo); gl.bindVertexArray(this.#worldRoom); gl.drawArrays(gl.POINTS, 0, n)
        if (swarm && this.#logoCount) { gl.uniform1i(u['extra']!, 1); gl.bindVertexArray(this.#logoRoom); gl.drawArrays(gl.POINTS, 0, this.#logoCount); gl.uniform1i(u['extra']!, 0) }
      }
    }
    if (lively) this.#figure(t, ease)
    this.drawn++; this.cost += (performance.now() - at - this.cost) * 0.06
  }
  #figure(t: number, ease: (k: number) => number): void {
    const here = this.#here, gl = this.#gl, { is, u } = this.#spot
    if (here) { this.#shift.x = here.x + here.w / 2 - this.#mid.x; this.#shift.y = here.y + here.h / 2 - this.#mid.y }
    // Scrolled out below the head of the chat or the message box, it is not to be seen.
    this.#show += ((here && here.y > 40 && here.y + here.h < this.#h - 20 ? 1 : 0) - this.#show) * ease(10)
    if (this.#show < 0.01 && t - this.#at > 1.4) return
    gl.useProgram(is); gl.uniform2f(u['res']!, this.#w, this.#h); gl.uniform1f(u['px']!, this.#px); gl.uniform1f(u['t']!, t); gl.uniform2f(u['mid']!, this.#mid.x, this.#mid.y); gl.uniform2f(u['ext']!, this.#ext.x, this.#ext.y); gl.uniform2f(u['shift']!, this.#shift.x, this.#shift.y)
    gl.uniform1f(u['cover']!, this.#cover); gl.uniform1f(u['prog']!, this.#prog); gl.uniform1f(u['since']!, t - this.#at); gl.uniform1f(u['hard']!, this.#hard); gl.uniform4fv(u['mouse']!, this.#mouse); gl.uniform1i(u['fx']!, this.#fx); gl.uniform1f(u['show']!, here ? this.#show : Math.max(this.#show, clamp(1.4 - (t - this.#at))))
    gl.uniform1i(u['kind']!, 0); gl.bindVertexArray(this.#spotRoom); gl.drawArrays(gl.POINTS, 0, SPOTS)
    gl.uniform1f(u['show']!, 1); gl.uniform1i(u['kind']!, 1); gl.bindVertexArray(this.#shotRoom); gl.drawArrays(gl.POINTS, 0, SHOTS)
  }
  close(): void {
    cancelAnimationFrame(this.#frame); this.#gone = true
    this.#canvas.removeEventListener('webglcontextlost', this.#lost); this.#canvas.removeEventListener('webglcontextrestored', this.#back)
    removeEventListener('resize', this.#size); removeEventListener('pointermove', this.#moved); removeEventListener('keydown', this.#touch); removeEventListener('pointerdown', this.#pressed); document.removeEventListener('pointerleave', this.#left)
    if (this.ok) this.#gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
