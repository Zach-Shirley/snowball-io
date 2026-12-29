import { World, W, N, CELL, SINK, COLORS, FINDS, FIND_R, radiusOf, type Ball } from './world';
import { HATS } from './meta';

const clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;
interface Part { x: number; y: number; vx: number; vy: number; r: number; c: string; t: number; life: number; g: number }
interface Ring { x: number; y: number; r: number; c: string; t: number; w: number }
interface Text { x: number; y: number; s: string; c: string; t: number }
interface Roll { m: number[] } // each ball's spin, as a 3x3 rotation

// speckles on the snowball's surface, so you can see it roll
// what's stuck in the snow: kind 0 grit, 1 a white clump, 2 a twig; spread evenly over the sphere
const SPECK: [number, number, number, number][] = [];
for (let i = 0; i < 16; i++) { const z = 1 - 2 * (i + 0.5) / 16, r = Math.sqrt(1 - z * z), a = i * 2.39996; SPECK.push([Math.cos(a) * r, Math.sin(a) * r, z, i % 3 === 1 ? 1 : i % 7 === 3 ? 2 : 0]); }
// a band of packed snow round the ball (a great circle), so the roll reads at a glance
const SEAM: [number, number, number][] = Array.from({ length: 28 }, (_, i) => { const a = i / 28 * 6.2832; return [Math.cos(a), Math.sin(a) * 0.94, Math.sin(a) * 0.34]; });

const T = N * 2; // the snow texture is twice the grid, with crisp tone bands
// a fixed sparkle per texel, so fresh snow glitters a little and the bands get a natural edge
const GRAIN = new Float32Array(T * T); { let h = 7; for (let i = 0; i < T * T; i++) { h = (h * 1103515245 + 12345) >>> 0; GRAIN[i] = ((h >>> 16) & 1023) / 1023 - 0.5; } }
const band = (s: number, at: number) => { const x = (s - at) / 0.05 + 0.5; return x <= 0 ? 0 : x >= 1 ? 1 : x; };
const canvas = (w: number, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

function ballSprite() {
  const S = 128, c = canvas(S), g = c.getContext('2d')!, m = S / 2, R = m - 3;
  const body = g.createRadialGradient(m - R * 0.35, m - R * 0.4, R * 0.1, m, m, R);
  body.addColorStop(0, '#ffffff'); body.addColorStop(0.55, '#f1f6fb'); body.addColorStop(0.85, '#cddcec'); body.addColorStop(1, '#a9bfd6');
  g.fillStyle = body; g.beginPath(); g.arc(m, m, R, 0, 7); g.fill();
  g.strokeStyle = 'rgba(70,100,140,.55)'; g.lineWidth = 3; g.stroke();
  g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.ellipse(m - R * 0.38, m - R * 0.45, R * 0.2, R * 0.11, -0.6, 0, 7); g.fill();
  return c;
}

/** where each find sits on the ball */
const STICK = [[0.7, 0.1, 0.71], [-0.75, 0.3, 0.59], [0.1, -0.9, -0.42], [-0.2, 0.75, -0.63]];
export class Renderer {
  ctx: CanvasRenderingContext2D; w = 0; h = 0; dpr = 1;
  cam = { x: W / 2, y: W / 2, z: 0.4 }; shake = 0; punch = 0;
  private ice = canvas(T, T); private ig = this.ice.getContext('2d')!; private img: ImageData; private chunkPaths = new WeakMap<object, Path2D>(); private pad = new Float32Array((N + 2) * (N + 2));
  // the coastline is a vector outline traced with marching squares, rebuilt only when it changes
  private coast = new Path2D(); private shape = 0; private field = new Float32Array(N * N);
  private ball = ballSprite();
  private parts: Part[] = []; private rings: Ring[] = []; private texts: Text[] = []; private rolls = new Map<number, Roll>();
  private flakes: [number, number, number, number][] = [];
  private iceT = 0;
  stats = { balls: 0 };

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.img = this.ig.createImageData(T, T);
    for (let i = 0; i < 46; i++) this.flakes.push([Math.random(), Math.random(), 0.6 + Math.random() * 1.8, Math.random() * 6]);
    this.resize(); addEventListener('resize', () => this.resize());
  }
  resize() {
    this.w = innerWidth; this.h = innerHeight; this.dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
  }
  reset() { this.parts = []; this.rings = []; this.texts = []; this.rolls.clear(); this.punch = 0; }
  private zoomFor(r: number) { const s = Math.min(this.w, this.h); return s / ((s < 560 ? 560 : 700) + r * 5); }
  frame(x: number, y: number, r: number) { this.cam.z = this.zoomFor(r); this.cam.x = x; this.cam.y = y; }
  toWorld(x: number, y: number) { return { x: this.cam.x + (x - this.w / 2) / this.cam.z, y: this.cam.y + (y - this.h / 2) / this.cam.z }; }

  puff(x: number, y: number, n: number, speed: number, size: number, c = '#ffffff', grav = 0) {
    if (this.parts.length > 300) return;
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = speed * (0.3 + Math.random()); this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: size * (0.5 + Math.random()), c, t: 0, life: 0.45 + Math.random() * 0.45, g: grav }); }
  }
  ring(x: number, y: number, r: number, c: string, w = 0.18, delay = 0) { this.rings.push({ x, y, r, c, t: -delay, w }); }
  /** a ball goes into the sea: ripples, a crown of droplets thrown up, and foam */
  splash(x: number, y: number, r: number) {
    for (let i = 0; i < 3; i++) this.ring(x, y, r * (1 + i * 0.35), i ? '#9fd4f2' : '#e9f8ff', 0.3 - i * 0.07, i * 0.18);
    if (this.parts.length > 260) return;
    const n = Math.min(26, 10 + r / 6);
    for (let i = 0; i < n; i++) { const a = i / n * 6.283 + Math.random() * 0.3, s = (120 + r * 2.2) * (0.6 + Math.random() * 0.6);
      this.parts.push({ x: x + Math.cos(a) * r * 0.7, y: y + Math.sin(a) * r * 0.7, vx: Math.cos(a) * s, vy: Math.sin(a) * s - (180 + r * 3), r: 3 + r * 0.07 * Math.random() + 2, c: i % 3 ? '#cdeeff' : '#ffffff', t: 0, life: 0.75 + Math.random() * 0.4, g: 900 + r * 6 }); }
    this.puff(x, y, 8, 80, r * 0.25, 'rgba(240,250,255,.9)');
  }
  text(x: number, y: number, s: string, c = '#fff') { if (this.texts.length < 20) this.texts.push({ x, y, s, c, t: 0 }); }

  /** repaint the floe texture: snow depth upsampled 2x (fixed bilinear weights), then cut into three crisp tones */
  private paintIce(world: World, t: number) {
    const d = this.img.data, blink = Math.sin(t * 18) > 0, ice = world.ice, snow = world.snow, P = N + 2, S = this.pad;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i; S[(j + 1) * P + i + 1] = ice[k] ? Math.min(1, snow[k]) : 0.25; }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      if (!ice[k]) { for (let b = 0; b < 2; b++) { const p = ((2 * j + b) * T + 2 * i) * 4; d[p + 3] = 0; d[p + 7] = 0; } continue; }
      const c = (j + 1) * P + i + 1, m = S[c] * 0.5625;
      const cr = world.crack[k], sk = world.sink[k];
      let q = 1, qb = 1;
      if (cr > 0) { q = blink && cr < 1.2 ? 0.75 : 0.88; qb = q + 0.06; }
      if (sk > 0) { const z = 0.82 + 0.18 * (sk / 1.1); q *= z; qb *= z; }
      for (let b = 0; b < 2; b++) {
        const dy = b ? P : -P;
        for (let a = 0; a < 2; a++) {
          const dx = a ? 1 : -1, u = 2 * i + a, v = 2 * j + b, gi = v * T + u, gr = GRAIN[gi];
          const s = m + (S[c + dx] + S[c + dy]) * 0.1875 + S[c + dx + dy] * 0.0625 + gr * 0.07;
          const ta = band(s, 0.28), tb = band(s, 0.62), p = gi * 4;
          let r = 152 + 56 * ta + 46 * tb, g = 199 + 32 * ta + 23 * tb, bl = 232 + 14 * ta + 9 * tb;
          if (tb > 0.5 && gr > 0.47) r = g = bl = 255; // glints
          d[p] = r * q; d[p + 1] = g * q; d[p + 2] = bl * qb; d[p + 3] = 255;
        }
      }
    }
    this.ig.putImageData(this.img, 0, 0);
  }
  /** trace a set of cells as polygons between cell centres (marching squares on a softened field), so edges are smooth at any zoom */
  private trace(on: (k: number) => boolean, i0 = 0, j0 = 0, i1 = N - 1, j1 = N - 1) {
    const P = new Path2D(), c = CELL, v = this.field;
    const lo = (q: number) => Math.max(0, q), hiI = (q: number) => Math.min(N - 1, q);
    for (let j = lo(j0 - 1); j <= hiI(j1 + 1); j++) for (let i = lo(i0 - 1); i <= hiI(i1 + 1); i++) {
      let s = 0, n = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b, w = a || b ? (a && b ? 0.5 : 1) : 2; n += w; if (x >= 0 && y >= 0 && x < N && y < N && on(y * N + x)) s += w; }
      v[j * N + i] = on(j * N + i) ? 0.5 + 0.5 * s / n : 0.49 * s / n;
    }
    const at = (i: number, j: number) => i >= i0 - 1 && j >= j0 - 1 && i <= i1 + 1 && j <= j1 + 1 && i >= 0 && j >= 0 && i < N && j < N ? v[j * N + i] : 0;
    const cut = (p: number, q: number) => (0.5 - p) / (q - p); // where the 0.5 line crosses an edge
    for (let j = j0 - 1; j <= j1; j++) {
      let run = -1;
      for (let i = i0 - 1; i <= i1 + 1; i++) {
        const A = at(i, j), B = at(i + 1, j), C = at(i + 1, j + 1), D = at(i, j + 1);
        const tl = A >= 0.5, tr = B >= 0.5, br = C >= 0.5, bl = D >= 0.5;
        const x = (i + 0.5) * c, y = (j + 0.5) * c;
        if (tl && tr && br && bl) { if (run < 0) run = i; continue; }
        if (run >= 0) { P.rect((run + 0.5) * c - 0.5, y - 0.5, (i - run) * c + 1, c + 1); run = -1; }
        if (!(tl || tr || br || bl)) continue;
        const pts: number[] = [];
        if (tl) pts.push(x, y); if (tl !== tr) pts.push(x + c * cut(A, B), y);
        if (tr) pts.push(x + c, y); if (tr !== br) pts.push(x + c, y + c * cut(B, C));
        if (br) pts.push(x + c, y + c); if (br !== bl) pts.push(x + c * (1 - cut(C, D)), y + c);
        if (bl) pts.push(x, y + c); if (bl !== tl) pts.push(x, y + c * (1 - cut(D, A)));
        P.moveTo(pts[0], pts[1]); for (let q = 2; q < pts.length; q += 2) P.lineTo(pts[q], pts[q + 1]); P.closePath();
      }
    }
    return P;
  }
  private outline(world: World) { const ice = world.ice, sink = world.sink; this.coast = this.trace(k => ice[k] === 1 && !(sink[k] > 0)); }
  private branchMap = new WeakMap<object, number[]>();
  /** short side cracks for a crack line: x, y, dx, dy per branch (render-only, so Math.random is fine) */
  private branches(k: { pts: number[] }) {
    let b = this.branchMap.get(k); if (b) return b; b = [];
    const p = k.pts; for (let q = 2; q < p.length - 2; q += 2) { if (Math.random() > 0.35) continue; const a = Math.atan2(p[q + 1] - p[q - 1], p[q] - p[q - 2]) + (Math.random() < 0.5 ? 1 : -1) * (0.6 + Math.random() * 0.6), l = 30 + Math.random() * 60; b.push(p[q], p[q + 1], Math.cos(a) * l, Math.sin(a) * l); }
    this.branchMap.set(k, b); return b;
  }
  private chunkPath(ch: { cells: number[] }) {
    let p = this.chunkPaths.get(ch); if (p) return p;
    const set = new Set(ch.cells); let i0 = N, j0 = N, i1 = 0, j1 = 0;
    for (const k of ch.cells) { const i = k % N, j = (k / N) | 0; if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; }
    p = this.trace(k => set.has(k), i0, j0, i1, j1); this.chunkPaths.set(ch, p); return p;
  }

  draw(world: World, me: Ball | null, focus: { x: number; y: number; r: number }, dt: number) {
    const { ctx: g, cam, w, h } = this, t = world.time;
    cam.z += (this.zoomFor(focus.r) - cam.z) * (1 - Math.exp(-dt * 2));
    const k = 1 - Math.exp(-dt * 6);
    cam.x += (focus.x - cam.x) * k; cam.y += (focus.y - cam.y) * k;
    this.punch = Math.max(0, this.punch - dt * 4); const z = cam.z * (1 + this.punch * 0.04);
    this.shake = Math.max(0, this.shake - dt * 30);
    const sx = (Math.random() - 0.5) * this.shake, sy = (Math.random() - 0.5) * this.shake;
    const L = w / 2 - cam.x * z + sx, T = h / 2 - cam.y * z + sy;

    // ---- sea
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const sea = g.createLinearGradient(0, 0, 0, h); sea.addColorStop(0, '#0f3b5c'); sea.addColorStop(1, '#0a2a45');
    g.fillStyle = sea; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(160,210,240,.10)'; g.lineWidth = 2; g.beginPath();
    const st = 70 * z;
    if (st > 10) for (let y = ((T % st) + st) % st - st; y < h + st; y += st) for (let x = ((L % (st * 3)) + st * 3) % (st * 3) - st * 3; x < w; x += st * 3) {
      const o = Math.sin(t * 1.3 + x * 0.01 + y * 0.03) * st * 0.3; g.moveTo(x + o, y); g.quadraticCurveTo(x + o + st * 0.5, y - st * 0.18, x + o + st, y);
    }
    g.stroke();

    // ---- the floe: a cliff edge, then the ice and snow
    this.iceT -= dt;
    if (world.shape !== this.shape) { this.shape = world.shape; this.outline(world); this.iceT = 0; }
    if (this.iceT <= 0) { this.paintIce(world, t); world.dirty = false; this.iceT = 0.12; }
    g.setTransform(z * this.dpr, 0, 0, z * this.dpr, L * this.dpr, T * this.dpr);
    g.imageSmoothingEnabled = true;
    const hw = w / 2 / z, hh = h / 2 / z, x0 = cam.x - hw, x1 = cam.x + hw, y0 = cam.y - hh, y1 = cam.y + hh;
    const on = (x: number, y: number, r: number) => x + r > x0 && x - r < x1 && y + r > y0 && y - r < y1;
    for (const ch of world.chunks) { // broken-off pieces drift away, tip up and go under
      const P = this.chunkPath(ch), q = 1 - ch.t / SINK, gone = SINK - ch.t, tilt = q * q;
      const ang = Math.atan2(ch.dy, ch.dx);
      g.save(); g.translate(ch.x + ch.dx * gone, ch.y + ch.dy * gone); g.rotate(ang); g.scale(1 - 0.35 * tilt, 1); g.rotate(-ang + 0.12 * tilt); g.translate(-ch.x, -ch.y);
      g.globalAlpha = 1 - 0.6 * tilt;
      g.translate(0, 16 - 10 * tilt); g.fillStyle = '#2f5d88'; g.fill(P); g.translate(0, -16 + 10 * tilt);
      g.clip(P); g.drawImage(this.ice, 0, 0, W, W); g.fillStyle = `rgba(15,59,92,${0.4 * tilt})`; g.fill(P);
      g.restore();
      if (q < 0.5 && on(ch.x, ch.y, 400)) { g.strokeStyle = `rgba(207,239,255,${0.5 - q})`; g.lineWidth = 6; g.beginPath(); g.ellipse(ch.x + ch.dx * gone, ch.y + ch.dy * gone, 120 + q * 400, 80 + q * 260, ang, 0, 7); g.stroke(); }
    }
    g.translate(0, 16); g.fillStyle = '#2f5d88'; g.fill(this.coast); g.translate(0, -16);
    g.save(); g.clip(this.coast); g.drawImage(this.ice, 0, 0, W, W);
    // cracks: a dark jagged line that flashes as it is about to open
    if (world.cracks.length) {
      g.lineJoin = 'miter'; g.lineCap = 'butt';
      for (const k of world.cracks) {
        const p = k.pts, open = k.t <= 0, urgent = k.t < 1.2, flash = urgent && Math.sin(t * 22) > 0, grow = 1 + 1.6 * (1 - Math.max(0, k.t) / 2.6);
        const line = () => { g.beginPath(); g.moveTo(p[0], p[1]); for (let q = 2; q < p.length; q += 2) g.lineTo(p[q], p[q + 1]); };
        const core = open ? 30 : Math.max(6, 2.2 / z) * grow;
        if (!open) {
          // hairline branches split off the main crack and lengthen as it gets ready to go
          const br = this.branches(k), f = Math.min(1, (1 - k.t / 2.6) * 1.6);
          g.strokeStyle = 'rgba(29,79,122,.75)'; g.lineWidth = Math.max(2.5, 1 / z); g.beginPath();
          for (let q = 0; q < br.length; q += 4) { g.moveTo(br[q], br[q + 1]); g.lineTo(br[q] + br[q + 2] * f, br[q + 1] + br[q + 3] * f); }
          g.stroke();
          line(); g.strokeStyle = flash ? '#ffffff' : 'rgba(255,255,255,.75)'; g.lineWidth = core + Math.max(8, 3 / z); g.stroke(); // bright broken edge
        }
        g.translate(0, open ? 0 : core * 0.35); line(); g.strokeStyle = open ? '#0f3b5c' : 'rgba(10,40,70,.5)'; g.lineWidth = core; g.stroke(); g.translate(0, open ? 0 : -core * 0.35); // depth
        if (!open) { line(); g.strokeStyle = flash ? '#e8413c' : '#1d4f7a'; g.lineWidth = core * 0.7; g.stroke(); }
        else { line(); g.strokeStyle = 'rgba(207,239,255,.5)'; g.lineWidth = 34; g.setLineDash([10, 26]); g.stroke(); g.setLineDash([]); line(); g.strokeStyle = '#0f3b5c'; g.lineWidth = 28; g.stroke(); } // foam on the open water
      }
    }
    g.restore();


    // ---- things frozen in the ice
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    for (const f of world.finds) {
      if (!on(f.x, f.y, 90)) continue;
      const have = me?.stuck[f.kind], s = Math.max(FIND_R * 2, 30 / z) * Math.min(1, (t - f.born) * 3 + 0.2);
      g.globalAlpha = have ? 0.5 : 1;
      g.fillStyle = 'rgba(120,175,220,.55)'; g.beginPath(); g.ellipse(f.x, f.y + s * 0.12, s * 0.78, s * 0.66, 0, 0, 7); g.fill();
      if (!have) { g.strokeStyle = '#ffb52e'; g.lineWidth = 3.5 / z; g.beginPath(); g.ellipse(f.x, f.y + s * 0.12, s * (0.84 + 0.07 * Math.sin(t * 4)), s * (0.72 + 0.07 * Math.sin(t * 4)), 0, 0, 7); g.stroke(); }
      g.drawImage(this.icon(f.kind), f.x - s / 2, f.y - s / 2, s, s);
      this.label(FINDS[f.kind].name, f.x, f.y + s * 0.8 + 12 / z, 14 / z);
      g.globalAlpha = 1;
    }

    // ---- snowballs, small first so big ones sit on top
    const list = world.balls.filter(b => b.alive && on(b.x, b.y, radiusOf(b.m) + 60)).sort((a, b) => a.m - b.m);
    const top = world.board[0];
    for (const b of list) this.drawBall(b, me, b === top && top.m > 40, dt, t);
    this.stats.balls = list.length;

    // ---- effects
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const s = this.rings[i]; s.t += dt / 0.6; if (s.t >= 1) { this.rings.splice(i, 1); continue; } if (s.t < 0) continue;
      g.globalAlpha = (1 - s.t) * 0.8; g.strokeStyle = s.c; g.lineWidth = s.r * s.w * (1 - s.t); g.beginPath(); g.arc(s.x, s.y, s.r * (1 + s.t * 1.4), 0, 7); g.stroke(); g.globalAlpha = 1;
    }
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i]; p.t += dt / p.life; if (p.t >= 1) { this.parts[i] = this.parts[this.parts.length - 1]; this.parts.pop(); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - dt * 3; p.vy *= 1 - dt * 3; p.vy += p.g * dt;
      g.fillStyle = p.c; g.globalAlpha = 1 - p.t * 0.6; g.beginPath(); g.arc(p.x, p.y, p.r * (1 - p.t * 0.7), 0, 7); g.fill(); g.globalAlpha = 1;
    }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const x = this.texts[i]; x.t += dt; if (x.t > 1.2) { this.texts.splice(i, 1); continue; }
      g.globalAlpha = Math.min(1, (1.2 - x.t) * 3); this.label(x.s, x.x, x.y - x.t * 50 / z, 22 / z, x.c); g.globalAlpha = 1;
    }

    // ---- snowfall and edge arrows, in screen space
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = 'rgba(255,255,255,.75)';
    for (const f of this.flakes) {
      f[1] += dt * f[2] * 0.03; f[0] += Math.sin(t + f[3]) * dt * 0.006;
      if (f[1] > 1.02) { f[1] = -0.02; f[0] = Math.random(); }
      const X = ((f[0] * w - cam.x * z * 0.15 * f[2]) % w + w) % w, Y = ((f[1] * h - cam.y * z * 0.15 * f[2]) % h + h) % h;
      g.beginPath(); g.arc(X, Y, f[2], 0, 7); g.fill();
    }
    if (me && me.alive && me.falling <= 0) this.warnings(world, me);
  }

  private icons: HTMLCanvasElement[] = [];
  /** a find's picture, drawn once and reused */
  icon(k: number) {
    if (!this.icons[k]) { const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d')!; if (!FINDS[k].icon) { for (let q = 0; q < 8; q++) { g.strokeStyle = q % 2 ? '#fff' : '#e8413c'; g.lineWidth = 22; g.beginPath(); g.arc(48, 48, 28, q * 0.7854 - 0.39, q * 0.7854 + 0.4); g.stroke(); } g.strokeStyle = '#123049'; g.lineWidth = 4; for (const r of [17, 40]) { g.beginPath(); g.arc(48, 48, r, 0, 7); g.stroke(); } return this.icons[k] = c; } g.font = '76px system-ui, "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(FINDS[k].icon, 48, 52); this.icons[k] = c; }
    return this.icons[k];
  }
  /** finds stuck to a ball turn with it: the ones round the back are drawn first, so they peep out from behind */
  private stuckOn(b: Ball, m: number[], R: number, front: boolean) {
    for (let i = 0; i < STICK.length; i++) {
      if (!b.stuck[i]) continue;
      const v = STICK[i], x = m[0] * v[0] + m[1] * v[1] + m[2] * v[2], y = m[3] * v[0] + m[4] * v[1] + m[5] * v[2], z3 = m[6] * v[0] + m[7] * v[1] + m[8] * v[2];
      if ((z3 >= 0) !== front) continue;
      const s = R * (0.82 + 0.14 * z3), g = this.ctx;
      g.save(); g.translate(b.x + x * R * 1.02, b.y + y * R * 1.02); g.rotate(Math.atan2(y, x) + Math.PI / 2); g.drawImage(this.icon(i), -s / 2, -s / 2, s, s); g.restore();
    }
  }

  /** arrows at the rim for big balls close by, off screen */
  /** Showdown with few rivals left: point at every one of them, not only the dangerous ones */
  hunt = false;
  private warnings(world: World, me: Ball) {
    const { ctx: g, cam, w, h } = this, m = 22;
    const px = (me.x - cam.x) * cam.z + w / 2, py = (me.y - cam.y) * cam.z + h / 2;
    // the nearest find you haven't got, when none is in view
    let near1 = null as null | World['finds'][0], nd = 1500;
    for (const f of world.finds) { if (me.stuck[f.kind]) continue; const d = Math.hypot(f.x - me.x, f.y - me.y); if (d < nd) { nd = d; near1 = f; } }
    if (near1) {
      const dx = (near1.x - me.x) * cam.z, dy = (near1.y - me.y) * cam.z;
      if (Math.abs(dx) > w / 2 - 10 || Math.abs(dy) > h / 2 - 10) {
        const a = Math.atan2(dy, dx), q = Math.min(w, h) * 0.33, x = px + Math.cos(a) * q, y = py + Math.sin(a) * q;
        g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = '#ffb52e'; g.strokeStyle = '#123049'; g.lineWidth = 2.5; g.lineJoin = 'round'; g.beginPath(); g.moveTo(31, 0); g.lineTo(15, -12); g.lineTo(15, 12); g.closePath(); g.fill(); g.stroke(); g.restore();
        g.fillStyle = '#fff'; g.strokeStyle = '#123049'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, 17, 0, 7); g.fill(); g.stroke(); g.drawImage(this.icon(near1.kind), x - 13, y - 13, 26, 26);
      }
    }
    for (const b of world.balls) {
      const prey = b.m < me.m * 1.15;
      if (b === me || !b.alive || b.falling > 0 || (prey && !this.hunt)) continue;
      const X = (b.x - cam.x) * cam.z + w / 2, Y = (b.y - cam.y) * cam.z + h / 2;
      if (X > 0 && X < w && Y > 0 && Y < h) continue;
      const gap = Math.hypot(b.x - me.x, b.y - me.y) - radiusOf(b.m) - radiusOf(me.m), near = prey ? Math.max(0.35, 1 - gap / 1600) : 1 - gap / 650; if (near <= 0.05) continue;
      const dx = X - px, dy = Y - py, f = Math.min(dx > 0 ? (w - m - px) / dx : dx < 0 ? (m - px) / dx : 9, dy > 0 ? (h - m - py) / dy : dy < 0 ? (m - py) / dy : 9), u = 9 + near * 8;
      g.save(); g.translate(clamp(px + dx * f, m, w - m), clamp(py + dy * f, m, h - m)); g.rotate(Math.atan2(dy, dx)); g.globalAlpha = 0.5 + near * 0.5;
      g.fillStyle = prey ? '#ffd23f' : '#ff5a4e'; g.strokeStyle = prey ? '#123049' : '#fff'; g.lineWidth = 2.5; g.lineJoin = 'round'; g.beginPath(); g.moveTo(u, 0); g.lineTo(-u * 0.7, u); g.lineTo(-u * 0.25, 0); g.lineTo(-u * 0.7, -u); g.closePath(); g.stroke(); g.fill(); g.restore();
    }
  }

  private label(s: string, x: number, y: number, px: number, fill = '#fff') {
    const g = this.ctx; g.font = `800 ${px}px ui-rounded, 'Segoe UI', system-ui, sans-serif`; g.lineWidth = px * 0.22; g.strokeStyle = '#123049'; g.strokeText(s, x, y); g.fillStyle = fill; g.fillText(s, x, y);
  }

  private drawBall(b: Ball, me: Ball | null, crown: boolean, dt: number, t: number) {
    const g = this.ctx, z = this.cam.z, R0 = radiusOf(b.m), fall = b.falling > 0 ? b.falling / 0.8 : 1, R = R0 * (0.35 + 0.65 * fall), px = R * z;
    const vx = b.vx + b.ix, vy = b.vy + b.iy, sp = Math.hypot(vx, vy);
    // roll: rotate the surface about the axis at right angles to travel
    let roll = this.rolls.get(b.id); if (!roll) { roll = { m: [1, 0, 0, 0, 1, 0, 0, 0, 1] }; this.rolls.set(b.id, roll); }
    if (sp > 1 && dt > 0) {
      const ang = sp * dt / R0, ax = -vy / sp, ay = vx / sp, c = Math.cos(ang), s = Math.sin(ang), q = 1 - c;
      const r = [c + ax * ax * q, ax * ay * q, ay * s, ax * ay * q, c + ay * ay * q, -ax * s, -ay * s, ax * s, c], m = roll.m, o = new Array(9);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = r[i * 3] * m[j] + r[i * 3 + 1] * m[3 + j] + r[i * 3 + 2] * m[6 + j];
      roll.m = o;
    }
    // shadow on the ice
    g.fillStyle = b.falling > 0 ? 'rgba(10,40,70,.0)' : 'rgba(40,80,120,.28)'; g.beginPath(); g.ellipse(b.x + R * 0.18, b.y + R * 0.32, R * 0.95, R * 0.75, 0, 0, 7); g.fill();
    if (b === me && b.safe > 0) { g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 3 / z; g.setLineDash([8 / z, 6 / z]); g.beginPath(); g.arc(b.x, b.y, R + 9 / z, 0, 7); g.stroke(); g.setLineDash([]); }
    const danger = me && b !== me && b.m >= me.m * 1.15;
    if (danger && px > 6) { g.strokeStyle = 'rgba(255,90,78,.85)'; g.lineWidth = 2.6 / z; g.beginPath(); g.arc(b.x, b.y, R + 5 / z, 0, 7); g.stroke(); }
    g.globalAlpha = b.falling > 0 ? fall : 1;
    if (px > 5) this.stuckOn(b, roll.m, R, false);
    g.drawImage(this.ball, b.x - R, b.y - R, R * 2, R * 2);
    if (px > 5) { // the surface rolls: a packed seam, white clumps, grit and the odd twig
      const m = roll.m, X = (v: [number, number, number] | number[]) => m[0] * v[0] + m[1] * v[1] + m[2] * v[2], Y = (v: [number, number, number] | number[]) => m[3] * v[0] + m[4] * v[1] + m[5] * v[2], Z = (v: [number, number, number] | number[]) => m[6] * v[0] + m[7] * v[1] + m[8] * v[2];
      if (px > 9) { // seam: only the half facing us
        g.strokeStyle = 'rgba(150,185,215,.55)'; g.lineWidth = Math.max(1, R * 0.07); g.lineCap = 'round'; g.beginPath(); let pen = false;
        for (let i = 0; i <= SEAM.length; i++) { const v = SEAM[i % SEAM.length], z3 = Z(v); if (z3 < 0.05) { pen = false; continue; } const x = b.x + X(v) * R * 0.93, y = b.y + Y(v) * R * 0.93; if (pen) g.lineTo(x, y); else { g.moveTo(x, y); pen = true; } }
        g.stroke();
      }
      for (const v of SPECK) {
        const z3 = Z(v); if (z3 < 0.12) continue;
        const x = X(v), y = Y(v), cx = b.x + x * R * 0.85, cy = b.y + y * R * 0.85, rot = Math.atan2(y, x), fade = Math.min(1, z3 * 2.2);
        g.globalAlpha = fade * (b.falling > 0 ? fall : 1);
        if (v[3] === 1) { // clump: a white lump with a blue shadow underneath
          g.fillStyle = 'rgba(140,175,210,.6)'; g.beginPath(); g.ellipse(cx + R * 0.025, cy + R * 0.04, R * 0.13 * z3 + 0.6, R * 0.13 + 0.6, rot, 0, 7); g.fill();
          g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(cx, cy, R * 0.12 * z3 + 0.5, R * 0.12 + 0.5, rot, 0, 7); g.fill();
        } else if (v[3] === 2 && px > 12) { // twig
          g.strokeStyle = '#7a5434'; g.lineWidth = Math.max(1, R * 0.035); const tx = Math.cos(rot + 1.2) * R * 0.14, ty = Math.sin(rot + 1.2) * R * 0.14 * z3;
          g.beginPath(); g.moveTo(cx - tx, cy - ty); g.lineTo(cx + tx, cy + ty); g.stroke();
        } else { g.fillStyle = 'rgba(95,125,160,.6)'; g.beginPath(); g.ellipse(cx, cy, R * 0.05 * z3 + 0.5, R * 0.05 + 0.5, rot, 0, 7); g.fill(); }
      }
      g.globalAlpha = b.falling > 0 ? fall : 1;
    }
    if (px > 5) this.stuckOn(b, roll.m, R, true);
    if (b.falling > 0) { g.fillStyle = `rgba(15,59,92,${0.7 * (1 - fall)})`; g.beginPath(); g.arc(b.x, b.y, R, 0, 7); g.fill(); } // going under
    // face: coal eyes and a carrot nose that look where it's heading
    if (px > 9) {
      const fx = b.dx, fy = b.dy, ex = b.x + fx * R * 0.25, ey = b.y + fy * R * 0.25 - R * 0.12, scared = me && b !== me && me.m >= b.m * 1.15;
      g.fillStyle = '#1d2733';
      for (const s of [-1, 1]) { g.beginPath(); g.arc(ex + s * R * 0.24, ey, R * (scared ? 0.1 : 0.085), 0, 7); g.fill(); }
      if (scared) { g.fillStyle = '#fff'; for (const s of [-1, 1]) { g.beginPath(); g.arc(ex + s * R * 0.24 - R * 0.03, ey - R * 0.03, R * 0.03, 0, 7); g.fill(); } }
      g.fillStyle = '#f08a24'; g.strokeStyle = '#b95f10'; g.lineWidth = R * 0.025;
      const nx = ex + fx * R * 0.08, ny = ey + R * 0.18 + fy * R * 0.05, tipx = nx + fx * R * 0.42, tipy = ny + fy * R * 0.18 + R * 0.04;
      g.beginPath(); g.moveTo(nx - fy * R * 0.07, ny + fx * R * 0.05 - R * 0.04); g.lineTo(tipx, tipy); g.lineTo(nx + fy * R * 0.07, ny - fx * R * 0.05 + R * 0.04); g.closePath(); g.fill(); g.stroke();
      if (danger) { g.strokeStyle = '#1d2733'; g.lineWidth = R * 0.05; g.lineCap = 'round'; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(ex + s * R * 0.36, ey - R * 0.2); g.lineTo(ex + s * R * 0.12, ey - R * 0.11); g.stroke(); } }
    }
    // scarf: a band round the lower front, with a tail that flaps behind
    if (px > 7) {
      const c = COLORS[b.color], back = Math.atan2(-vy, -vx), flap = Math.sin(t * 9 + b.id) * 0.25;
      g.strokeStyle = c; g.lineWidth = R * 0.17; g.lineCap = 'round';
      g.beginPath(); g.ellipse(b.x, b.y + R * 0.5, R * 0.72, R * 0.2, 0, 0.15, Math.PI - 0.15); g.stroke();
      if (sp > 20) { const tx = b.x + Math.cos(back + flap) * R * 1.05, ty = b.y + R * 0.45 + Math.sin(back + flap) * R * 0.6; g.lineWidth = R * 0.14; g.beginPath(); g.moveTo(b.x + Math.cos(back) * R * 0.6, b.y + R * 0.55); g.quadraticCurveTo((b.x + tx) / 2, ty + R * 0.2, tx, ty); g.stroke(); }
    }
    if (px > 8) this.hat(b.hat, b.x, b.y - R * 0.78, R, b.color, t);
    if (crown) { const y = b.y - R * (b.hat ? 1.55 : 1.1), k = Math.max(R * 0.3, 9 / z); g.fillStyle = '#ffd23f'; g.strokeStyle = '#123049'; g.lineWidth = k * 0.14; g.lineJoin = 'round'; g.beginPath(); g.moveTo(b.x - k, y); g.lineTo(b.x - k, y - k * 0.9); g.lineTo(b.x - k * 0.5, y - k * 0.4); g.lineTo(b.x, y - k * 1.1); g.lineTo(b.x + k * 0.5, y - k * 0.4); g.lineTo(b.x + k, y - k * 0.9); g.lineTo(b.x + k, y); g.closePath(); g.fill(); g.stroke(); }
    g.globalAlpha = 1;
    if (px > 12 && b.falling <= 0) { const f = clamp(px * 0.32, 13, 24) / z; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; this.label(b === me ? `${Math.floor(b.m)}` : `${b.name} ${Math.floor(b.m)}`, b.x, b.y + R + f * 0.95, f); }
  }

  /** hats sit on top and don't roll */
  hat(id: number, x: number, y: number, R: number, color: number, t: number) {
    const g = this.ctx, k = HATS[id]?.id ?? 'none', c = COLORS[color];
    g.lineJoin = 'round'; g.strokeStyle = '#123049'; g.lineWidth = Math.max(1, R * 0.04);
    if (k === 'beanie') { g.fillStyle = c; g.beginPath(); g.arc(x, y + R * 0.12, R * 0.5, Math.PI, 0); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#fff'; g.fillRect(x - R * 0.52, y + R * 0.05, R * 1.04, R * 0.16); g.strokeRect(x - R * 0.52, y + R * 0.05, R * 1.04, R * 0.16); g.beginPath(); g.arc(x, y - R * 0.42, R * 0.14, 0, 7); g.fill(); g.stroke(); }
    else if (k === 'tophat') { g.fillStyle = '#1d2733'; g.fillRect(x - R * 0.55, y + R * 0.08, R * 1.1, R * 0.12); g.fillRect(x - R * 0.34, y - R * 0.6, R * 0.68, R * 0.7); g.fillStyle = c; g.fillRect(x - R * 0.34, y - R * 0.05, R * 0.68, R * 0.12); }
    else if (k === 'earmuffs') { g.strokeStyle = '#3a4656'; g.lineWidth = R * 0.08; g.beginPath(); g.arc(x, y + R * 0.4, R * 0.62, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); g.fillStyle = c; g.strokeStyle = '#123049'; g.lineWidth = Math.max(1, R * 0.04); for (const s of [-1, 1]) { g.beginPath(); g.arc(x + s * R * 0.66, y + R * 0.5, R * 0.2, 0, 7); g.fill(); g.stroke(); } }
    else if (k === 'antlers') { g.strokeStyle = '#8a5a32'; g.lineWidth = R * 0.08; g.lineCap = 'round'; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * R * 0.25, y + R * 0.2); g.lineTo(x + s * R * 0.5, y - R * 0.4); g.moveTo(x + s * R * 0.4, y - R * 0.15); g.lineTo(x + s * R * 0.72, y - R * 0.25); g.moveTo(x + s * R * 0.46, y - R * 0.3); g.lineTo(x + s * R * 0.3, y - R * 0.6); g.stroke(); } }
    else if (k === 'pompom') { g.fillStyle = c; g.beginPath(); g.moveTo(x - R * 0.48, y + R * 0.18); g.quadraticCurveTo(x, y - R * 1.1, x + R * 0.48, y + R * 0.18); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(x + R * 0.05, y - R * 0.5, R * 0.18, 0, 7); g.fill(); g.stroke(); }
    else if (k === 'viking') { g.fillStyle = '#9aa6b5'; g.beginPath(); g.arc(x, y + R * 0.15, R * 0.48, Math.PI, 0); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#f4ead2'; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * R * 0.4, y); g.quadraticCurveTo(x + s * R * 0.85, y - R * 0.1, x + s * R * 0.78, y - R * 0.55); g.quadraticCurveTo(x + s * R * 0.62, y - R * 0.2, x + s * R * 0.35, y - R * 0.2); g.fill(); g.stroke(); } }
    else if (k === 'icecrown') { g.fillStyle = '#bfe8ff'; g.beginPath(); g.moveTo(x - R * 0.5, y + R * 0.15); for (let i = 0; i <= 6; i++) g.lineTo(x - R * 0.5 + i * R / 6, y + (i % 2 ? -R * 0.55 : -R * 0.1)); g.lineTo(x + R * 0.5, y + R * 0.15); g.closePath(); g.fill(); g.stroke(); g.fillStyle = 'rgba(255,255,255,' + (0.5 + 0.5 * Math.sin(t * 4)) + ')'; g.beginPath(); g.arc(x, y - R * 0.12, R * 0.08, 0, 7); g.fill(); }
    else if (k === 'santa') { g.fillStyle = '#d8312b'; g.beginPath(); g.moveTo(x - R * 0.5, y + R * 0.15); g.quadraticCurveTo(x - R * 0.1, y - R * 0.9, x + R * 0.6, y - R * 0.35); g.lineTo(x + R * 0.5, y + R * 0.15); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#fff'; g.fillRect(x - R * 0.55, y + R * 0.05, R * 1.1, R * 0.16); g.beginPath(); g.arc(x + R * 0.62, y - R * 0.33, R * 0.13, 0, 7); g.fill(); }
    else if (k === 'bucket') { g.fillStyle = '#9aa8b8'; g.beginPath(); g.moveTo(x - R * 0.42, y + R * 0.18); g.lineTo(x - R * 0.3, y - R * 0.42); g.lineTo(x + R * 0.3, y - R * 0.42); g.lineTo(x + R * 0.42, y + R * 0.18); g.closePath(); g.fill(); g.stroke(); g.strokeStyle = '#6d7a8a'; g.beginPath(); g.moveTo(x - R * 0.36, y - R * 0.12); g.lineTo(x + R * 0.36, y - R * 0.12); g.stroke(); g.strokeStyle = '#123049'; g.beginPath(); g.arc(x, y - R * 0.3, R * 0.45, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
    else if (k === 'chef') { g.fillStyle = '#ffffff'; g.fillRect(x - R * 0.36, y - R * 0.1, R * 0.72, R * 0.3); g.strokeRect(x - R * 0.36, y - R * 0.1, R * 0.72, R * 0.3); g.beginPath(); for (const [ox, oy, rr] of [[-0.25, -0.3, 0.24], [0.25, -0.3, 0.24], [0, -0.48, 0.28]]) { g.moveTo(x + ox * R + rr * R, y + oy * R); g.arc(x + ox * R, y + oy * R, rr * R, 0, 7); } g.fill(); g.stroke(); g.fillRect(x - R * 0.34, y - R * 0.32, R * 0.68, R * 0.24); g.fillStyle = c; g.fillRect(x - R * 0.36, y + R * 0.02, R * 0.72, R * 0.07); }
    else if (k === 'propeller') { g.fillStyle = c; g.beginPath(); g.arc(x, y + R * 0.15, R * 0.42, Math.PI, 0); g.closePath(); g.fill(); g.stroke(); const a = t * 14; g.strokeStyle = '#ffd23f'; g.lineWidth = R * 0.08; g.beginPath(); g.moveTo(x - Math.cos(a) * R * 0.45, y - R * 0.32); g.lineTo(x + Math.cos(a) * R * 0.45, y - R * 0.32); g.stroke(); }
  }

  /** a still preview of a hat and scarf, for the menu */
  swatch(cv: HTMLCanvasElement, color: number, hat: number) {
    const real = this.ctx, g = cv.getContext('2d')!, S = cv.width, R = S * 0.3; this.ctx = g;
    g.clearRect(0, 0, S, S); const x = S / 2, y = S * 0.6;
    g.drawImage(this.ball, x - R, y - R, R * 2, R * 2);
    g.strokeStyle = COLORS[color]; g.lineWidth = R * 0.17; g.lineCap = 'round'; g.beginPath(); g.ellipse(x, y + R * 0.5, R * 0.72, R * 0.2, 0, 0.15, Math.PI - 0.15); g.stroke();
    g.fillStyle = '#1d2733'; for (const s of [-1, 1]) { g.beginPath(); g.arc(x + s * R * 0.24, y - R * 0.1, R * 0.09, 0, 7); g.fill(); }
    this.hat(hat, x, y - R * 0.78, R, color, 0);
    this.ctx = real;
  }
}
