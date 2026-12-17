import { World, W, N, CELL, COLORS, radiusOf, type Ball } from './world';
import { HATS } from './meta';

const clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;
interface Part { x: number; y: number; vx: number; vy: number; r: number; c: string; t: number; life: number; g: number }
interface Ring { x: number; y: number; r: number; c: string; t: number; w: number }
interface Text { x: number; y: number; s: string; c: string; t: number }
interface Roll { m: number[] } // each ball's spin, as a 3x3 rotation

// speckles on the snowball's surface, so you can see it roll
const SPECK: [number, number, number][] = [];
for (let i = 0; i < 9; i++) { const z = 1 - 2 * (i + 0.5) / 9, r = Math.sqrt(1 - z * z), a = i * 2.39996; SPECK.push([Math.cos(a) * r, Math.sin(a) * r, z]); }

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

export class Renderer {
  ctx: CanvasRenderingContext2D; w = 0; h = 0; dpr = 1;
  cam = { x: W / 2, y: W / 2, z: 0.4 }; shake = 0; punch = 0;
  private ice = canvas(N, N); private ig = this.ice.getContext('2d')!; private img: ImageData;
  // the coastline is a vector outline traced with marching squares, rebuilt only when it changes
  private coast = new Path2D(); private shape = 0; private field = new Float32Array(N * N);
  private ball = ballSprite();
  private parts: Part[] = []; private rings: Ring[] = []; private texts: Text[] = []; private rolls = new Map<number, Roll>();
  private flakes: [number, number, number, number][] = [];
  private iceT = 0;
  stats = { balls: 0 };

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.img = this.ig.createImageData(N, N);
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
  ring(x: number, y: number, r: number, c: string, w = 0.18) { this.rings.push({ x, y, r, c, t: 0, w }); }
  text(x: number, y: number, s: string, c = '#fff') { if (this.texts.length < 20) this.texts.push({ x, y, s, c, t: 0 }); }

  /** repaint the floe texture: one pixel per grid cell, smoothed when drawn */
  private paintIce(world: World, t: number) {
    const d = this.img.data, blink = Math.sin(t * 18) > 0;
    for (let k = 0; k < N * N; k++) {
      const p = k * 4;
      if (!world.ice[k]) { d[p + 3] = 0; continue; }
      const s = Math.min(1, world.snow[k]), sinking = world.sink[k] > 0;
      // bare ice is a clear blue; snow on top is near white
      let r = 150 + 103 * s, g = 196 + 59 * s, b = 230 + 25 * s;
      if (world.crack[k] > 0) { const q = blink && world.crack[k] < 1.2 ? 0.7 : 0.85; r *= q; g *= q; b *= q + 0.08; }
      if (sinking) { const q = 0.55 + 0.45 * (world.sink[k] / 1.1); r *= q; g *= q; b *= q; }
      d[p] = r; d[p + 1] = g; d[p + 2] = b; d[p + 3] = sinking ? 170 + 85 * (world.sink[k] / 1.1) : 255;
    }
    this.ig.putImageData(this.img, 0, 0);
  }
  /** trace the ice as polygons between cell centres (marching squares on a softened field), so the coast is smooth at any zoom */
  private outline(world: World) {
    const P = new Path2D(), ice = world.ice, c = CELL, v = this.field;
    // soften: each cell's value is a weighted average of its 3x3 neighbourhood, so diagonal coasts come out as slopes, not stairs
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      let s = 0, n = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b, w = a || b ? (a && b ? 0.5 : 1) : 2; n += w; if (x >= 0 && y >= 0 && x < N && y < N && ice[y * N + x]) s += w; }
      v[j * N + i] = ice[j * N + i] ? 0.5 + 0.5 * s / n : 0.49 * s / n;
    }
    const at = (i: number, j: number) => i >= 0 && j >= 0 && i < N && j < N ? v[j * N + i] : 0;
    const cut = (p: number, q: number) => (0.5 - p) / (q - p); // where the 0.5 line crosses an edge
    for (let j = -1; j < N; j++) {
      let run = -1;
      for (let i = -1; i <= N; i++) {
        const A = at(i, j), B = at(i + 1, j), C = at(i + 1, j + 1), D = at(i, j + 1);
        const tl = A >= 0.5, tr = B >= 0.5, br = C >= 0.5, bl = D >= 0.5;
        const x = (i + 0.5) * c, y = (j + 0.5) * c;
        if (tl && tr && br && bl) { if (run < 0) run = i; continue; }
        if (run >= 0) { P.rect((run + 0.5) * c - 0.5, y - 0.5, (i - run) * c + 1, c + 1); run = -1; }
        if (!(tl || tr || br || bl)) continue;
        // walk the square clockwise: corners that are ice, and the crossing points on edges where it changes
        const pts: number[] = [];
        if (tl) pts.push(x, y); if (tl !== tr) pts.push(x + c * cut(A, B), y);
        if (tr) pts.push(x + c, y); if (tr !== br) pts.push(x + c, y + c * cut(B, C));
        if (br) pts.push(x + c, y + c); if (br !== bl) pts.push(x + c * (1 - cut(C, D)), y + c);
        if (bl) pts.push(x, y + c); if (bl !== tl) pts.push(x, y + c * (1 - cut(D, A)));
        P.moveTo(pts[0], pts[1]); for (let q = 2; q < pts.length; q += 2) P.lineTo(pts[q], pts[q + 1]); P.closePath();
      }
    }
    this.coast = P;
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
    g.translate(0, 16); g.fillStyle = '#2f5d88'; g.fill(this.coast); g.translate(0, -16);
    g.save(); g.clip(this.coast); g.drawImage(this.ice, 0, 0, W, W);
    // cracks: a dark jagged line that flashes as it is about to open
    if (world.cracks.length) {
      g.lineJoin = 'miter'; g.lineCap = 'butt';
      for (const k of world.cracks) {
        const p = k.pts, open = k.t <= 0, urgent = k.t < 1.2, flash = urgent && Math.sin(t * 22) > 0;
        g.beginPath(); g.moveTo(p[0], p[1]); for (let q = 2; q < p.length; q += 2) g.lineTo(p[q], p[q + 1]);
        if (!open) { g.strokeStyle = flash ? '#ffffff' : 'rgba(255,255,255,.7)'; g.lineWidth = Math.max(14, 5 / z); g.stroke(); }
        g.strokeStyle = open ? '#0f3b5c' : flash ? '#e8413c' : '#1d4f7a'; g.lineWidth = open ? 30 : Math.max(6, 2.2 / z) * (urgent ? 1.4 : 1); g.stroke();
      }
    }
    g.restore();

    const hw = w / 2 / z, hh = h / 2 / z, x0 = cam.x - hw, x1 = cam.x + hw, y0 = cam.y - hh, y1 = cam.y + hh;
    const on = (x: number, y: number, r: number) => x + r > x0 && x - r < x1 && y + r > y0 && y - r < y1;

    // ---- snowballs, small first so big ones sit on top
    const list = world.balls.filter(b => b.alive && on(b.x, b.y, radiusOf(b.m) + 60)).sort((a, b) => a.m - b.m);
    const top = world.board[0];
    for (const b of list) this.drawBall(b, me, b === top && top.m > 40, dt, t);
    this.stats.balls = list.length;

    // ---- effects
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const s = this.rings[i]; s.t += dt / 0.6; if (s.t >= 1) { this.rings.splice(i, 1); continue; }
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

  /** arrows at the rim for big balls close by, off screen */
  private warnings(world: World, me: Ball) {
    const { ctx: g, cam, w, h } = this, m = 22;
    const px = (me.x - cam.x) * cam.z + w / 2, py = (me.y - cam.y) * cam.z + h / 2;
    for (const b of world.balls) {
      if (b === me || !b.alive || b.falling > 0 || b.m < me.m * 1.15) continue;
      const X = (b.x - cam.x) * cam.z + w / 2, Y = (b.y - cam.y) * cam.z + h / 2;
      if (X > 0 && X < w && Y > 0 && Y < h) continue;
      const gap = Math.hypot(b.x - me.x, b.y - me.y) - radiusOf(b.m) - radiusOf(me.m), near = 1 - gap / 650; if (near <= 0.05) continue;
      const dx = X - px, dy = Y - py, f = Math.min(dx > 0 ? (w - m - px) / dx : dx < 0 ? (m - px) / dx : 9, dy > 0 ? (h - m - py) / dy : dy < 0 ? (m - py) / dy : 9), u = 9 + near * 8;
      g.save(); g.translate(clamp(px + dx * f, m, w - m), clamp(py + dy * f, m, h - m)); g.rotate(Math.atan2(dy, dx)); g.globalAlpha = 0.5 + near * 0.5;
      g.fillStyle = '#ff5a4e'; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.lineJoin = 'round'; g.beginPath(); g.moveTo(u, 0); g.lineTo(-u * 0.7, u); g.lineTo(-u * 0.25, 0); g.lineTo(-u * 0.7, -u); g.closePath(); g.stroke(); g.fill(); g.restore();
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
    g.drawImage(this.ball, b.x - R, b.y - R, R * 2, R * 2);
    if (px > 5) { // speckles of grit and ice that roll round
      const m = roll.m;
      g.fillStyle = 'rgba(120,150,185,.55)';
      for (let i = 0; i < SPECK.length; i++) {
        const [a, bb, c] = SPECK[i], X = m[0] * a + m[1] * bb + m[2] * c, Y = m[3] * a + m[4] * bb + m[5] * c, Z = m[6] * a + m[7] * bb + m[8] * c;
        if (Z < 0.15) continue;
        g.beginPath(); g.ellipse(b.x + X * R * 0.9, b.y + Y * R * 0.9, R * 0.07 * Z + 0.5, R * 0.07 + 0.5, Math.atan2(Y, X), 0, 7); g.fill();
      }
    }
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
