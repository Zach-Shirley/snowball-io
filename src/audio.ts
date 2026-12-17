// All sound is synthesised with Web Audio: a sleigh-bell waltz, crunchy snow, thumps, splashes and cracking ice.
let ctx: AudioContext | null = null, master: GainNode, music: GainNode, fx: GainNode;
export type SoundMode = 'all' | 'effects' | 'off';
let sound: SoundMode = 'all', tense = false, playing = false, next = 0, step = 0;
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);

export function initAudio() {
  if (!ctx) {
    const AC = window.AudioContext || (window as any).webkitAudioContext; if (!AC) return;
    ctx = new AC(); master = ctx.createGain(); music = ctx.createGain(); fx = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    music.connect(master); fx.connect(master); master.connect(comp); comp.connect(ctx.destination);
    master.gain.value = 0.7; setSound(sound); setInterval(schedule, 60);
  }
  if (ctx.state !== 'running') ctx.resume();
}
export function setSound(m: SoundMode) { sound = m; if (ctx) { music.gain.value = m === 'all' ? 0.45 : 0; fx.gain.value = m === 'off' ? 0 : 0.8; } }
export function setTense(f: boolean) { tense = f; }
export function setPlaying(p: boolean) { playing = p; }
export function suspend(h: boolean) { if (ctx) { if (h) ctx.suspend(); else ctx.resume(); } }

function note(t: number, f: number, dur: number, vol: number, type: OscillatorType, bus: AudioNode, f2 = f) {
  const o = ctx!.createOscillator(), g = ctx!.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (f2 !== f) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.02);
}
let hiss: AudioBuffer | null = null;
function noise(t: number, dur: number, vol: number, freq: number, bus: AudioNode, type: BiquadFilterType = 'bandpass') {
  if (!hiss) { hiss = ctx!.createBuffer(1, ctx!.sampleRate, ctx!.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = ctx!.createBufferSource(), f = ctx!.createBiquadFilter(), g = ctx!.createGain();
  s.buffer = hiss; f.type = type; f.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.3, dur);
}
const bell = (t: number, n: number, v: number, bus: AudioNode = music) => { const f = hz(n); note(t, f, 0.9, v, "sine", bus); note(t, f * 2.76, 0.25, v * 0.3, "sine", bus); note(t, f * 5.4, 0.1, v * 0.12, "sine", bus); };
const jingle = (t: number, v: number) => { noise(t, 0.07, v, 9000, music, 'highpass'); noise(t + 0.03, 0.05, v * 0.6, 7000, music, 'highpass'); };

// a 3/4 waltz in D: D, Bm, G, A ... the melody climbs on the bells
const ROOTS = [50, 47, 43, 45, 50, 47, 43, 45];
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16];
const TUNE = [4, -1, 3, 2, -1, 1, 0, -1, 1, 2, -1, -1, 5, -1, 4, 3, -1, 2, 1, -1, 2, 3, -1, -1];
function schedule() {
  if (!ctx || ctx.state !== 'running' || !playing) { next = 0; return; }
  if (!next || next < ctx.currentTime - 0.3) next = ctx.currentTime + 0.05;
  while (next < ctx.currentTime + 0.18) {
    const s8 = 60 / (tense ? 152 : 126) / 2, i = step % 6, bar = Math.floor(step / 6);
    if (sound === 'all') {
      const r = ROOTS[bar % 8] - (tense && bar % 2 ? 1 : 0), k = TUNE[step % 24];
      if (k >= 0) bell(next, 74 + SCALE[(k + (bar % 8 >= 4 ? 1 : 0)) % 8], tense ? 0.11 : 0.14);
      if (i === 0) note(next, hz(r - 12), s8 * 2.6, 0.26, 'triangle', music);
      if (i === 2 || i === 4) { note(next, hz(r + 4 + (r === 47 ? -1 : 0)), s8 * 1.2, 0.07, 'triangle', music); note(next, hz(r + 7), s8 * 1.2, 0.07, 'triangle', music); }
      if (i % 2 === 0) jingle(next, tense ? 0.09 : 0.06);
      if (tense && i === 3) note(next, 90, 0.12, 0.3, 'sine', music, 40);
    }
    next += s8; step++;
  }
}

let lastHit = 0, lastCrunch = 0;
const go = (f: (t: number) => void) => { if (ctx && ctx.state === 'running' && sound !== 'off') f(ctx.currentTime); };
export const sfx = {
  crunch: (v = 1) => go(t => { if (t - lastCrunch < 0.09) return; lastCrunch = t; noise(t, 0.06, 0.08 * v, 1800 + Math.random() * 900, fx); }),
  thump: (v = 1) => go(t => { if (t - lastHit < 0.06) return; lastHit = t; note(t, 120 + 60 * v, 0.16, 0.3 * v + 0.12, 'sine', fx, 50); noise(t, 0.09, 0.22 * v + 0.08, 700, fx); }),
  ram: () => go(t => { noise(t, 0.25, 0.3, 1200, fx, 'lowpass'); note(t, 180, 0.2, 0.22, 'triangle', fx, 360); }),
  splash: (v = 1) => go(t => { noise(t, 0.5, 0.35 * v, 900, fx, 'lowpass'); note(t, 500, 0.3, 0.16 * v, 'sine', fx, 90); noise(t + 0.15, 0.4, 0.12 * v, 3000, fx); }),
  warn: () => go(t => { for (let i = 0; i < 4; i++) noise(t + i * 0.05 + Math.random() * 0.03, 0.03, 0.18, 4200, fx); }),
  crack: () => go(t => { noise(t, 0.08, 0.5, 2500, fx); note(t, 70, 0.6, 0.35, 'sawtooth', fx, 35); noise(t + 0.05, 0.5, 0.25, 300, fx, 'lowpass'); }),
  ko: () => go(t => [74, 78, 81, 86].forEach((n, i) => note(t + i * 0.06, hz(n), 0.35, 0.18, 'sine', fx))),
  tick: () => go(t => note(t, 1320, 0.07, 0.2, 'sine', fx)),
  die: () => go(t => { note(t, 520, 0.8, 0.35, 'triangle', fx, 60); noise(t + 0.1, 0.6, 0.3, 600, fx, 'lowpass'); }),
  star: () => go(t => [74, 78, 81, 86, 90].forEach((n, i) => bell(t + i * 0.09, n, 0.2, fx))),
  bellEnd: () => go(t => [86, 81, 78, 74].forEach((n, i) => bell(t + i * 0.18, n, 0.25, fx))),
};
