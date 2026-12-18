import { describe, it, expect } from 'vitest';
import { World, LEVELS, MODES, FLOES, W, CELL, START, WARN, SINK, radiusOf, topSpeed, type Ball } from '../src/world';

const easy = LEVELS[0], timed = MODES[0], endless = MODES[1];
/** an empty floe: no bots, just you */
const bare = (mode = timed) => { const w = new World({ ...easy, bots: 0 }, 7, mode); return w; };
const run = (w: World, s: number, each?: () => void) => { for (let i = 0; i < s * 60; i++) { each?.(); w.step(1 / 60); } };

describe('Snowball world', () => {
  it('starts with a round floe and the right number of bots', () => {
    for (const l of LEVELS) { const w = new World(l, 3); expect(w.balls.length).toBe(l.bots); expect(w.iceCells).toBeGreaterThan(8000); expect(w.solid(W / 2, W / 2)).toBe(true); expect(w.solid(10, 10)).toBe(false); }
  });
  it('heavier balls are bigger and slower', () => {
    expect(radiusOf(100)).toBeGreaterThan(radiusOf(START));
    expect(topSpeed(400)).toBeLessThan(topSpeed(START));
  });
  it('rolling over snow makes you grow, and leaves bare ice behind', () => {
    const w = bare(), me = w.addPlayer('You', 0); me.x = W / 2 - 400; me.y = W / 2; me.dx = 1; me.dy = 0; me.thr = 1;
    const k = w.cellAt(W / 2 - 200, W / 2), before = w.snow[k];
    run(w, 2);
    expect(me.m).toBeGreaterThan(START + 3);
    expect(w.snow[k]).toBeLessThan(before);
  });
  it('rolling off the edge drops you in the sea', () => {
    const w = bare(), me = w.addPlayer('You', 0); me.safe = 0; me.x = W / 2 + 1500; me.y = W / 2; me.dx = 1; me.dy = 0; me.thr = 1;
    let fell = false; run(w, 6, () => { if (w.events.some(e => e.type === 'fall' && e.b === me)) fell = true; });
    expect(fell).toBe(true); expect(me.alive).toBe(false);
  });
  it('collisions shove the lighter ball further', () => {
    const w = bare(), a = w.add({ x: W / 2, y: W / 2, m: 200 }), b = w.add({ x: W / 2 + radiusOf(200) + radiusOf(20) - 2, y: W / 2, m: 20 });
    a.vx = 200; w.step(1 / 60);
    expect(Math.abs(b.ix)).toBeGreaterThan(Math.abs(a.ix) * 3);
  });
  it('a ram charges you forward, costs a little snow and has a cooldown', () => {
    const w = bare(), me = w.addPlayer('You', 0); me.m = 40; me.dx = 0; me.dy = 1;
    expect(w.ram(me)).toBe(true); expect(me.iy).toBeGreaterThan(300); expect(me.m).toBeLessThan(40); expect(w.ram(me)).toBe(false);
    const tiny = w.add({ m: 10 }); expect(w.ram(tiny)).toBe(false);
  });
  it('knocking a ball into the sea credits the hitter with a KO and some of its snow', () => {
    const w = bare(), me = w.addPlayer('You', 0), v = w.add({ x: W / 2 + 1600, y: W / 2, m: 50 });
    me.safe = 0; me.m = 100; v.lastHit = me.id; v.lastHitT = w.time; v.ix = 1300;
    const m0 = me.m; let by: Ball | null = null; run(w, 3, () => { for (const e of w.events) if (e.type === 'fall' && e.b === v) by = e.by; });
    expect(by).toBe(me); expect(me.kos).toBe(1); expect(me.m).toBeGreaterThan(m0 + 10);
  });
  it('cracks warn first, then open, and the cut-off chunk sinks', () => {
    const w = bare(), big = w.add({ x: W / 2 + 1350, y: W / 2, m: 300 }); big.thr = 0;
    w.startCrack(big);
    let warned = false, broke = 0;
    for (let i = 0; i < 60; i++) { w.step(1 / 60); if (w.events.some(e => e.type === 'warn')) warned = true; }
    const cracked = Array.from(w.crack).filter(c => c > 0).length; expect(cracked).toBeGreaterThan(5);
    run(w, WARN + SINK + 0.6, () => { for (const e of w.events) if (e.type === 'break') broke += e.cells; });
    expect(broke).toBeGreaterThan(20);
    expect(w.solid(W / 2 + 1350, W / 2)).toBe(false);
    expect(w.solid(W / 2, W / 2)).toBe(true);
    expect(warned || cracked > 0).toBe(true);
  });
  it('a timed round ends with timeup, and the floe has melted inward', () => {
    const w = new World(easy, 5, timed), start = w.iceCells; let up = false;
    run(w, 181, () => { if (w.events.some(e => e.type === 'timeup')) up = true; });
    expect(up).toBe(true); expect(w.done).toBe(true); expect(w.iceCells).toBeLessThan(start * 0.35); expect(w.iceCells).toBeGreaterThan(200);
  });
  it('endless refreezes holes and never runs out of ice', () => {
    const w = new World(easy, 9, endless); run(w, 400);
    expect(w.done).toBe(false); expect(w.iceCells).toBeGreaterThan(1500);
    const c = w.cellAt(W / 2, W / 2); expect(c).toBeGreaterThan(0);
  });
  it('bots keep the population up and stay mostly on the ice', () => {
    for (const l of LEVELS) { const w = new World(l, 11, endless); run(w, 60); const alive = w.balls.filter(b => b.alive && b.falling <= 0).length; expect(alive).toBeGreaterThan(l.bots * 0.6); }
  });
  it('is deterministic for a seed', () => {
    const a = new World(LEVELS[1], 42), b = new World(LEVELS[1], 42); run(a, 20); run(b, 20);
    expect(a.balls.map(x => Math.round(x.m))).toEqual(b.balls.map(x => Math.round(x.m)));
  });
  it('the player starts safe', () => {
    const w = new World(LEVELS[2], 2), me = w.addPlayer('You', 0); expect(me.safe).toBeGreaterThan(2); expect(w.edgeGap(me.x, me.y, 300)).toBeGreaterThan(100); expect(CELL).toBeGreaterThan(0);
  });
  it('a broken-off chunk drifts out to sea and carries whoever is on it', () => {
    const w = bare(), b = w.add({ x: W / 2 + 1250, y: W / 2, m: 160 }); b.thr = 0; b.safe = 99; w.startCrack(b);
    run(w, WARN + 0.3); expect(w.chunks.length).toBe(1); const x0 = b.x;
    run(w, 0.6); expect(b.x).toBeGreaterThan(x0 + 20);
    run(w, SINK); expect(w.chunks.length).toBe(0);
  });
  it('in Endless, bots leave a newcomer alone at first', () => {
    const e = new World(LEVELS[2], 3, endless).addPlayer('You', 0), t = new World(LEVELS[2], 3, timed).addPlayer('You', 0);
    expect(e.grace).toBe(25); expect(t.grace).toBe(0); expect(new World(LEVELS[1], 3, endless).addPlayer('You', 0).grace).toBe(40);
  });
  it('the Lagoon is a ring with an island, joined by bridges, and Endless never freezes the lagoon over', () => {
    const w = new World(easy, 4, endless, FLOES[1]);
    expect(w.solid(W / 2, W / 2)).toBe(true); expect(w.solid(W / 2 + 1200, W / 2) || w.solid(W / 2 - 1200, W / 2)).toBe(true);
    const ring = (r: number) => { let n = 0; for (let a = 0; a < 360; a++) if (w.solid(W / 2 + Math.cos(a * Math.PI / 180) * r, W / 2 + Math.sin(a * Math.PI / 180) * r)) n++; return n; };
    expect(ring(560)).toBeGreaterThan(5); expect(ring(560)).toBeLessThan(110);
    run(w, 200); expect(ring(560)).toBeLessThan(120);
  });

  it('Timed ends at once as a win when you are the last snowball, and not while rivals can still come back', () => {
    const w = new World(LEVELS[1], 5, MODES[0]), me = w.addPlayer('P', 0); me.safe = 999;
    const wins = () => { let n = 0; for (let i = 0; i < 30; i++) { w.step(1 / 60); n += w.events.filter(e => e.type === 'win').length; } return n; };
    // early on, emptied bots come back, so no win yet
    for (const b of w.balls) if (b.bot) { b.alive = false; (w as any).respawn.push(w.time + 2); }
    expect(wins()).toBe(0); expect(w.done).toBe(false);
    // in the last 45 s nobody returns: clearing the field wins straight away, with time left on the clock
    w.left = 40; for (const b of w.balls) if (b.bot) { b.alive = false; (w as any).respawn.push(w.time + 0.1); }
    expect(wins()).toBe(1); expect(w.done).toBe(true); expect(w.left).toBeGreaterThan(39);
  });
  it('Endless never declares a win: rivals keep arriving', () => {
    const w = new World(LEVELS[1], 5, MODES[1]), me = w.addPlayer('P', 0); me.safe = 999;
    for (const b of w.balls) if (b.bot) { b.alive = false; (w as any).respawn.push(w.time + 1); }
    let n = 0; for (let i = 0; i < 300; i++) { w.step(1 / 60); n += w.events.filter(e => e.type === 'win').length; }
    expect(n).toBe(0); expect(w.balls.filter(b => b.bot && b.alive).length).toBeGreaterThan(0);
  });
});
