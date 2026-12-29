// Snowball.io simulation: no drawing, no DOM, so tests and sims can run it headless.
// The floe is a grid of cells: ice (with a depth of snow on it) or open water.

export const W = 4000;            // world is W x W, mostly sea
export const N = 128;             // grid cells per side
export const CELL = W / N;
export const R0 = 1750;           // starting floe radius
export const ROUND = 180;         // a timed round, seconds
export const WARN = 2.6;          // seconds a crack shows before it opens
export const SINK = 1.1;          // seconds a broken-off chunk takes to go under
export const START = 12;
export const RAM_CD = 1.6, RAM_MIN = 14;
export const COLORS = ['#e8413c', '#f39a2c', '#f5cd2e', '#45b36b', '#1fb0c9', '#3d6fe0', '#8a5ad6', '#e463a6', '#5a4a3a', '#2e3a4d'];

export const radiusOf = (m: number) => 5.2 * Math.sqrt(m);
export const topSpeed = (m: number) => 370 * Math.pow(m / START, -0.2);
const GRIP = 3.2;      // how quickly you reach your own top speed: low, it's ice
const SLIDE = 3.3;     // how quickly knock-back fades
export const DRIFT = 70; // how fast a broken-off chunk floats away
export const GRACE = 40; // Endless: bots leave a newcomer alone this long
const KICK = 780;     // the most knock-back a collision can leave you with
const BOUNCE = 1.0;   // collisions shove harder than plain physics, so pushes read

/** Things frozen into the floe. Roll over one and it sticks to you, until you fall in the sea. */
export const FINDS = [
  { icon: '🛷', name: 'Sled', tell: 'you roll faster' },
  { icon: '⚓', name: 'Anchor', tell: 'you are hard to shove' },
  { icon: '🌲', name: 'Fir tree', tell: 'you shove harder' },
  { icon: '', name: 'Life ring', tell: 'it saves you from the sea once' }, // drawn by hand: older phones have no life ring picture
] as const;
const SLED = 0, ANCHOR = 1, FIR = 2, RING = 3;
export const FIND_R = 22; // how big one is on the ice

export interface Level { id: string; name: string; blurb: string; bots: number; skill: [number, number]; seed: [number, number] }
export const LEVELS: Level[] = [
  { id: 'easy', name: 'Easy', blurb: '20 dozy snowballs. They wander near the edge and rarely ram.', bots: 20, skill: [0, 0.3], seed: [12, 70] },
  { id: 'normal', name: 'Normal', blurb: '30 snowballs that line up shoves, ram, and keep off thin ice.', bots: 30, skill: [0.3, 0.62], seed: [12, 110] },
  { id: 'hard', name: 'Hard', blurb: '40 sharp snowballs. They herd you toward the water and read the cracks.', bots: 40, skill: [0.5, 0.86], seed: [12, 130] },
];
export interface Mode { id: string; name: string; blurb: string; round: number }
export const MODES: Mode[] = [
  { id: 'timed', name: 'Timed', blurb: 'Three minutes. Fall in and you roll back on, small again. The floe melts in toward a showdown; biggest at the bell wins.', round: ROUND },
  { id: 'endless', name: 'Endless', blurb: 'One life, no clock. Bots leave you alone at first (40 s, or 25 on Hard). The floe shrinks to a core and refreezes, and the ice keeps cracking.', round: 0 },
];

export interface Floe { id: string; name: string; blurb: string }
export const FLOES: Floe[] = [
  { id: 'floe', name: 'Floe', blurb: 'One big round floe.' },
  { id: 'lagoon', name: 'Lagoon', blurb: 'A ring of ice round open water, with an island in the middle joined by three narrow bridges. Fewer snowballs, two coasts.' },
];

export interface Ball {
  id: number; name: string; color: number; hat: number; bot: boolean; skill: number;
  x: number; y: number; vx: number; vy: number; ix: number; iy: number; m: number;
  dx: number; dy: number; thr: number; alive: boolean; falling: number; wet: number;
  ramCd: number; safe: number; lastHit: number; lastHitT: number; kos: number; peak: number; born: number; snow: number; rams: number;
  think: number; aimx: number; aimy: number;
  /** which finds are stuck to it, in the order of FINDS */
  stuck: boolean[];
  /** seconds left in which bots won't hunt you (a newcomer in Endless) */
  grace: number;
}
export type Ev =
  | { type: 'hit'; a: Ball; b: Ball; force: number; x: number; y: number }
  | { type: 'ram'; b: Ball }
  | { type: 'stick'; b: Ball; kind: number; from: Ball | null }
  | { type: 'saved'; b: Ball; x: number; y: number }
  | { type: 'fall'; b: Ball; by: Ball | null }
  | { type: 'warn'; x: number; y: number; target: Ball | null }
  | { type: 'crack'; x: number; y: number }
  | { type: 'break'; x: number; y: number; cells: number }
  | { type: 'timeup' }
  | { type: 'win' };

const NAMES = ['Flurry', 'Slush', 'Sleet', 'Frosty', 'Nippy', 'Blizz', 'Drift', 'Powder', 'Icicle', 'Hailey', 'Rime', 'Glacier', 'Mitten', 'Parka', 'Sledge', 'Tundra', 'Yeti', 'Pebble', 'Crunch', 'Snowdrop', 'Brrr', 'Chilly', 'Polar', 'Floe', 'Avalanche', 'Cocoa', 'Earmuff', 'Toboggan', 'Snowcone', 'Fluffy', 'Graupel', 'Frost Bite', 'Wintergreen', 'Boots', 'Mx. Mittens', 'Sir Slide', 'Old Salt', 'Jack', 'Woolly', 'Penguin', 'Sherbet', 'Igloo', 'Comet', 'Puffin', 'Nordic', 'Aurora'];
const D16: [number, number][] = Array.from({ length: 16 }, (_, k) => [Math.cos(k * 0.3927), Math.sin(k * 0.3927)]);

export class World {
  ice = new Uint8Array(N * N);       // 1 ice, 0 water
  private base = new Uint8Array(N * N); // where the map has ice at the start (Endless only refreezes there)
  snow = new Float32Array(N * N);    // 0..1 snow on the ice
  crack = new Float32Array(N * N);   // >0: seconds until this cell splits open
  sink = new Float32Array(N * N);    // >0: seconds until this broken-off cell goes under
  balls: Ball[] = []; events: Ev[] = []; board: Ball[] = [];
  time = 0; left: number; done = false; dirty = true; iceCells = 0;
  /** bumps whenever the coastline changes, so the renderer knows to redraw the outline */
  shape = 1;
  /** cracks you can see: a jagged line, and seconds until it opens (negative once open, for a moment) */
  cracks: { pts: number[]; t: number }[] = [];
  /** chunks that broke off: they drift out to sea, tilt and go under; you ride along if you're on one */
  finds: { x: number; y: number; kind: number; born: number }[] = [];
  private fs = 1; private findT = 4; private ringAt = 20; private ice0 = 1;
  chunks: { cells: number[]; x: number; y: number; dx: number; dy: number; t: number }[] = [];
  private driftX = new Float32Array(N * N); private driftY = new Float32Array(N * N);
  private rs: number; private nid = 1; private respawn: number[] = []; private scanT = 0; private crackT: number;
  private ph = [0, 0, 0];

  constructor(public level: Level, seed = 1, public mode: Mode = MODES[0], public map: Floe = FLOES[0]) {
    this.rs = (seed >>> 0) || 1;
    this.left = mode.round || Infinity;
    this.ph = [this.rnd() * 6.28, this.rnd() * 6.28, this.rnd() * 6.28];
    const c = W / 2;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i + 0.5) * CELL - c, y = (j + 0.5) * CELL - c, a = Math.atan2(y, x), d = Math.hypot(x, y), k = j * N + i;
      if (d < R0 * this.wobble(a, 0) && this.shapeAt(d, a)) { this.base[k] = 1; this.ice[k] = 1; this.snow[k] = 0.55 + 0.45 * Math.max(0, Math.sin(x * 0.004 + this.ph[0]) * Math.cos(y * 0.0037 + this.ph[1])) + this.rnd() * 0.1; }
    }
    this.crackT = 8 + this.rnd() * 4;
    const n = map.id === 'lagoon' ? Math.round(level.bots * (level.id === 'hard' ? 0.6 : 0.7)) : level.bots; // two coasts: fewer snowballs fit
    for (let i = 0; i < n; i++) { const k = Math.pow(this.rnd(), 2); this.addBot(level.seed[0] + (level.seed[1] - level.seed[0]) * k); }
    this.count(); this.board = this.ranked();
    this.fs = (this.rs ^ 0x51ed270b) >>> 0 || 1; this.ice0 = Math.max(1, this.iceCells);
    for (let i = 0; i < 12; i++) this.layFind();
  }

  /** finds have their own random numbers */
  private frnd() { this.fs = (Math.imul(this.fs, 1664525) + 1013904223) >>> 0; return this.fs / 4294967296; }
  private layFind(x?: number, y?: number) {
    for (let i = 0; i < 20; i++) {
      const a = this.frnd() * 6.283, d = Math.sqrt(this.frnd()) * this.reach() * 0.88;
      const px = x ?? W / 2 + Math.cos(a) * d, py = y ?? W / 2 + Math.sin(a) * d;
      if (this.edgeGap(px, py, 100) >= 100 && !this.finds.some(f => Math.hypot(f.x - px, f.y - py) < 260)) {
        let kind = Math.floor(this.frnd() * FINDS.length);
        if (kind === RING && (this.time < this.ringAt || this.finds.some(f => f.kind === RING))) kind = Math.floor(this.frnd() * RING); // life rings are rare: one at a time
        this.finds.push({ x: px, y: py, kind, born: this.time }); return;
      }
      if (x !== undefined) return;
    }
  }
  private give(b: Ball, kind: number, from: Ball | null) {
    if (b.stuck[kind]) b.m += 8; else b.stuck[kind] = true; // a second one is just snow
    this.events.push({ type: 'stick', b, kind, from });
  }
  /** finds go under with their ice, stick to whoever rolls over them, and new ones turn up while there is room */
  private updateFinds(dt: number) {
    for (let i = this.finds.length - 1; i >= 0; i--) {
      const f = this.finds[i], k = this.cellAt(f.x, f.y);
      if (k < 0 || !this.ice[k] || this.sink[k] > 0) { this.finds.splice(i, 1); continue; }
      for (const b of this.balls) {
        if (!b.alive || b.falling > 0 || (b.bot && f.kind === RING)) continue; // rivals leave life rings to you
        const r = radiusOf(b.m) + FIND_R * 0.7; if ((b.x - f.x) ** 2 + (b.y - f.y) ** 2 > r * r) continue;
        if (f.kind === RING) this.ringAt = this.time + 45;
        this.finds.splice(i, 1); this.give(b, f.kind, null); break;
      }
    }
    if ((this.findT -= dt) <= 0) { this.findT = 4; if (this.finds.length < 2 + 10 * this.iceCells / this.ice0) this.layFind(); }
  }

  /** which way is safest, and how far from it (0..1): the middle of the floe, or on the Lagoon the middle of the ring or the island */
  private home(b: Ball): [number, number] {
    const c = W / 2, dx = b.x - c, dy = b.y - c, d = Math.hypot(dx, dy) || 1, R = this.reach();
    if (this.map.id !== 'lagoon' || d < 560) return [Math.atan2(-dy, -dx), d / R];
    const mid = (730 + Math.max(760, R)) / 2, a = Math.atan2(dy, dx);
    return [d < mid ? a : a + Math.PI, Math.abs(d - mid) / (Math.max(70, R - 690)) * 1.5];
  }
  /** the map's own shape, on top of the round coast */
  private shapeAt(d: number, a: number) {
    if (this.map.id !== 'lagoon') return true;
    if (d < 360 * (1 + 0.08 * Math.sin(5 * a + this.ph[1]))) return true; // the island
    if (d > 690 * (1 + 0.07 * Math.sin(4 * a + this.ph[2]))) return true; // the ring
    for (let q = 0; q < 3; q++) { let da = Math.abs(a - (this.ph[0] + q * 2.0944)) % 6.2832; if (da > 3.1416) da = 6.2832 - da; if (da * d < 120) return true; } // bridges
    return false;
  }
  rnd() { // mulberry32
    this.rs = (this.rs + 0x6d2b79f5) | 0;
    let t = Math.imul(this.rs ^ (this.rs >>> 15), 1 | this.rs);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** the coastline is a lumpy circle */
  private wobble(a: number, t: number) { const p = this.ph; return 1 + 0.055 * Math.sin(3 * a + p[0]) + 0.035 * Math.sin(7 * a + p[1]) + 0.02 * Math.sin(11 * a + p[2] + t * 0.05); }
  /** how far out the floe reaches right now (before cracks) */
  reach(t = this.time) {
    if (this.mode.round) return R0 - (R0 - 520) * Math.pow(Math.min(1, t / this.mode.round), 1.25);
    return Math.max(1050, R0 - t * 3.2);
  }

  cellAt(x: number, y: number) { const i = Math.floor(x / CELL), j = Math.floor(y / CELL); return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i; }
  /** solid ice under this point (cells that are sinking still hold you, for now) */
  solid(x: number, y: number) { const k = this.cellAt(x, y); return k >= 0 && this.ice[k] === 1; }
  private count() { let n = 0; for (let k = 0; k < N * N; k++) n += this.ice[k]; this.iceCells = n; }

  ranked() { return this.balls.filter(b => b.alive && b.falling <= 0).sort((a, b) => b.m - a.m); }

  /** a safe-ish spot on the ice, away from others and from the edge */
  spot(): [number, number] {
    let best: [number, number] = [W / 2, W / 2], bs = -1e9;
    const R = this.reach();
    for (let i = 0; i < 48; i++) {
      const a = this.rnd() * 6.283, d = Math.sqrt(this.rnd()) * R * (this.map.id === 'lagoon' ? 0.92 : 0.75), x = W / 2 + Math.cos(a) * d, y = W / 2 + Math.sin(a) * d;
      if (!this.solid(x, y)) continue;
      { const k = this.cellAt(x, y); if (this.sink[k] > 0 || this.crack[k] > 0) continue; }
      let s = Math.min(this.edgeGap(x, y, 400), 400);
      for (const b of this.balls) if (b.alive) s = Math.min(s, Math.hypot(b.x - x, b.y - y) - radiusOf(b.m) - 60);
      if (s > bs) { bs = s; best = [x, y]; }
    }
    return best;
  }
  /** distance to the nearest water, sampled in 16 directions, up to max */
  edgeGap(x: number, y: number, max: number) {
    let g = max;
    for (const [c, s] of D16) for (let d = CELL; d < g; d += CELL) if (!this.solid(x + c * d, y + s * d)) { g = d; break; }
    return g;
  }

  add(p: Partial<Ball> = {}): Ball {
    const [x, y] = p.x !== undefined && p.y !== undefined ? [p.x, p.y] : this.spot(), a = this.rnd() * 6.283;
    const b: Ball = {
      id: this.nid++, name: 'You', color: 0, hat: 0, bot: false, skill: 0.5, x, y, vx: 0, vy: 0, ix: 0, iy: 0, m: START,
      dx: Math.cos(a), dy: Math.sin(a), thr: 0, alive: true, falling: 0, wet: 0, ramCd: 0, safe: 0, lastHit: 0, lastHitT: -9,
      kos: 0, peak: START, born: this.time, snow: 0, rams: 0, think: this.rnd() * 0.3, aimx: x, aimy: y, grace: 0, stuck: [false, false, false, false], ...p,
    };
    b.peak = b.m; this.balls.push(b); return b;
  }
  addPlayer(name: string, color: number, hat = 0) { const b = this.add({ name: name || 'You', color, hat, safe: 3, grace: this.mode.round ? 0 : this.level.id === 'hard' ? GRACE - 15 : GRACE }); this.findNear(b); this.board = this.ranked(); return b; }
  /** one find a short roll inward from a new arrival, so there is something to go for at once */
  private findNear(b: Ball) {
    const [a] = this.home(b);
    for (const o of [0, 0.7, -0.7, 1.5, -1.5, 3]) { const n = this.finds.length; this.layFind(b.x + Math.cos(a + o) * 270, b.y + Math.sin(a + o) * 270); if (this.finds.length > n) return; }
  }
  addBot(m: number) {
    const used = new Set(this.balls.filter(b => b.alive).map(b => b.name)), free = NAMES.filter(n => !used.has(n));
    const [lo, hi] = this.level.skill;
    return this.add({ name: free.length ? free[(this.rnd() * free.length) | 0] : 'Snowball', color: (this.rnd() * COLORS.length) | 0, hat: (this.rnd() * 4) | 0, bot: true, skill: lo + (hi - lo) * this.rnd(), m, thr: 1, safe: this.time > 0 ? 1.5 : 0 });
  }

  ram(b: Ball): boolean {
    if (!b.alive || b.falling > 0 || b.ramCd > 0 || b.m < RAM_MIN) return false;
    const k = 400 * Math.pow(b.m / START, -0.1);
    b.ix += b.dx * k; b.iy += b.dy * k; b.ramCd = RAM_CD; b.rams++;
    const shed = b.m * 0.025; b.m -= shed; this.dust(b.x - b.dx * radiusOf(b.m), b.y - b.dy * radiusOf(b.m), shed * 0.6);
    this.events.push({ type: 'ram', b });
    return true;
  }
  /** loose snow lands back on the ice */
  private dust(x: number, y: number, amount: number) {
    const k = this.cellAt(x, y); if (k >= 0 && this.ice[k]) this.snow[k] = Math.min(1.4, this.snow[k] + amount / 0.7); this.dirty = true;
  }

  step(dt: number) {
    this.events.length = 0;
    this.time += dt;
    if (this.left < Infinity && !this.done) { this.left -= dt; if (this.left <= 0) { this.left = 0; this.done = true; this.events.push({ type: 'timeup' }); } }
    for (const b of this.balls) if (b.alive && b.bot && b.falling <= 0) this.brain(b, dt);
    for (const b of this.balls) if (b.alive) this.move(b, dt);
    this.collide();
    this.floe(dt);
    this.updateFinds(dt);
    for (let i = this.respawn.length - 1; i >= 0; i--) if (this.time >= this.respawn[i]) {
      this.respawn.splice(i, 1);
      if (!this.mode.round || this.left > 45) this.addBot(12 + this.rnd() * 18);
    }
    // Timed: once no rival is left on the ice and none is coming back, the last snowball wins at once
    if (this.mode.round && !this.done && (this.left <= 45 || !this.respawn.length) && !this.balls.some(b => b.bot && b.alive) && this.balls.some(b => !b.bot && b.alive && b.falling <= 0)) { this.done = true; this.events.push({ type: 'win' }); }
    if (this.balls.some(b => !b.alive)) this.balls = this.balls.filter(b => b.alive);
    this.board = this.ranked();
  }

  private move(b: Ball, dt: number) {
    if (b.falling > 0) { b.falling -= dt; b.x += (b.vx + b.ix) * dt * 0.3; b.y += (b.vy + b.iy) * dt * 0.3; if (b.falling <= 0) { b.alive = false; if (b.bot) this.respawn.push(this.time + 2 + this.rnd() * 2.5); } return; }
    const s = topSpeed(b.m) * b.thr * (b.stuck[SLED] ? 1.2 : 1), k = 1 - Math.exp(-GRIP * dt);
    b.vx += (b.dx * s - b.vx) * k; b.vy += (b.dy * s - b.vy) * k;
    const f = Math.exp(-SLIDE * dt); b.ix *= f; b.iy *= f;
    { const k = this.cellAt(b.x, b.y); if (k >= 0 && this.sink[k] > 0) { b.x += this.driftX[k] * dt; b.y += this.driftY[k] * dt; } }
    const ox = b.x, oy = b.y;
    b.x += (b.vx + b.ix) * dt; b.y += (b.vy + b.iy) * dt;
    b.x = Math.max(0, Math.min(W, b.x)); b.y = Math.max(0, Math.min(W, b.y));
    b.ramCd = Math.max(0, b.ramCd - dt); b.safe = Math.max(0, b.safe - dt); if (b.grace > 0) b.grace -= dt;
    // roll up snow from the cells under you
    const r = radiusOf(b.m) * 0.72, dist = Math.hypot(b.x - ox, b.y - oy), sweep = Math.min(1, dist / CELL * 1.4);
    if (sweep > 0.002) {
      const i0 = Math.floor((b.x - r) / CELL), i1 = Math.floor((b.x + r) / CELL), j0 = Math.floor((b.y - r) / CELL), j1 = Math.floor((b.y + r) / CELL);
      let got = 0;
      for (let j = Math.max(0, j0); j <= Math.min(N - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(N - 1, i1); i++) {
        const k = j * N + i; if (!this.ice[k] || this.snow[k] <= 0.01) continue;
        const cx = (i + 0.5) * CELL - b.x, cy = (j + 0.5) * CELL - b.y; if (cx * cx + cy * cy > (r + CELL * 0.5) ** 2) continue;
        const t = this.snow[k] * sweep; this.snow[k] -= t; got += t;
      }
      if (got) { b.m += got * 0.55; b.snow += got * 0.55; this.dirty = true; }
    }
    if (b.m > 40) b.m -= b.m * 0.0045 * (b.m / (b.m + 400)) * dt; // a big ball slowly melts
    if (b.m > b.peak) b.peak = b.m;
    // off the edge?
    if (this.solid(b.x, b.y) || b.safe > 0) b.wet = 0;
    else if ((b.wet += dt) > 0.4) { if (!b.stuck[RING] || !this.rescue(b)) this.fall(b); }
  }

  /** the life ring: spend it to glide back to the nearest good ice */
  private rescue(b: Ball) {
    let best = 1e9, tx = 0, ty = 0;
    for (const need of [110, 60]) {
      for (const [c, s] of D16) for (let d = CELL; d < Math.min(best, 900); d += CELL) { const x = b.x + c * d, y = b.y + s * d, k = this.cellAt(x, y); if (k >= 0 && this.ice[k] && !(this.sink[k] > 0) && !(this.crack[k] > 0) && this.edgeGap(x, y, need) >= need) { best = d; tx = c * d; ty = s * d; break; } }
      if (best < 1e9) break;
    }
    if (best > 1e8) return false;
    this.ringAt = this.time + 45;
    b.stuck[RING] = false; b.wet = 0; b.safe = 2.2; b.vx = b.vy = 0;
    b.ix = tx * SLIDE; b.iy = ty * SLIDE; // the slide fades just as it gets there
    this.events.push({ type: 'saved', b, x: b.x, y: b.y });
    return true;
  }

  private fall(b: Ball) {
    b.falling = 0.8;
    const by = this.time - b.lastHitT < 4 ? this.balls.find(o => o.id === b.lastHit && o.alive && o.falling <= 0) ?? null : null;
    if (by) { by.kos++; by.m += b.m * 0.3; } // the snow you knocked in partly sticks to you
    if (by) { const k = b.stuck.findIndex((s, i) => s && !by.stuck[i]); if (k >= 0) this.give(by, k, b); } // and one of its finds
    this.events.push({ type: 'fall', b, by });
  }

  private collide() {
    const L = this.balls;
    for (let i = 0; i < L.length; i++) {
      const a = L[i]; if (!a.alive || a.falling > 0) continue;
      const ra = radiusOf(a.m);
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j]; if (!b.alive || b.falling > 0) continue;
        const rb = radiusOf(b.m), lim = ra + rb, dx = b.x - a.x, dy = b.y - a.y;
        if (dx > lim || dx < -lim || dy > lim || dy < -lim) continue;
        const d2 = dx * dx + dy * dy; if (d2 >= lim * lim) continue;
        const d = Math.sqrt(d2) || 0.01, nx = dx / d, ny = dy / d, over = lim - d;
        const wa = b.m / (a.m + b.m), wb = 1 - wa;
        a.x -= nx * over * wa; a.y -= ny * over * wa; b.x += nx * over * wb; b.y += ny * over * wb;
        const vn = (a.vx + a.ix - b.vx - b.ix) * nx + (a.vy + a.iy - b.vy - b.iy) * ny; // closing speed
        if (vn <= 0) continue;
        if (a.safe > 0 || b.safe > 0) { const j2 = vn * 0.5; a.ix -= nx * j2 * wa; a.iy -= ny * j2 * wa; b.ix += nx * j2 * wb; b.iy += ny * j2 * wb; continue; }
        const J = BOUNCE * 1.6 * vn / (1 / a.m + 1 / b.m);
        const ja = J / a.m * (a.stuck[ANCHOR] ? 0.5 : 1) * (b.stuck[FIR] ? 1.6 : 1), jb = J / b.m * (b.stuck[ANCHOR] ? 0.5 : 1) * (a.stuck[FIR] ? 1.6 : 1);
        a.ix -= nx * ja; a.iy -= ny * ja; b.ix += nx * jb; b.iy += ny * jb;
        for (const q of [a, b]) { const s = Math.hypot(q.ix, q.iy); if (s > KICK) { q.ix *= KICK / s; q.iy *= KICK / s; } } // even a giant can't launch you across the floe
        a.lastHit = b.id; a.lastHitT = this.time; b.lastHit = a.id; b.lastHitT = this.time;
        if (vn > 160) { // hard knocks chip snow off both
          for (const q of [a, b]) { const loss = Math.min(q.m * 0.03, vn * 0.004 * (q === a ? wa : wb) * 2); if (q.m - loss > START) { q.m -= loss; this.dust(q.x, q.y, loss * 0.5); } }
        }
        this.events.push({ type: 'hit', a, b, force: vn, x: a.x + nx * ra, y: a.y + ny * ra });
      }
    }
  }

  /** melting, cracking, sinking and (in Endless) refreezing */
  private floe(dt: number) {
    // snow falls back slowly
    this.scanT += dt;
    if (this.scanT >= 0.25) {
      const st = this.scanT; this.scanT = 0;
      const R = this.reach(), c = W / 2;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const k = j * N + i;
        if (this.ice[k]) {
          if (this.snow[k] < 1) this.snow[k] = Math.min(1, this.snow[k] + 0.022 * st);
          const x = (i + 0.5) * CELL - c, y = (j + 0.5) * CELL - c, d = x * x + y * y;
          if (d > (R * 1.12) ** 2 || (d > (R * 0.9) ** 2 && Math.sqrt(d) > R * this.wobble(Math.atan2(y, x), this.time))) { this.ice[k] = 0; this.snow[k] = 0; this.crack[k] = 0; this.sink[k] = 0; this.dirty = true; this.shape++; }
        } else if (!this.mode.round && !this.crack[k] && !this.sink[k] && this.rnd() < 0.02 * st * 4) { // Endless: holes and bays freeze over
          const x = (i + 0.5) * CELL - c, y = (j + 0.5) * CELL - c, d = Math.hypot(x, y);
          if (this.base[k] && d < R * this.wobble(Math.atan2(y, x), this.time) * 0.97 && this.next(i, j)) { this.ice[k] = 1; this.snow[k] = 0.1; this.dirty = true; this.shape++; }
        }
      }
      this.count(); this.dirty = true;
    }
    // cracks open, and whatever they cut off sinks
    let opened = false;
    for (let k = 0; k < N * N; k++) {
      if (this.crack[k] > 0) { this.crack[k] -= dt; if (this.crack[k] <= 0) { this.crack[k] = 0; this.ice[k] = 0; this.snow[k] = 0; opened = true; this.shape++; } }
      else if (this.sink[k] > 0) { this.sink[k] -= dt; if (this.sink[k] <= 0) { this.sink[k] = 0; this.ice[k] = 0; this.snow[k] = 0; this.dirty = true; this.shape++; } }
    }
    if (opened) { this.dirty = true; this.cutAdrift(); }
    for (const k of this.cracks) k.t -= dt;
    for (const c of this.chunks) c.t -= dt;
    if (this.chunks.length && this.chunks[0].t <= 0) this.chunks = this.chunks.filter(c => c.t > 0);
    if (this.cracks.length && this.cracks[0].t < -0.6) this.cracks.shift();
    this.crackT -= dt;
    if (this.crackT <= 0 && this.time > 18 && this.iceCells > 300) { // a calm first stretch
      this.crackT = (this.mode.round ? 6.5 : 8) + this.rnd() * 4;
      this.startCrack();
    }
  }
  private next(i: number, j: number) { for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < N && y < N && this.ice[y * N + x]) return true; } return false; }

  /** The twist: heavy snowballs crack the ice. Cracks start near the heaviest balls close to the edge. */
  startCrack(target: Ball | null = null) {
    const c = W / 2;
    if (!target && this.rnd() < 0.75) {
      let bs = 0;
      for (const b of this.balls) {
        if (!b.alive || b.falling > 0 || b.m < 45 || this.time - b.born < 8) continue; // not the newly arrived
        const gap = this.edgeGap(b.x, b.y, 700), s = b.m * (1 - gap / 700) * (0.6 + this.rnd() * 0.8);
        if (s > bs) { bs = s; target = b; }
      }
    }
    let a0: number, inner: number, half: number;
    if (target) {
      a0 = Math.atan2(target.y - c, target.x - c);
      const d = Math.hypot(target.x - c, target.y - c), r = radiusOf(target.m);
      inner = d - r - 70 - this.rnd() * 60; half = Math.min(0.75, Math.max(0.2, (r + 220) / Math.max(d, 1)));
      if (inner < 260) target = null;
    }
    if (!target) { a0 = this.rnd() * 6.283; half = 0.14 + this.rnd() * 0.28; inner = this.reach() * this.wobble(a0!, this.time) - 200 - this.rnd() * 320; if (inner < 300) return; }
    // a jagged arc from the sea, in under the chunk, and back out to the sea
    const pts: [number, number][] = [], out = R0 * 1.15, n = 7;
    pts.push([c + Math.cos(a0! - half!) * out, c + Math.sin(a0! - half!) * out]);
    for (let s = 0; s <= n; s++) { const a = a0! - half! + 2 * half! * s / n, r = inner! * (1 + (this.rnd() - 0.5) * 0.12) * (s === 0 || s === n ? 1.05 : 1); pts.push([c + Math.cos(a) * r, c + Math.sin(a) * r]); }
    pts.push([c + Math.cos(a0! + half!) * out, c + Math.sin(a0! + half!) * out]);
    let marked = 0;
    for (let p = 0; p + 1 < pts.length; p++) {
      const [x0, y0] = pts[p], [x1, y1] = pts[p + 1], len = Math.hypot(x1 - x0, y1 - y0);
      for (let t = 0; t <= len; t += CELL * 0.4) { const k = this.cellAt(x0 + (x1 - x0) * t / len, y0 + (y1 - y0) * t / len); if (k >= 0 && this.ice[k] && !this.crack[k]) { this.crack[k] = WARN; marked++; } }
    }
    if (!marked) return;
    this.dirty = true;
    const jag: number[] = []; // the line players see: the same path, with finer zig-zags
    for (let p = 0; p + 1 < pts.length; p++) {
      const [x0, y0] = pts[p], [x1, y1] = pts[p + 1], len = Math.hypot(x1 - x0, y1 - y0), n2 = Math.max(1, Math.round(len / 45)), nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
      for (let q = 0; q < n2; q++) { const f = q / n2, o = q ? (this.rnd() - 0.5) * 34 : 0; jag.push(x0 + (x1 - x0) * f + nx * o, y0 + (y1 - y0) * f + ny * o); }
    }
    const last = pts[pts.length - 1]; jag.push(last[0], last[1]);
    this.cracks.push({ pts: jag, t: WARN });
    const mx = c + Math.cos(a0!) * inner!, my = c + Math.sin(a0!) * inner!;
    this.events.push({ type: 'warn', x: mx, y: my, target });
  }

  /** keep the biggest connected piece of ice; everything else floats away and sinks */
  private cutAdrift() {
    const seen = new Int32Array(N * N), stack: number[] = [];
    let id = 0, bestId = 0, bestN = 0;
    for (let k = 0; k < N * N; k++) {
      if (!this.ice[k] || seen[k] || this.sink[k] > 0) continue;
      id++; let n = 0; stack.push(k); seen[k] = id;
      while (stack.length) {
        const q = stack.pop()!; n++; const i = q % N, j = (q / N) | 0;
        if (i > 0) { const r = q - 1; if (this.ice[r] && !seen[r] && !this.sink[r]) { seen[r] = id; stack.push(r); } }
        if (i < N - 1) { const r = q + 1; if (this.ice[r] && !seen[r] && !this.sink[r]) { seen[r] = id; stack.push(r); } }
        if (j > 0) { const r = q - N; if (this.ice[r] && !seen[r] && !this.sink[r]) { seen[r] = id; stack.push(r); } }
        if (j < N - 1) { const r = q + N; if (this.ice[r] && !seen[r] && !this.sink[r]) { seen[r] = id; stack.push(r); } }
      }
      if (n > bestN) { bestN = n; bestId = id; }
    }
    let cut = 0, sx = 0, sy = 0;
    const groups = new Map<number, number[]>();
    for (let k = 0; k < N * N; k++) if (this.ice[k] && seen[k] && seen[k] !== bestId) { this.sink[k] = SINK; cut++; sx += k % N; sy += (k / N) | 0; let gq = groups.get(seen[k]); if (!gq) groups.set(seen[k], gq = []); gq.push(k); }
    for (const cells of groups.values()) { // each piece floats straight out from the middle of the floe
      let x = 0, y = 0; for (const k of cells) { x += (k % N + 0.5) * CELL; y += (((k / N) | 0) + 0.5) * CELL; } x /= cells.length; y /= cells.length;
      const d = Math.hypot(x - W / 2, y - W / 2) || 1, dx = (x - W / 2) / d * DRIFT, dy = (y - W / 2) / d * DRIFT;
      for (const k of cells) { this.driftX[k] = dx; this.driftY[k] = dy; }
      this.chunks.push({ cells, x, y, dx, dy, t: SINK });
    }
    if (cut) this.shape++;
    if (cut) this.events.push({ type: 'break', x: (sx / cut + 0.5) * CELL, y: (sy / cut + 0.5) * CELL, cells: cut });
    else this.events.push({ type: 'crack', x: W / 2, y: W / 2 });
  }

  /** Bots weigh 16 headings: stay on the ice, gather snow, shove the smaller toward the water, keep clear of the bigger. */
  private brain(b: Ball, dt: number) {
    b.think -= dt; if (b.think > 0) return;
    const sk = b.skill, r = radiusOf(b.m), sp = Math.hypot(b.vx + b.ix, b.vy + b.iy);
    b.think = 0.42 - sk * 0.3 + this.rnd() * 0.08;
    const sc = new Float32Array(16), c = W / 2;
    const look = 90 + r + sp * (0.35 + sk * 0.5);
    // ice ahead
    for (let k = 0; k < 16; k++) {
      const [cx, cy] = D16[k];
      for (let d = CELL; d <= look; d += CELL) {
        const kk = this.cellAt(b.x + cx * d, b.y + cy * d);
        const bad = kk < 0 || !this.ice[kk] || (sk > 0.3 && (this.crack[kk] > 0 || this.sink[kk] > 0));
        if (bad) { sc[k] -= (2.2 + sk * 2) * (1 - d / (look + CELL)) + 0.4; break; }
      }
    }
    // already sliding toward water? pull straight back toward the middle
    const vx = b.vx + b.ix, vy = b.vy + b.iy;
    if (sp > 40) for (let d = r; d < r + sp * 0.6 * (0.5 + sk); d += CELL) if (!this.solid(b.x + vx / sp * d, b.y + vy / sp * d)) { const [to] = this.home(b); for (let k = 0; k < 16; k++) sc[k] += 1.5 * Math.cos(k * 0.3927 - to); break; }
    // others
    let prey: Ball | null = null, pv = 0;
    for (const o of this.balls) {
      if (o === b || !o.alive || o.falling > 0) continue;
      const dx = o.x - b.x, dy = o.y - b.y, d = Math.hypot(dx, dy) || 1, ro = radiusOf(o.m), gap = d - r - ro;
      if (gap > 300 + sk * 250) continue;
      if (o.m > b.m * 1.15) { // keep clear, more so when it's coming at you
        const close = (o.vx * -dx + o.vy * -dy) / d > 60 ? 1.6 : 1, w = close * (1 - gap / (300 + sk * 250)) * (0.6 + sk);
        for (let k = 0; k < 16; k++) sc[k] -= w * Math.max(0, (D16[k][0] * dx + D16[k][1] * dy) / d);
      } else if (o.m < b.m * 0.95 && o.m > b.m * 0.2 && o.safe <= 0 && o.grace <= 0) { // giants don't bother hunting crumbs
        const eg = this.edgeGap(o.x, o.y, 500), v = (1 - gap / 550) * (1.4 - eg / 500) * (0.4 + Math.min(1, o.m / b.m));
        if (v > pv) { pv = v; prey = o; }
      }
    }
    if (prey && sk > 0.05) {
      // come at it from the inside so the shove sends it toward the nearest water
      const ox = prey.x - c, oy = prey.y - c, od = Math.hypot(ox, oy) || 1, ro = radiusOf(prey.m);
      const ax = prey.x + prey.vx * sk * 0.4 - ox / od * (ro + r) * (0.6 + sk * 0.6), ay = prey.y + prey.vy * sk * 0.4 - oy / od * (ro + r) * (0.6 + sk * 0.6);
      const tx = (sk > 0.4 ? ax : prey.x) - b.x, ty = (sk > 0.4 ? ay : prey.y) - b.y, td = Math.hypot(tx, ty) || 1;
      for (let k = 0; k < 16; k++) sc[k] += (0.8 + sk) * Math.min(1.5, pv + 0.3) * (D16[k][0] * tx + D16[k][1] * ty) / td;
      const px = prey.x - b.x, py = prey.y - b.y, pd = Math.hypot(px, py) || 1, gap = pd - r - ro;
      const aligned = (b.dx * px + b.dy * py) / pd > 0.9, outward = (px * ox + py * oy) / (pd * od) > 0.2;
      if (gap < 70 + sk * 110 && aligned && (outward || sk < 0.4) && this.edgeGap(prey.x, prey.y, 400) < 360 && this.rnd() < 0.08 + sk * 0.4) this.ram(b);
    }
    // snow
    for (let k = 0; k < 16; k++) { const kk = this.cellAt(b.x + D16[k][0] * (r + 70), b.y + D16[k][1] * (r + 70)); if (kk >= 0 && this.ice[kk]) sc[k] += this.snow[kk] * 0.7; }
    // a find it hasn't got, close by
    for (const f of this.finds) {
      if (b.stuck[f.kind] || f.kind === RING) continue;
      const dx = f.x - b.x, dy = f.y - b.y, d = Math.hypot(dx, dy) || 1; if (d > 340) continue;
      for (let k = 0; k < 16; k++) sc[k] += 0.8 * (1 - d / 420) * (D16[k][0] * dx + D16[k][1] * dy) / d;
    }
    // a little pull to the middle, more for big balls (they have more to lose), and some wobble
    const [to, dc] = this.home(b);
    let best = 0, bs = -1e9;
    for (let k = 0; k < 16; k++) {
      const v = sc[k] + Math.cos(k * 0.3927 - to) * dc * (0.25 + sk * 0.5) + 0.25 * (D16[k][0] * b.dx + D16[k][1] * b.dy) + (this.rnd() - 0.5) * (1 - sk) * 0.9;
      if (v > bs) { bs = v; best = k; }
    }
    b.dx = D16[best][0]; b.dy = D16[best][1]; b.thr = 1;
  }
}
