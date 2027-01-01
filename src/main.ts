import './style.css';
import { World, LEVELS, MODES, FLOES, COLORS, W, RAM_CD, RAM_MIN, FINDS, radiusOf, type Ball, type Level, type Mode, type Floe } from './world';
import { Renderer } from './render';
import { HATS, BADGES, hatIndex, unlockOf } from './meta';
import { initAudio, setSound, setTense, setPlaying, suspend, sfx, type SoundMode } from './audio';

const clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem('snowball-io.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem('snowball-io.' + k, JSON.stringify(v)); } catch { /* storage blocked */ } },
};
const seed = () => (Math.random() * 1e9) | 0;
const R = new Renderer($<HTMLCanvasElement>('scene'));
// every saved value is checked, so a save from any version (or a broken one) still loads
let level: Level = LEVELS.find(l => l.id === store.get('level', 'normal')) ?? LEVELS[1];
let mode: Mode = MODES.find(m => m.id === store.get('mode', 'timed')) ?? MODES[0];
let color = clamp(Number(store.get('color', 4)) | 0, 0, COLORS.length - 1);
let sound: SoundMode = (['all', 'effects', 'off'] as const).find(s => s === store.get('sound', 'all')) ?? 'all';
// keep only well-formed entries, so a damaged save can't grant anything
const clean = (v: unknown) => { const o: Record<string, number> = {}; if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) if (typeof x === 'number' && isFinite(x) && x > 0) o[k] = x; return o; };
let best = clean(store.get('best', {}));
let games = Number(store.get('games', 0)) || 0;
let ramsAll = Number(store.get('rams', 0)) || 0; // lifetime rams, for a badge
let badges = clean(store.get('badges', {}));
let hat = String(store.get('hat', 'none'));
const owned = (id: string) => { const u = unlockOf(id); return id === 'none' || (!!u && !!badges[u.id]); };
if (!HATS.some(h => h.id === hat) || !owned(hat)) hat = 'none';
let floe: Floe = FLOES.find(f => f.id === store.get('map', 'floe')) ?? FLOES[0];
// the Daily: one seeded Timed round per calendar day, the same floe and bots for everyone
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayNo = (s: string) => Math.floor(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5);
const dailyFloe = (s: string) => FLOES[dayNo(s) % FLOES.length];
let daily = '', saved: { mode: Mode; level: Level; floe: Floe } | null = null;
let dailies = store.get<Record<string, number>>('dailies', {}); if (!dailies || typeof dailies !== 'object') dailies = {};
/** saves from before maps keep their plain mode:level keys for the Floe */
const bestKey = (m = mode, l = level) => daily ? `daily:${daily}` : `${m.id}:${l.id}${floe.id === 'floe' ? '' : ':' + floe.id}`;
const label = () => daily ? 'today’s Daily' : `${mode.name} · ${level.name}${floe.id === 'floe' ? '' : ' · ' + floe.name}`;

let world = new World(level, seed(), mode, floe), me: Ball | null = null;
let state: 'menu' | 'play' | 'dying' | 'over' | 'paused' = 'menu';
let topSince = -1, prevTop: Ball | null = null, brokeNear = -9, deadAt = 0, focus = { x: W / 2, y: W / 2, r: 60 }, milestone = 0, lastTick = 0, killer = '', hold = 0, topped = 9, timeUp = false, won = false, why = '', showdown = false, rivalsLeft = -1;
let koTimes: number[] = [], chased = -1, runBadges: string[] = [], bestRank = 99;
// Timed rounds let you roll back in after a fall; these carry over between lives
let bank = { kos: 0, rams: 0, peak: 0, falls: 0, born: 0 }, backAt = 0;
const kos = () => bank.kos + (me?.kos ?? 0), rams = () => bank.rams + (me?.rams ?? 0), peak = () => Math.max(bank.peak, me?.peak ?? 0);
const touch = matchMedia('(pointer: coarse)').matches; if (touch) document.body.classList.add('touch');
const fmt = (n: number) => Math.floor(n).toLocaleString('en-US');
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------- menu ----------
// small pictures for the game choices: a clock, a heart for one life, one to three rivals, and the two maps from above
const pic = (inner: string) => `<svg viewBox="0 0 40 40" aria-hidden="true">${inner}</svg>`;
const ballAt = (x: number, y: number, r: number, c: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="#0f2c48" stroke-width="2"/><path d="M${x - r * .7} ${y + r * .45}q${r * .7} ${r * .5} ${r * 1.4} 0" stroke="${c}" stroke-width="2.6" fill="none"/>`;
const SEA = '<circle cx="20" cy="20" r="18" fill="#1f5d8c"/>', ICE = 'fill="#eaf6fd" stroke="#0f2c48" stroke-width="1.6"';
const PICS: Record<string, string> = {
  timed: pic('<circle cx="20" cy="22" r="14" fill="#fff" stroke="#0f2c48" stroke-width="3"/><path d="M20 14v8l6 4M16 4h8" stroke="#0f2c48" stroke-width="3" fill="none" stroke-linecap="round"/>'),
  endless: pic('<path d="M20 34C4 23 6 9 14 9c4 0 6 4 6 5 0-1 2-5 6-5 8 0 10 14-6 25z" fill="#e5484d" stroke="#0f2c48" stroke-width="3" stroke-linejoin="round"/>'),
  easy: pic(ballAt(20, 21, 9, '#2f9e5b')),
  normal: pic(ballAt(12, 17, 8, '#e08a1e') + ballAt(26, 25, 9, '#e08a1e')),
  hard: pic(ballAt(11, 15, 7.5, '#d4373c') + ballAt(29, 15, 7.5, '#d4373c') + ballAt(20, 27, 9, '#d4373c')),
  floe: pic(`${SEA}<circle cx="20" cy="20" r="13" ${ICE}/>`),
  lagoon: pic(`${SEA}<circle cx="20" cy="20" r="15" ${ICE}/><circle cx="20" cy="20" r="9" fill="#1f5d8c" stroke="#0f2c48" stroke-width="1.2"/><path d="M20 20V9M20 20l-9 6M20 20l9 6" stroke="#eaf6fd" stroke-width="3"/><circle cx="20" cy="20" r="4.5" ${ICE}/>`),
};
function menu() {
  $('colors').innerHTML = COLORS.map((c, i) => `<button type="button" style="--c:${c}" class="${i === color ? 'on' : ''}" aria-label="Scarf colour ${i + 1}" aria-pressed="${i === color}" data-i="${i}"><i></i></button>`).join('');
  $('hats').innerHTML = HATS.map((h, i) => { const u = unlockOf(h.id), ok = owned(h.id);
    return `<button type="button" class="${h.id === hat ? 'on' : ''}${ok ? '' : ' locked'}" data-h="${h.id}" aria-pressed="${h.id === hat}" title="${ok ? h.name : `${h.name}: earn the “${u?.name}” badge`}"><canvas width="64" height="64" data-k="${i}"></canvas>${ok ? '' : '<b aria-hidden="true">🔒</b>'}<span>${h.name}</span></button>`; }).join('');
  for (const cv of $('hats').querySelectorAll('canvas')) R.swatch(cv as HTMLCanvasElement, color, +(cv as HTMLElement).dataset.k!);
  for (const id of ['preview', 'preview2']) R.swatch($<HTMLCanvasElement>(id), color, hatIndex(hat));
  const opt = (on: boolean, key: string, id: string, pic: string, name: string, line: string) => `<button type="button" class="${on ? 'on' : ''}" aria-pressed="${on}" data-${key}="${id}">${pic}<b>${name}</b><small>${line}</small></button>`;
  $('modes').innerHTML = MODES.map(m => opt(m === mode, 'm', m.id, PICS[m.id], m.name, m.short)).join('');
  $('levels').innerHTML = LEVELS.map(l => opt(l === level, 'l', l.id, PICS[l.id], l.name, l.short)).join('');
  $('floes').innerHTML = FLOES.map(f => opt(f === floe, 'f', f.id, PICS[f.id], f.name, f.short)).join('');
  $('setup-btn').innerHTML = `<span class="pics">${PICS[mode.id]}${PICS[level.id]}${PICS[floe.id]}</span><span><b>${mode.name} · ${level.name} · ${floe.name}</b><small>Change game</small></span>`;
  const b = best[bestKey()];
  $('best').textContent = b ? `Your best on ${label()}: ${fmt(b)}` : '';
  const d = today(), db = best[`daily:${d}`];
  $('daily').innerHTML = `Daily · ${dailyFloe(d).name}<small>${db ? `today’s best ${fmt(db)}` : 'Timed · Normal · same floe for everyone'}</small>`;
  $('badges-btn').textContent = `Badges ${BADGES.filter(s => badges[s.id]).length}/${BADGES.length}`;
}
const fresh = () => { world = new World(level, seed(), mode, floe); R.reset(); menu(); };
$('floes').onclick = e => { const b = (e.target as HTMLElement).closest('button'); if (b) { floe = FLOES.find(f => f.id === b.dataset.f)!; store.set('map', floe.id); fresh(); } };
$('colors').onclick = e => { const b = (e.target as HTMLElement).closest('button'); if (b) { color = +b.dataset.i!; store.set('color', color); menu(); } };
$('hats').onclick = e => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; const id = b.dataset.h!;
  if (owned(id)) { hat = id; store.set('hat', hat); menu(); $('hat-note').textContent = ''; } else { const u = unlockOf(id); $('hat-note').innerHTML = `🔒 <b>${HATS[hatIndex(id)].name}:</b> ${u?.desc}`; } };
$('modes').onclick = e => { const b = (e.target as HTMLElement).closest('button'); if (b) { mode = MODES.find(m => m.id === b.dataset.m)!; store.set('mode', mode.id); fresh(); } };
$('levels').onclick = e => { const b = (e.target as HTMLElement).closest('button'); if (b) { level = LEVELS.find(l => l.id === b.dataset.l)!; store.set('level', level.id); fresh(); } };
const ICON = (on: boolean) => `<svg class="ic" viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/>${on ? '<path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a9 9 0 0 1 0 12"/>' : '<path d="M17 9l5 6M22 9l-5 6"/>'}</svg>`;
function paintSound() { const s = `Sound: ${{ all: 'All', effects: 'Effects', off: 'Off' }[sound]}`; $('sound-btn').textContent = s; $('p-sound').textContent = s; $('mute').innerHTML = ICON(sound !== 'off'); }
function chooseSound(m: SoundMode) { sound = m; store.set('sound', m); setSound(m); initAudio(); paintSound(); }
const cycle = () => chooseSound(sound === 'all' ? 'effects' : sound === 'effects' ? 'off' : 'all');
$('sound-btn').onclick = cycle; $('p-sound').onclick = cycle;
$('mute').onclick = () => { chooseSound(sound === 'off' ? 'all' : 'off'); toast(sound === 'off' ? 'Sound off' : 'Sound on', 1200); $('mute').blur(); };
$('how-btn').onclick = () => show('how');
$('how-close').onclick = () => show('menu');
$('look-btn').onclick = () => { $('hat-note').textContent = HATS.every(h => owned(h.id)) ? '' : 'Tap a locked hat to see how to earn it.'; show('look'); };
$('look-close').onclick = () => show('menu');
$('setup-btn').onclick = () => show('setup');
$('setup-close').onclick = () => show('menu');
$('badges-btn').onclick = () => { book(); show('book'); };
$('book-close').onclick = () => show(me && state === 'over' ? 'over' : 'menu');
$('o-badges').onclick = () => { book(); show('book'); };

function book() {
  const got = BADGES.filter(s => badges[s.id]).length;
  $('book-n').textContent = `${got} of ${BADGES.length} earned`;
  $('book-list').innerHTML = BADGES.map(s => { const on = !!badges[s.id], h = s.hat ? HATS[hatIndex(s.hat)].name : '';
    return `<li class="${on ? 'got' : ''}"><i>${s.icon}</i><div><b>${s.name}</b><span>${s.desc}</span>${h ? `<em>${on ? 'Unlocked' : 'Unlocks'}: ${h}</em>` : ''}</div></li>`; }).join('');
}

function show(id: string | null) { for (const o of ['menu', 'look', 'setup', 'how', 'over', 'paused', 'book']) $(o).hidden = o !== id; }
function startDaily() {
  if (state === 'play' || state === 'paused') return;
  if (!daily) saved = { mode, level, floe };
  daily = today(); mode = MODES[0]; level = LEVELS[1]; floe = dailyFloe(daily);
  dailies = { ...dailies, [daily]: 1 }; store.set('dailies', dailies);
  start(dayNo(daily) * 7919 + 13);
  if (Object.keys(dailies).length >= 3) earn('regular');
}
function endDaily() { if (daily && saved) { ({ mode, level, floe } = saved); } daily = ''; saved = null; }
function start(fixed?: number) {
  if (state === 'play' || state === 'paused') return;
  if (fixed === undefined && daily) return startDaily(); // "Play again" after a Daily replays it
  (document.activeElement as HTMLElement | null)?.blur();
  initAudio(); setSound(sound);
  world = new World(level, typeof fixed === 'number' ? fixed : seed(), mode, floe); R.reset(); toastEnd = 0;
  me = world.addPlayer('You', color, hatIndex(hat));
  bank = { kos: 0, rams: 0, peak: 0, falls: 0, born: world.time }; backAt = 0; milestone = 0; lastTick = 0; killer = ''; why = ''; hold = 0; topped = 9; shown = 0; state = 'play'; pointer.on = false; timeUp = false; won = false; showdown = false; rivalsLeft = -1; R.hunt = false; $('rivals').hidden = true; runBadges = []; koTimes = []; chased = -1; bestRank = 99; stickEnd();
  R.frame(me.x, me.y, radiusOf(me.m));
  games++; store.set('games', games);
  show(null); $('hud').hidden = false; $('banner').classList.remove('show'); setTense(false); setPlaying(true); boardT = 0; paintFinds();
  topSince = -1; prevTop = null;
  if (!mode.round) setTimeout(() => { if (state === 'play') toast(`Newcomer: the bots leave you alone for ${Math.round(me?.grace ?? 40)} s. Grow fast!`, 3400); }, 900);
  tips = games > 4 ? [] : [
    [mode.round ? 0.4 : 4.6, touch ? 'Drag anywhere to roll' : 'Roll with the mouse (or WASD)'],
    [mode.round ? 4 : 9, 'Roll over white snow to grow'],
    [mode.round ? 7.6 : 12.6, FIND_TIP],
    [mode.round ? 12 : 16.4, touch ? 'RAM to charge. Shove smaller snowballs into the sea!' : 'Click or Space to RAM. Shove smaller snowballs into the sea!'],
    [mode.round ? 18 : 20.2, 'Red ring = heavier than you. Keep away from the edge near those'],
  ];
}
function over() {
  state = 'over'; if (!me) return;
  const size = Math.floor(peak()), key = bestKey(), old = best[key] ?? 0, rec = size > old;
  if (rec) { best = { ...best, [key]: size }; store.set('best', best); }
  const place = world.board.indexOf(me) + 1;
  $('why').textContent = won ? `You win! Last snowball on the ice with ${clock(world.left)} to spare` : timeUp && !place ? 'Time! You were in the sea at the bell' : timeUp && me.alive ? (place === 1 ? 'Time! You’re the biggest snowball' : `Time! You finished #${place}`) : why || 'Game over';
  $('o-size').textContent = fmt(size); $('o-rank').textContent = timeUp && place ? '#' + place : bestRank < 99 ? '#' + bestRank : '-'; $('o-rank-l').textContent = timeUp && place ? 'final rank' : 'best rank';
  $('o-kos').textContent = '' + kos(); $('o-rams').textContent = '' + rams();
  $('o-time').textContent = clock(world.time - bank.born);
  $('o-best').textContent = rec ? (old ? `New best on ${label()}! It was ${fmt(old)}.` : `Your first score on ${label()}!`) : `Best on ${label()}: ${fmt(old)}`;
  $('o-new').innerHTML = runBadges.map(id => { const s = BADGES.find(q => q.id === id)!; return `<li><i>${s.icon}</i>${s.name}</li>`; }).join('') + runBadges.map(id => BADGES.find(q => q.id === id)!.hat).filter(h => h && h !== hat).map(h => `<li><button type="button" data-wear="${h}"><canvas width="72" height="72"></canvas>Wear the ${HATS[hatIndex(h!)].name.toLowerCase()}</button></li>`).join('');
  for (const b of $('o-new').querySelectorAll<HTMLElement>('[data-wear]')) { R.swatch(b.firstElementChild as HTMLCanvasElement, color, hatIndex(b.dataset.wear!)); b.onclick = () => { hat = b.dataset.wear!; store.set('hat', hat); menu(); for (const o of $('o-new').querySelectorAll<HTMLElement>('[data-wear]')) o.classList.toggle('on', o === b); }; }
  $('o-new').hidden = !runBadges.length;
  $('hud').hidden = true; show('over'); setPlaying(false); if (rec && old) sfx.star();
}
/** Timed: back onto the ice as a fresh snowball, with your KOs and best size kept */
function rollBack() {
  if (!me) return;
  bank = { kos: kos(), rams: rams(), peak: peak(), falls: bank.falls + 1, born: bank.born };
  me = world.addPlayer('You', color, hatIndex(hat)); backAt = 0; state = 'play'; shown = 0; topped = 9; chased = -1;
  paintFinds(); R.frame(me.x, me.y, radiusOf(me.m)); toast('Back on the ice! Your knock-offs still count', 2200);
}
function toMenu() { endDaily(); state = 'menu'; me = null; setPlaying(false); $('hud').hidden = true; show('menu'); fresh(); }
// you can also pause during the Timed roll-back countdown; it waits for you
let pausedFrom: 'play' | 'dying' = 'play', backLeft = 0;
function pause() { if (state !== 'play' && !(state === 'dying' && backAt && !timeUp)) return; pausedFrom = state; if (state === 'dying') backLeft = Math.max(0, backAt - performance.now()); state = 'paused'; setPlaying(false); stickEnd(); keys.clear(); show('paused'); }
function resume() { if (state !== 'paused') return; state = pausedFrom; if (state === 'dying') { backAt = performance.now() + Math.max(backLeft, 800); show(null); setPlaying(true); last = performance.now(); return; } initAudio(); setPlaying(true); show(null); last = performance.now(); (document.activeElement as HTMLElement | null)?.blur(); }
$('play').onclick = $('setup-play').onclick = () => { endDaily(); start(); }; $('daily').onclick = startDaily; $('again').onclick = () => start(); $('to-menu').onclick = toMenu; $('pause').onclick = pause; $('resume').onclick = resume;
$('quit').onclick = () => { if (state === 'paused' && me) { if (pausedFrom !== 'dying') why = 'You stepped off the ice'; backAt = 0; me.alive = false; world.balls = world.balls.filter(b => b !== me); over(); } };
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); suspend(document.hidden); });
// on a computer, a game pauses when the window loses focus or the cursor leaves it (say, onto another monitor)
const hasMouse = matchMedia('(any-pointer: fine)').matches;
const pauseAway = () => { if (hasMouse) pause(); };
addEventListener('blur', pauseAway);
// the cursor leaving pauses only after a full second outside (brushing the window edge or tab bar doesn't), and never while steering by keyboard
let awayT = 0;
const stopAway = () => { window.clearTimeout(awayT); awayT = 0; };
const keySteer = () => [...keys].some(k => /^(Arrow|Key[WASD]$)/.test(k));
document.documentElement.addEventListener('mouseleave', () => { stopAway(); if (hasMouse && !keySteer()) awayT = window.setTimeout(() => { awayT = 0; if (!keySteer()) pauseAway(); }, 1000); });
document.documentElement.addEventListener('mouseenter', () => { stopAway(); });
window.addEventListener('mousemove', (e) => { if (awayT && e.clientX >= 0 && e.clientY >= 0 && e.clientX < innerWidth && e.clientY < innerHeight) stopAway(); });
window.addEventListener('blur', stopAway);
// full screen: a button on the menu and pause card where the browser allows it; leaving full screen pauses
const fsBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.fs-btn'));
const paintFs = () => { for (const b of fsBtns) { b.hidden = !document.fullscreenEnabled; b.textContent = document.fullscreenElement ? '⛶ Leave full screen' : '⛶ Full screen'; } };
for (const b of fsBtns) b.onclick = () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); b.blur(); };
document.addEventListener('fullscreenchange', () => { paintFs(); if (!document.fullscreenElement) pause(); });
paintFs();

// ---------- badges ----------
function earn(id: string) {
  if (badges[id]) return;
  const s = BADGES.find(q => q.id === id); if (!s) return;
  badges = { ...badges, [id]: Date.now() }; store.set('badges', badges); runBadges.push(id);
  const h = s.hat ? HATS[hatIndex(s.hat)].name : '';
  if (state === 'play' || state === 'dying') { toast(`${s.icon} Badge: ${s.name}${h ? ` · ${h} unlocked` : ''}`, 3200); sfx.star(); }
}

// ---------- input ----------
const pointer = { x: 0, y: 0, on: false }, keys = new Set<string>();
let stickId = -1, sx = 0, sy = 0, kx = 0, ky = 0;
const stick = $('stick'), knob = $('knob'), scene = $('scene');
function stickEnd() { stickId = -1; kx = ky = 0; stick.hidden = true; }
function doRam() { if (state === 'play' && me) { aim(); if (world.ram(me)) { ramsAll++; store.set('rams', ramsAll); if (ramsAll >= 100) earn('ram100'); sfx.ram(); navigator.vibrate?.(15); R.puff(me.x - me.dx * radiusOf(me.m), me.y - me.dy * radiusOf(me.m), 8, 160, 9); } } }
// Phones: native touch events where the browser has them (iOS Safari and in-app browsers handle these most
// dependably); pointer events for the mouse, and for touch only where touch events don't exist.
const touchEv = 'ontouchstart' in window;
function stickDown(id: number, x: number, y: number) {
  document.body.classList.add('touch');
  if (stickId >= 0) { doRam(); return; } // a second finger rams
  stickId = id; sx = x; sy = y; kx = ky = 0; pointer.on = false;
  stick.hidden = false; stick.style.left = sx + 'px'; stick.style.top = sy + 'px'; knob.style.transform = '';
}
function stickMove(x: number, y: number) {
  kx = x - sx; ky = y - sy; const d = Math.hypot(kx, ky);
  if (d > 56) { sx += kx * (1 - 56 / d); sy += ky * (1 - 56 / d); kx *= 56 / d; ky *= 56 / d; stick.style.left = sx + 'px'; stick.style.top = sy + 'px'; } // the stick follows the thumb
  knob.style.transform = `translate(${kx}px, ${ky}px)`;
}
scene.addEventListener('pointerdown', e => {
  if (state !== 'play') return; e.preventDefault(); initAudio();
  if (e.pointerType === 'mouse') { pointer.x = e.clientX; pointer.y = e.clientY; pointer.on = true; if (e.button === 0) doRam(); return; }
  if (touchEv) return;
  stickDown(e.pointerId, e.clientX, e.clientY);
  try { scene.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
});
addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse') { pointer.x = e.clientX; pointer.y = e.clientY; pointer.on = true; return; }
  if (!touchEv && e.pointerId === stickId) stickMove(e.clientX, e.clientY);
});
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => { if (!touchEv && (e as PointerEvent).pointerId === stickId) stickEnd(); });
if (touchEv) {
  const T = 1e6; // keep touch ids apart from pointer ids
  scene.addEventListener('touchstart', e => { if (state !== 'play') return; e.preventDefault(); initAudio(); for (const t of Array.from(e.changedTouches)) stickDown(T + t.identifier, t.clientX, t.clientY); }, { passive: false });
  addEventListener('touchmove', e => { if (state === 'play' || state === 'dying') e.preventDefault(); for (const t of Array.from(e.changedTouches)) if (T + t.identifier === stickId) stickMove(t.clientX, t.clientY); }, { passive: false });
  for (const ev of ['touchend', 'touchcancel']) addEventListener(ev, e => { for (const t of Array.from((e as TouchEvent).changedTouches)) if (T + t.identifier === stickId) stickEnd(); });
  $('ram').addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); initAudio(); doRam(); }, { passive: false });
}
$('ram').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); if (touchEv && e.pointerType !== 'mouse') return; initAudio(); doRam(); });
scene.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('blur', () => keys.clear());
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const a = document.activeElement, onButton = a instanceof HTMLButtonElement && a.offsetParent !== null;
  if (state === 'play') {
    if (/^Arrow|^Space$/.test(e.code)) e.preventDefault();
    if (e.code === 'Space' && !e.repeat) doRam();
    if (e.code === 'KeyP' || e.code === 'Escape') { pause(); return; }
    if (e.code === 'KeyM' && !e.repeat) $('mute').click();
    if (/^(Arrow|Key[WASD]$)/.test(e.code)) { keys.add(e.code); pointer.on = false; }
  } else if (state === 'dying') { if (e.code === 'KeyP' || e.code === 'Escape') pause();
  } else if (state === 'paused') { if (e.code === 'KeyP' || e.code === 'Escape') resume(); }
  else if (e.code === 'Escape' && ['how', 'book', 'look', 'setup'].some(id => !$(id).hidden)) $('book-close').click();
  else if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat && !onButton && $('how').hidden && $('book').hidden && $('look').hidden) { e.preventDefault(); start(); }
});
addEventListener('keyup', e => keys.delete(e.code));

function aim() {
  if (!me || me.falling > 0) return;
  const has = (...k: string[]) => k.some(q => keys.has(q)) ? 1 : 0;
  const ax = has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft'), ay = has('KeyS', 'ArrowDown') - has('KeyW', 'ArrowUp');
  const go = (x: number, y: number, thr: number) => { const d = Math.hypot(x, y); if (d < 0.01) { me!.thr = 0; return; } me!.dx = x / d; me!.dy = y / d; me!.thr = thr; };
  if (ax || ay) go(ax, ay, 1);
  else if (stickId >= 0) go(kx, ky, clamp((Math.hypot(kx, ky) - 5) / 34, 0, 1));
  else if (pointer.on) { const p = R.toWorld(pointer.x, pointer.y), dx = p.x - me.x, dy = p.y - me.y, d = Math.hypot(dx, dy), r = radiusOf(me.m); go(dx, dy, clamp((d - r * 0.3) / (r * 2 + 60), 0, 1)); }
  else me.thr = 0;
}

// ---------- HUD ----------
const FIND_TIP = 'Roll over things in the ice: they stick, and help until you fall in';
let tips: [number, string][] = [], toastEnd = 0, boardT = 0, shown = 0, warnEnd = 0;
function toast(s: string, ms = 3000) { $('toast').textContent = s; $('toast').classList.add('show'); toastEnd = performance.now() + ms; }
function banner(big: string, small: string) { const b = $('banner'); b.innerHTML = `${big}<small>${small}</small>`; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); }
const map = $<HTMLCanvasElement>('map').getContext('2d')!;
function hud(dt: number) {
  const now = performance.now();
  if (now > toastEnd) $('toast').classList.remove('show');
  $('warnbar').classList.toggle('show', now < warnEnd);
  if (tips[0]?.[1] === FIND_TIP && me?.stuck.some(Boolean)) tips.shift(); // already found out
  if (me && state === 'play' && tips.length && world.time - me.born > tips[0][0] && now > toastEnd - 300) toast(tips.shift()![1], 3600); // never over a message still being read
  if (mode.round) { const s = Math.ceil(world.left); $('clock').textContent = clock(s); $('clock').classList.toggle('low', s <= 15); }
  else $('clock').textContent = me ? clock(world.time - me.born) : '';
  if (!me) return;
  const n = Math.floor(me.m), el = $('size');
  if (n > shown && shown && state === 'play' && n % 5 === 0) { el.classList.remove('up'); void el.offsetWidth; el.classList.add('up'); } shown = n;
  el.textContent = fmt(me.m); $('kos').textContent = '' + kos();
  // Timed showdown: in the last 45 s rivals stop rolling back, so count them down; clear the ice to win early
  if (mode.round && world.left <= 45 && !timeUp && (state === 'play' || state === 'dying')) {
    if (!showdown) { showdown = true; banner('Showdown!', 'Rivals stop rolling back. Clear the ice to win'); sfx.star(); }
    const n = world.balls.filter(b => b.bot && b.alive && b.falling <= 0).length, box = $('rivals');
    if (n !== rivalsLeft) {
      box.hidden = false; box.textContent = n === 1 ? '⚔ 1 rival left' : `⚔ ${n} rivals left`; box.classList.toggle('few', n <= 3);
      if (rivalsLeft > n) { box.classList.remove('drop'); void box.offsetWidth; box.classList.add('drop'); if (n === 1 && state === 'play') toast('One rival left! Knock them in to win', 2600); else if (n <= 3 && state === 'play') toast(`${n} rivals left!`, 1600); }
      rivalsLeft = n; R.hunt = n <= 5;
    }
  } else if (timeUp) R.hunt = false;
  const ready = me.ramCd <= 0 && me.m >= RAM_MIN;
  $('ram').classList.toggle('off', !ready); $('ramfill').style.height = (me.ramCd / RAM_CD * 100).toFixed(0) + '%';
  boardT -= dt; if (boardT > 0) return; boardT = 0.25;
  const L = world.board, i = L.indexOf(me), rows = R.w < 561 ? 5 : 8;
  if (i >= 0) { $('rank').textContent = `#${i + 1} of ${L.length}`; if (world.time - me.born > 1) {
    bestRank = Math.min(bestRank, i + 1);
    if (i < 3 && i < topped && state === 'play' && world.time - me.born > 4) { topped = i; toast(i ? `You’re #${i + 1}!` : 'You’re the biggest! Keep away from the edge', 2200); sfx.star(); if (!i && level.id === 'hard') earn('hardcrown'); }
  } }
  const row = (b: Ball, k: number, x = '') => `<li class="${b === me ? 'me ' : ''}${x}"><span class="n">${k ? k + 1 : '👑'}</span><i style="background:${COLORS[b.color]}"></i><span>${b.name}</span><span class="sc">${fmt(b.m)}</span></li>`;
  $('board').innerHTML = L.slice(0, rows).map((b, k) => row(b, k)).join('') + (i >= rows ? row(me, i, 'gap') : '');
  // minimap: the floe and everyone on it
  const s = 160 / W; map.clearRect(0, 0, 160, 160);
  map.fillStyle = 'rgba(225,242,252,.9)'; const step = 2; // sample the grid coarsely
  for (let j = 0; j < 128; j += step) for (let q = 0; q < 128; q += step) if (world.ice[j * 128 + q]) map.fillRect(q * 1.25, j * 1.25, 2.5, 2.5);
  for (const b of L) { if (b === me) continue; map.fillStyle = b.m > me.m * 1.15 ? '#e8413c' : '#5d7690'; map.beginPath(); map.arc(b.x * s, b.y * s, Math.max(2, radiusOf(b.m) * s), 0, 7); map.fill(); }
  map.fillStyle = '#0f2c48'; map.strokeStyle = '#fff'; map.lineWidth = 2; map.beginPath(); map.arc(me.x * s, me.y * s, Math.max(4.5, radiusOf(me.m) * s), 0, 7); map.fill(); map.stroke();
}

// ---------- loop ----------
const MARKS = [50, 100, 200, 400, 600, 1000, 1500, 2500];
const near = (x: number, y: number) => Math.abs(x - R.cam.x) < R.w / R.cam.z && Math.abs(y - R.cam.y) < R.h / R.cam.z;
/** the four finds, bright once they are stuck to you */
const pics: string[] = [];
const findPic = (i: number) => pics[i] ??= R.icon(i).toDataURL();
function paintFinds() { $('finds').innerHTML = FINDS.map((f, i) => `<div class="${me?.stuck[i] ? 'on' : ''}"><img src="${findPic(i)}" alt="">${f.name}</div>`).join(''); }
function events() {
  for (const e of world.events) {
    if (e.type === 'timeup' || e.type === 'win') {
      if ((state === 'play' || (state === 'dying' && backAt)) && me) { won = e.type === 'win'; backAt = 0; timeUp = true; const p = world.board.indexOf(me) + 1;
        if (won) banner('You win!', 'Every rival is in the sea'); else banner('Time!', !p ? 'You were in the sea at the bell' : p === 1 ? 'You’re the biggest!' : `You finished #${p}`);
        sfx.bellEnd(); state = 'dying'; deadAt = performance.now(); setPlaying(false); stickEnd();
        if (me.alive && me.falling <= 0) { earn('bell'); if (won) earn('last'); if (p === 1) { earn('first'); if (level.id === 'hard') earn('hardcrown'); } if (p && p <= 3 && bank.falls > 0) earn('comeback'); if (!bank.falls && level.id !== 'easy') earn('clean'); } }
    } else if (e.type === 'hit') {
      const mine = e.a === me || e.b === me;
      if (e.force > 120 && (mine || near(e.x, e.y))) { const v = clamp(e.force / 500, 0.2, 1); if (mine || e.force > 220) sfx.thump(mine ? v : v * 0.4); R.puff(e.x, e.y, mine ? 7 : 4, 90 + e.force * 0.3, 6 + Math.sqrt(Math.max(e.a.m, e.b.m)) * 0.4); }
      if (mine && e.force > 200) { R.shake = Math.min(10, e.force / 60); navigator.vibrate?.(12); }
    } else if (e.type === 'saved') {
      R.splash(e.x, e.y, radiusOf(e.b.m)); if (e.b === me) { sfx.splash(0.7); sfx.star(); toast('Splash! Your life ring saved you', 2600); R.text(e.x, e.y - radiusOf(e.b.m), 'SAVED!', '#ffd23f'); navigator.vibrate?.(40); paintFinds(); }
    } else if (e.type === 'stick') {
      const f = FINDS[e.kind];
      if (e.b === me && me) { sfx.star(); R.text(me.x, me.y - radiusOf(me.m) - 14, `${f.icon} ${f.name}`.trim(), '#ffd23f'); toast(e.from ? `${f.icon} You took ${e.from.name}’s ${f.name.toLowerCase()}: ${f.tell}` : `${f.icon} ${f.name}: ${f.tell}`.trim(), 2600); paintFinds(); }
    } else if (e.type === 'ram') {
      if (e.b !== me && near(e.b.x, e.b.y)) R.puff(e.b.x - e.b.dx * radiusOf(e.b.m), e.b.y - e.b.dy * radiusOf(e.b.m), 5, 120, 7);
    } else if (e.type === 'fall') {
      const b = e.b, r = radiusOf(b.m);
      if (near(b.x, b.y)) { R.splash(b.x, b.y, r); sfx.splash(b === me ? 1 : clamp(r / 80, 0.2, 0.6)); }
      if (e.by === me && me) {
        sfx.ko(); hold = 0.06; R.text(b.x, b.y - r, `+${Math.round(b.m * 0.3)}`, '#ffd23f'); R.shake = 6; navigator.vibrate?.(25);
        earn('push'); if (b.m > me.m) earn('giant'); if (b === prevTop) earn('topple'); if (kos() >= 10) earn('ten');
        koTimes.push(world.time); koTimes = koTimes.filter(t => world.time - t <= 10); if (koTimes.length >= 3) earn('triple');
        if (!world.events.some(q => q.type === 'stick' && q.b === me && q.from)) toast(`You knocked ${b.name} into the sea!`, 1800);
      }
      if (b === me) {
        killer = e.by?.name ?? ''; why = e.by ? `${e.by.name} knocked you into the sea` : (chased >= 0 && world.time - chased < 6) || world.time - brokeNear < 3 ? 'The ice broke under you' : 'You rolled off the edge';
        state = 'dying'; deadAt = performance.now(); focus = { x: b.x, y: b.y, r }; sfx.die(); R.shake = 12; stickEnd(); navigator.vibrate?.(80);
        if (mode.round && world.left > 15) { backAt = deadAt + 3000; banner('Splash!', `${why}. Back in 3…`); } else { backAt = 0; setPlaying(false); }
      }
    } else if (e.type === 'warn') {
      if (me && state === 'play') {
        const d = Math.hypot(e.x - me.x, e.y - me.y);
        if (e.target === me || d < radiusOf(me.m) + 500) { warnEnd = performance.now() + 2400; sfx.warn(); navigator.vibrate?.([20, 40, 20]); if (e.target === me) chased = world.time; }
        else if (near(e.x, e.y)) sfx.warn();
      }
    } else if (e.type === 'break') {
      if (me && Math.hypot(e.x - me.x, e.y - me.y) < 700) brokeNear = world.time;
      if (near(e.x, e.y)) { sfx.crack(); R.shake = Math.max(R.shake, 7); R.puff(e.x, e.y, 16, 260, 10, '#e7f6ff'); }
    } else if (e.type === 'crack') { if (near(e.x, e.y)) sfx.crack(); }
  }
}

let last = performance.now(), acc = 0, crunchT = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.1); last = now;
  if (state !== 'paused') {
    hold = Math.max(0, hold - dt);
    acc += dt * (state === 'dying' ? 0.4 : hold > 0 ? 0.2 : 1);
    if (state === 'play') aim();
    for (let n = 0; acc >= 1 / 60 && n < 5; n++) { acc -= 1 / 60; prevTop = world.board[0] ?? null; world.step(1 / 60); events(); }
    if (acc > 0.1) acc = 0;
  }
  if (me?.alive && me.falling <= 0) focus = { x: me.x, y: me.y, r: radiusOf(me.m) };
  else if (state === 'menu') { const a = world.time * 0.05; focus = { x: W / 2 + Math.cos(a) * 700, y: W / 2 + Math.sin(a) * 700, r: 120 }; }
  if (state === 'play' && me) {
    while (MARKS[milestone] && me.m >= MARKS[milestone]) { if (MARKS[milestone] >= 100) { toast(`Size ${fmt(MARKS[milestone])}!`, 1800); sfx.star(); } milestone++; }
    if (me.m >= 200) earn('s200'); if (me.m >= 600) earn('s600'); if (me.m >= 1500) earn('s1500');
    if (!mode.round && world.time - me.born >= 300) earn('endless');
    if (!mode.round && world.time - me.born >= 600) earn('deep');
    if (world.board[0] === me) { if (topSince < 0) topSince = world.time; else if (world.time - topSince >= 60) earn('reign'); } else topSince = -1;
    if (chased >= 0 && world.time - chased > 4.5) { if (me.alive && me.falling <= 0) earn('crackjump'); chased = -1; }
    const sp = Math.hypot(me.vx, me.vy); crunchT -= dt; if (sp > 60 && crunchT <= 0) { crunchT = 0.13; sfx.crunch(clamp(sp / 400, 0.3, 1)); }
    const tick = mode.round && world.left <= 10 ? Math.ceil(world.left) : 0;
    if (tick && tick !== lastTick) sfx.tick(); lastTick = tick;
    setTense(!!mode.round && world.left < 40);
  }
  if (state === 'dying' && backAt && !timeUp) { if (now >= backAt) rollBack(); }
  else if (state === 'dying' && now - deadAt > (timeUp ? 2000 : 1300)) over();
  R.draw(world, me?.alive ? me : null, focus, state === 'paused' ? 0 : dt);
  if (!$('hud').hidden) hud(dt);
}
menu(); paintSound(); setSound(sound); requestAnimationFrame(frame);
(window as any).__snow = { get world() { return world; }, get me() { return me; }, get state() { return state; }, R, radiusOf, ram: doRam, earn };
