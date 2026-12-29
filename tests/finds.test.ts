import { describe, expect, it } from 'vitest';
import { FINDS, LEVELS, World, W, type Ball } from '../src/world';

const DT = 1 / 60, [SLED, ANCHOR, FIR, RING] = [0, 1, 2, 3];
/** an empty floe with one player in the middle */
const bare = (seed = 3) => { const w = new World(LEVELS[1], seed); w.balls = []; const me = w.addPlayer('You', 0); me.x = me.y = W / 2; me.safe = 0; w.finds = []; return { w, me }; };
const run = (w: World, s: number, each = () => {}) => { const seen: string[] = []; for (let i = 0; i < s * 60; i++) { each(); w.step(DT); for (const e of w.events) seen.push(e.type); } return seen; };

describe('finds in the ice', () => {
  it('there are finds on the floe, one a short roll from the player, all on solid ice', () => {
    for (let s = 1; s < 10; s++) { const w = new World(LEVELS[1], s), me = w.addPlayer('You', 0); expect(w.finds.length).toBeGreaterThan(6); expect(Math.min(...w.finds.map(f => Math.hypot(f.x - me.x, f.y - me.y)))).toBeLessThan(420); expect(w.finds.every(f => w.solid(f.x, f.y))).toBe(true); }
  });
  it('rolling over one sticks it to you; a second of the same kind is only snow', () => {
    const { w, me } = bare(); w.finds = [{ x: me.x, y: me.y, kind: SLED, born: 0 }];
    expect(run(w, 0.1)).toContain('stick'); expect(me.stuck[SLED]).toBe(true); expect(w.finds.length).toBe(0);
    const m = me.m; w.finds = [{ x: me.x, y: me.y, kind: SLED, born: 0 }]; run(w, 0.05); expect(me.m - m).toBeGreaterThan(7);
  });
  it('a sled is faster', () => {
    const roll = (k: number) => { const { w, me } = bare(); if (k >= 0) me.stuck[k] = true; me.dx = 1; me.dy = 0; me.thr = 1; const x = me.x; run(w, 2, () => { w.finds = []; w.balls = [me]; }); return { d: me.x - x, snow: me.snow }; };
    expect(roll(SLED).d).toBeGreaterThan(roll(-1).d * 1.05);
  });
  it('an anchor is shoved less and a fir tree shoves more', () => {
    const shove = (mine: number, theirs: number) => { const { w, me } = bare(); const o = w.add({ x: me.x + 70, y: me.y, m: 40, bot: false }) as Ball; me.m = 40; me.vx = 300; me.dx = 1; me.dy = 0; me.thr = 0; if (mine >= 0) me.stuck[mine] = true; if (theirs >= 0) o.stuck[theirs] = true; let top = 0; run(w, 0.5, () => { w.finds = []; top = Math.max(top, o.ix); }); return top; };
    const plain = shove(-1, -1); expect(plain).toBeGreaterThan(20); expect(shove(-1, ANCHOR)).toBeLessThan(plain * 0.65); expect(shove(FIR, -1)).toBeGreaterThan(plain * 1.4);
  });
  it('falling in loses them, and whoever knocked you in takes one they had not got', () => {
    const { w, me } = bare(), o = w.add({ x: 20, y: 20, m: 30, bot: false, name: 'Rival' }); o.stuck[FIR] = true; o.stuck[SLED] = true; me.stuck[SLED] = true; o.lastHit = me.id; o.lastHitT = w.time;
    const seen = run(w, 0.8); expect(seen).toContain('fall'); expect(me.stuck[FIR]).toBe(true);
    const back = w.addPlayer('You', 0); expect(back.stuck.some(Boolean)).toBe(false);
  });
  it('a life ring floats you back onto solid ice once, and only once; rivals leave rings alone', () => {
    for (const s of [2, 3, 4, 5]) {
      const { w, me } = bare(s); let x = W / 2; while (w.solid(x, W / 2)) x += 10; me.x = x + 60; me.y = W / 2; me.thr = 0; me.stuck[RING] = true; me.m = 90;
      const seen = run(w, 2.5, () => { w.finds = []; }); expect(seen).toContain('saved'); expect(seen).not.toContain('fall'); expect(me.stuck[RING]).toBe(false); expect(w.solid(me.x, me.y)).toBe(true); expect(me.m).toBeGreaterThan(80);
      me.x = x + 60; me.safe = 0; expect(run(w, 1)).toContain('fall');
    }
    const w = new World(LEVELS[1], 6), b = w.balls[0]; w.finds = [{ x: b.x, y: b.y, kind: RING, born: 0 }]; run(w, 0.05); expect(b.stuck[RING]).toBe(false);
  });
  it('rivals pick them up too, and the floe never fills with them', () => {
    const w = new World(LEVELS[1], 5); let most = 0; run(w, 40, () => { most = Math.max(most, w.finds.length); expect(w.finds.filter(f => f.kind === RING).length).toBeLessThan(2); });
    expect(w.balls.some(b => b.stuck.some(Boolean))).toBe(true); expect(most).toBeLessThanOrEqual(13); expect(FINDS.length).toBe(4);
  });
});
