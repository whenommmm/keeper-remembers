// The Keeper Remembers: the browser game (drawing, input, screens and saving).
// The rules, the keeper's brain and its decisions live in rules.js, brain.js and keeper.js.
import { GOAL_W, GOAL_H, ZONE_NAMES, zoneOf, zoneCentre, resolveShot, keeperAt, KEEPER } from './rules.js';
import { Brain, contextFor } from './brain.js';
import { decide, fooled as wasFooled } from './keeper.js';
import { Voice } from './lines.js';

// ---------- canvas ----------
const W = 540, H = 960;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let scale = 1;
function fit() {
  const dpr = window.devicePixelRatio || 1;
  scale = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.style.width = `${W * scale}px`;
  canvas.style.height = `${H * scale}px`;
  canvas.width = Math.round(W * scale * dpr);
  canvas.height = Math.round(H * scale * dpr);
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
}
window.addEventListener('resize', fit);
fit();

// Goal drawn face-on: 7.32 m wide across 440 px.
const GOAL_LEFT = 50, GOAL_BOTTOM = 430;
const S = 440 / GOAL_W;
const toScreen = (p) => ({ x: GOAL_LEFT + p.x * S, y: GOAL_BOTTOM - p.y * S });
const fromScreen = (x, y) => ({ x: (x - GOAL_LEFT) / S, y: (GOAL_BOTTOM - y) / S });
const SPOT = { x: 270, y: 822 };

// ---------- saved progress ----------
const KEY = 'keeper-remembers/v1';
const today = () => new Date().toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* private mode or blocked storage: play without saving */ }
  return null;
}
const saved = load();
const brain = new Brain(saved ? saved.brain : null);
const stats = saved ? saved.stats : { rounds: 0, shots: 0, goals: 0, saves: 0, fooled: 0, best: 0 };
let history = saved ? saved.history : [];
let streak = saved ? saved.streak : 0;
let daysAway = 0;
if (saved && saved.lastDay) {
  daysAway = daysBetween(saved.lastDay, today());
  brain.age(daysAway);
  if (daysAway === 1) streak += 1;
  else if (daysAway > 1) streak = 1;
} else streak = 1;
const returning = !!(saved && saved.stats.shots > 0);

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ brain, stats, history: history.slice(-2), streak, lastDay: today() }));
  } catch (e) { /* ignore */ }
}

// ---------- sound (tiny synthesised effects) ----------
let audio = null;
let muted = false;
function sfx(kind) {
  if (muted) return;
  if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; } }
  const t = audio.currentTime;
  const noise = (dur, freq, q, vol, attack = 0.01) => {
    const len = Math.floor(audio.sampleRate * dur);
    const buf = audio.createBuffer(1, len, audio.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = audio.createBufferSource(); src.buffer = buf;
    const f = audio.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = audio.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(audio.destination); src.start(t);
  };
  const tone = (from, to, dur, vol, type = 'sine') => {
    const o = audio.createOscillator(); o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = audio.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur);
  };
  if (kind === 'kick') { tone(150, 50, 0.18, 0.6); noise(0.05, 2500, 1, 0.25); }
  if (kind === 'save') { tone(110, 60, 0.2, 0.5); noise(0.9, 500, 0.7, 0.18, 0.15); }
  if (kind === 'goal') { noise(0.25, 3000, 0.8, 0.2); noise(1.6, 900, 0.5, 0.32, 0.25); }
  if (kind === 'miss') { noise(0.5, 1200, 0.6, 0.15, 0.05); }
  if (kind === 'fooled') { tone(520, 1040, 0.25, 0.18, 'triangle'); }
  if (kind === 'tick') { tone(900, 700, 0.05, 0.08, 'square'); }
}

// ---------- game state ----------
const rnd = Math.random;
const voice = new Voice(rnd);
const ROUND_SHOTS = 5;
let state = 'title'; // title | aim | flight | result | roundEnd | confirmWipe
let roundNo = stats.rounds + 1;
let round = []; // outcomes this round
let roundPoints = 0;
let roundFooled = 0;
let look = null; // null | 0 (left) | 2 (right)
let showMind = false;
let reticle = { x: 270, y: 330 };
let charging = false, chargeStart = 0, pointerType = 'mouse';
let shot = null; // the shot in flight or just finished
let banner = null;
let bubble = null;
let roundCard = null;
let shake = 0;
let time = 0;
const particles = [];

function power() {
  if (!charging) return 0;
  return Math.min(1, Math.max(0.25, (performance.now() - chargeStart) / 1000));
}

function aimMetres() {
  const g = fromScreen(reticle.x, reticle.y);
  return { x: Math.min(GOAL_W + 1, Math.max(-1, g.x)), y: Math.min(GOAL_H + 0.8, Math.max(0.05, g.y)) };
}

function shoot() {
  const p = power();
  charging = false;
  const aim = aimMetres();
  const aimZone = zoneOf(Math.min(GOAL_W - 0.01, Math.max(0.01, aim.x)), Math.min(GOAL_H - 0.01, aim.y));
  const situation = contextFor(history, round, look);
  const prediction = brain.predict(situation);
  const plan = decide(prediction, brain, rnd);
  const result = resolveShot(aim, p, plan, rnd);
  brain.observe(situation, aimZone);
  const isFooled = wasFooled(plan, result, aimZone);

  history.push({ zone: aimZone, outcome: result.outcome });
  if (history.length > 50) history = history.slice(-50);
  round.push(result.outcome);
  stats.shots++;
  if (result.outcome === 'goal') { stats.goals++; roundPoints += 1; }
  if (result.outcome === 'save') stats.saves++;
  if (isFooled) { stats.fooled++; roundPoints += 1; roundFooled++; }
  persist();

  shot = { aim, power: p, plan, prediction, result, isFooled, aimZone, look, t: 0, dur: result.time * 1.6, done: false };
  state = 'flight';
  sfx('kick');
  look = null;
}

function finishShot() {
  const r = shot.result;
  shot.done = true;
  state = 'result';
  const zone = ZONE_NAMES[shot.plan.zone];
  if (r.outcome === 'goal') {
    sfx('goal');
    banner = shot.isFooled ? { text: 'FOOLED IT!', sub: '+1 bonus point', color: '#ffd166' } : { text: 'GOAL!', sub: '', color: '#7ef0a1' };
    bubble = voice.say(shot.isFooled ? 'fooled' : 'goal');
    if (shot.isFooled) sfx('fooled');
    burst(toScreen(r.target), 26, ['#ffffff', '#7ef0a1', '#ffd166']);
  } else if (r.outcome === 'save') {
    sfx('save');
    shake = 10;
    banner = { text: 'SAVED', sub: '', color: '#ff6b6b' };
    bubble = voice.say(shot.plan.mode === 'commit' ? 'readAndSaved' : 'reactedAndSaved', { zone });
    burst(toScreen(r.target), 14, ['#fff3c4', '#ffffff']);
  } else {
    sfx('miss');
    banner = { text: 'MISSED', sub: '', color: '#b8c0cc' };
    bubble = voice.say('miss');
  }
}

function nextShot() {
  if (round.length >= ROUND_SHOTS) {
    stats.rounds++;
    stats.best = Math.max(stats.best, roundPoints);
    const goals = round.filter((o) => o === 'goal').length;
    roundCard = {
      goals, points: roundPoints, fooledCount: roundFooled,
      line: voice.say(goals >= 3 ? 'roundWon' : 'roundLost'),
      habits: brain.habits(3),
    };
    persist();
    state = 'roundEnd';
    return;
  }
  shot = null; banner = null; bubble = null;
  state = 'aim';
}

function startRound() {
  roundNo = stats.rounds + 1;
  round = []; roundPoints = 0; roundFooled = 0;
  shot = null; banner = null; bubble = null; roundCard = null;
  state = 'aim';
}

function wipeMemory() {
  try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
  location.reload();
}

function burst(p, n, colors) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, v = 60 + rnd() * 220;
    particles.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, life: 0.7 + rnd() * 0.5, color: colors[i % colors.length] });
  }
}

// ---------- buttons ----------
const buttons = [];
function button(id, x, y, w, h, label, active = false, small = false) {
  buttons.push({ id, x, y, w, h });
  ctx.save();
  roundRect(x, y, w, h, 10);
  ctx.fillStyle = active ? '#ffd166' : 'rgba(10,16,32,0.72)';
  ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = active ? '#ffd166' : 'rgba(255,255,255,0.35)'; ctx.stroke();
  ctx.fillStyle = active ? '#14213d' : '#ffffff';
  ctx.font = `bold ${small ? 13 : 16}px Arial, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  ctx.restore();
}
function hit(x, y) { return buttons.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h); }

function press(id) {
  sfx('tick');
  if (id === 'lookLeft') look = look === 0 ? null : 0;
  if (id === 'lookRight') look = look === 2 ? null : 2;
  if (id === 'mind') showMind = !showMind;
  if (id === 'mute') muted = !muted;
  if (id === 'start' || id === 'nextRound') startRound();
  if (id === 'wipe') state = 'confirmWipe';
  if (id === 'wipeYes') wipeMemory();
  if (id === 'wipeNo') state = roundCard ? 'roundEnd' : 'title';
}

// ---------- input ----------
function toGame(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
}
function setReticle(p) {
  const lift = pointerType === 'touch' ? 300 : 0; // keep the aim above your thumb on phones
  reticle = { x: Math.min(W - 10, Math.max(10, p.x)), y: Math.min(560, Math.max(170, p.y - lift)) };
}
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  pointerType = e.pointerType || 'mouse';
  const p = toGame(e);
  const b = hit(p.x, p.y);
  if (b) { press(b.id); return; }
  if (state === 'title' && !returning) { startRound(); return; }
  if (state === 'result') { nextShot(); return; }
  if (state === 'aim') {
    setReticle(p);
    charging = true; chargeStart = performance.now();
    canvas.setPointerCapture?.(e.pointerId);
  }
});
canvas.addEventListener('pointermove', (e) => {
  pointerType = e.pointerType || pointerType;
  if (state !== 'aim') return;
  if (pointerType === 'mouse' || charging) setReticle(toGame(e));
});
canvas.addEventListener('pointerup', () => { if (state === 'aim' && charging) shoot(); });
canvas.addEventListener('pointercancel', () => { charging = false; });

const keys = {};
window.addEventListener('keydown', (e) => {
  if (keys[e.code]) return;
  keys[e.code] = true;
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (state === 'title') { startRound(); return; }
    if (state === 'result') { nextShot(); return; }
    if (state === 'roundEnd') { startRound(); return; }
    if (state === 'aim' && e.code === 'Space') { pointerType = 'keys'; charging = true; chargeStart = performance.now(); }
  }
  if (e.code.startsWith('Arrow')) {
    e.preventDefault();
  }
  if (state === 'aim' && e.code === 'KeyQ') press('lookLeft');
  if (state === 'aim' && e.code === 'KeyE') press('lookRight');
  if (e.code === 'KeyM') press('mute');
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'Space' && state === 'aim' && charging) shoot();
});

// ---------- drawing helpers ----------
function roundRect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size, color = '#fff', align = 'center', weight = 'bold', font = 'Arial, sans-serif') {
  ctx.font = `${weight} ${size}px ${font}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
function wrap(str, x, y, maxW, size, lineH, color = '#fff', align = 'left', font = 'Arial, sans-serif', weight = 'normal') {
  ctx.font = `${weight} ${size}px ${font}`;
  const words = str.split(' ');
  let line = '', yy = y;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { text(line, x, yy, size, color, align, weight, font); line = w; yy += lineH; }
    else line = test;
  }
  if (line) text(line, x, yy, size, color, align, weight, font);
  return yy + lineH;
}

// Crowd dots and floodlights are fixed so they don't shimmer.
const crowd = [];
for (let i = 0; i < 520; i++) crowd.push({ x: Math.random() * W, y: 120 + Math.random() * 150, c: ['#3b4a6b', '#55406b', '#6b4a3b', '#2f5a5a', '#5a5a2f'][i % 5], r: 2 + Math.random() * 2 });

function drawScene() {
  // night sky and stands
  const sky = ctx.createLinearGradient(0, 0, 0, 300);
  sky.addColorStop(0, '#070b1a'); sky.addColorStop(1, '#16213e');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, 300);
  for (const d of crowd) {
    ctx.fillStyle = d.c;
    ctx.beginPath(); ctx.arc(d.x, d.y + Math.sin(time * 2 + d.x) * 0.6, d.r, 0, Math.PI * 2); ctx.fill();
  }
  for (const fx of [40, 500]) {
    const g = ctx.createRadialGradient(fx, 60, 2, fx, 60, 140);
    g.addColorStop(0, 'rgba(255,255,230,0.55)'); g.addColorStop(1, 'rgba(255,255,230,0)');
    ctx.fillStyle = g; ctx.fillRect(fx - 140, 0, 280, 220);
  }
  // pitch with mowing stripes that get wider towards you
  ctx.fillStyle = '#1f6b3a'; ctx.fillRect(0, 280, W, H - 280);
  let y = 280, h = 14;
  for (let i = 0; y < H; i++) { if (i % 2) { ctx.fillStyle = '#237a42'; ctx.fillRect(0, y, W, h); } y += h; h *= 1.18; }
  // penalty box lines
  ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-40, GOAL_BOTTOM); ctx.lineTo(W + 40, GOAL_BOTTOM); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(18, GOAL_BOTTOM); ctx.lineTo(-30, 520); ctx.lineTo(W + 30, 520); ctx.lineTo(W - 18, GOAL_BOTTOM); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.ellipse(SPOT.x, SPOT.y + 20, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
}

function drawGoal(netBulge) {
  const tl = toScreen({ x: 0, y: GOAL_H }), br = toScreen({ x: GOAL_W, y: 0 });
  const back = 16;
  // net
  ctx.save();
  ctx.beginPath(); ctx.rect(tl.x, tl.y, br.x - tl.x, br.y - tl.y); ctx.clip();
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 1;
  const bulge = (x, y) => {
    if (!netBulge) return { x, y };
    const dx = x - netBulge.x, dy = y - netBulge.y, d = Math.hypot(dx, dy);
    const k = Math.max(0, 1 - d / 90) * netBulge.amount;
    return { x: x + dx * k * 0.15, y: y + dy * k * 0.15 - k * 4 };
  };
  for (let x = tl.x; x <= br.x; x += 13) { ctx.beginPath(); for (let y = tl.y + back; y <= br.y; y += 6) { const p = bulge(x, y); y === tl.y + back ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y); } ctx.stroke(); }
  for (let y = tl.y + back; y <= br.y; y += 13) { ctx.beginPath(); for (let x = tl.x; x <= br.x; x += 6) { const p = bulge(x, y); x === tl.x ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y); } ctx.stroke(); }
  ctx.restore();
  // frame
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(tl.x, br.y); ctx.lineTo(tl.x, tl.y); ctx.lineTo(br.x, tl.y); ctx.lineTo(br.x, br.y); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(tl.x, tl.y); ctx.lineTo(tl.x + back, tl.y + back); ctx.lineTo(br.x - back, tl.y + back); ctx.lineTo(br.x, tl.y); ctx.stroke();
}

// The keeper on the goal line. pos in metres; lean from -1 (diving left) to 1 (diving right).
function drawKeeper(pos, lean, high) {
  const p = toScreen(pos);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(lean * 1.15);
  const s = S / 60; // keep proportions if the goal scale changes
  // legs
  ctx.strokeStyle = '#1b1f2e'; ctx.lineWidth = 9 * s; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-8 * s, 18 * s); ctx.lineTo(-12 * s, 46 * s); ctx.moveTo(8 * s, 18 * s); ctx.lineTo(12 * s, 46 * s); ctx.stroke();
  // arms: out to the sides at rest, up and stretched when diving
  const reach = Math.abs(lean) > 0.15 ? 1 : 0;
  const armUp = high ? -34 : -10;
  ctx.strokeStyle = '#ff8a3d'; ctx.lineWidth = 8 * s;
  const lx = -26 - reach * 10, rx = 26 + reach * 10;
  ctx.beginPath(); ctx.moveTo(-12 * s, -14 * s); ctx.lineTo(lx * s, (armUp - reach * 6) * s); ctx.moveTo(12 * s, -14 * s); ctx.lineTo(rx * s, (armUp - reach * 6) * s); ctx.stroke();
  // torso and head
  ctx.fillStyle = '#ff8a3d'; roundRect(-15 * s, -24 * s, 30 * s, 44 * s, 8 * s); ctx.fill();
  ctx.fillStyle = '#ffd7b0'; ctx.beginPath(); ctx.arc(0, -34 * s, 9 * s, 0, Math.PI * 2); ctx.fill();
  // gloves
  ctx.fillStyle = '#fff3c4';
  for (const gx of [lx, rx]) { ctx.beginPath(); ctx.arc(gx * s, (armUp - reach * 6) * s, 7 * s, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

function drawBall(x, y, r) {
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x, y + r * 0.9, r, r * 0.35, 0, 0, Math.PI * 2); ctx.fill();
  const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#c9d1dc');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#26314a';
  ctx.beginPath(); ctx.arc(x + r * 0.15, y + r * 0.05, r * 0.32, 0, Math.PI * 2); ctx.fill();
}

// The striker, seen from behind. Their head turns when you choose a look.
function drawStriker(lookDir, kicking) {
  const x = 222, y = 872;
  ctx.fillStyle = '#1b1f2e';
  ctx.strokeStyle = '#2b6cf6'; ctx.lineWidth = 9; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x - 6, y + 22); ctx.lineTo(x - 10, y + 52); ctx.moveTo(x + 6, y + 22); ctx.lineTo(kicking ? x + 30 : x + 12, kicking ? y + 34 : y + 52); ctx.stroke();
  ctx.fillStyle = '#2b6cf6'; roundRect(x - 16, y - 18, 32, 44, 9); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 18px Arial'; ctx.textAlign = 'center'; ctx.fillText('9', x, y + 6);
  const hx = x + (lookDir === 0 ? -5 : lookDir === 2 ? 5 : 0);
  ctx.fillStyle = '#3a2a1f'; ctx.beginPath(); ctx.arc(hx, y - 30, 11, 0, Math.PI * 2); ctx.fill();
  if (lookDir != null) {
    // a dotted line of sight towards the corner they're glancing at
    const target = toScreen({ x: lookDir === 0 ? 0.6 : GOAL_W - 0.6, y: 0.9 });
    ctx.setLineDash([3, 7]); ctx.strokeStyle = 'rgba(255,209,102,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(hx, y - 34); ctx.lineTo(target.x, target.y); ctx.stroke(); ctx.setLineDash([]);
  }
}

function drawReticle() {
  const g = fromScreen(reticle.x, reticle.y);
  const inside = g.x > 0.1 && g.x < GOAL_W - 0.1 && g.y < GOAL_H - 0.1;
  ctx.strokeStyle = inside ? '#ffd166' : '#ff6b6b'; ctx.lineWidth = 3;
  const r = 13 + (charging ? Math.sin(time * 18) * 1.5 : 0);
  ctx.beginPath(); ctx.arc(reticle.x, reticle.y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(reticle.x - r - 6, reticle.y); ctx.lineTo(reticle.x - r + 4, reticle.y);
  ctx.moveTo(reticle.x + r - 4, reticle.y); ctx.lineTo(reticle.x + r + 6, reticle.y);
  ctx.moveTo(reticle.x, reticle.y - r - 6); ctx.lineTo(reticle.x, reticle.y - r + 4);
  ctx.moveTo(reticle.x, reticle.y + r - 4); ctx.lineTo(reticle.x, reticle.y + r + 6); ctx.stroke();
}

function drawPowerBar() {
  const x = 318, y = 752, w = 14, h = 104;
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; roundRect(x - 3, y - 3, w + 6, h + 6, 7); ctx.fill();
  const p = power();
  const g = ctx.createLinearGradient(0, y + h, 0, y);
  g.addColorStop(0, '#7ef0a1'); g.addColorStop(0.6, '#ffd166'); g.addColorStop(1, '#ff6b6b');
  ctx.fillStyle = g; roundRect(x, y + h * (1 - p), w, h * p, 5); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - 4, y + h * 0.4); ctx.lineTo(x + w + 4, y + h * 0.4); ctx.stroke();
  text('POWER', x + w / 2, y + h + 16, 10, 'rgba(255,255,255,0.7)');
}

// Its prediction for the next shot, shown as a heat map when "Peek at its mind" is on.
function drawMind() {
  const pred = brain.predict(contextFor(history, round, look));
  for (let z = 0; z < 6; z++) {
    const c = zoneCentre(z);
    const p = toScreen({ x: c.x - GOAL_W / 6, y: c.y + GOAL_H / 4 });
    const a = Math.min(0.75, pred.dist[z] * 1.6);
    ctx.fillStyle = `rgba(255,107,107,${a})`; ctx.fillRect(p.x + 2, p.y + 2, (GOAL_W / 3) * S - 4, (GOAL_H / 2) * S - 4);
    const m = toScreen(c);
    text(`${Math.round(pred.dist[z] * 100)}%`, m.x, m.y, 15, '#fff');
  }
}

// After a shot: a ghost glove where it guessed, and how sure it was.
function drawRead() {
  const plan = shot.plan;
  const c = toScreen(zoneCentre(plan.zone));
  if (plan.confidence >= 0.2) {
    ctx.save();
    ctx.setLineDash([5, 5]); ctx.strokeStyle = 'rgba(255,243,196,0.9)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(c.x, c.y, KEEPER.reach * S * 0.55, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  const how = plan.mode === 'commit' ? 'dived early' : 'waited and reacted';
  const label = plan.confidence < 0.2
    ? `No read on you yet · ${how}`
    : `It read: ${ZONE_NAMES[plan.zone]} · ${Math.round(plan.confidence * 100)}% sure · ${how}`;
  ctx.fillStyle = 'rgba(10,16,32,0.8)'; roundRect(40, 448, 460, 32, 9); ctx.fill();
  text(label, 270, 465, 14, '#fff3c4', 'center', 'bold');
}

function drawHUD() {
  text(`ROUND ${roundNo}`, 26, 32, 18, '#ffffff', 'left');
  for (let i = 0; i < ROUND_SHOTS; i++) {
    const x = 30 + i * 26, y = 62, o = round[i];
    ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fillStyle = o === 'goal' ? '#7ef0a1' : o === 'save' ? '#ff6b6b' : o === 'miss' ? '#8a93a3' : 'rgba(255,255,255,0.15)';
    ctx.fill();
  }
  text(`${roundPoints} pts`, 168, 62, 15, '#ffd166', 'left');
  text(`It has watched ${brain.observed} shots`, W - 22, 30, 13, 'rgba(255,255,255,0.85)', 'right', 'bold');
  const acc = brain.recent.length >= 3 ? `${Math.round(brain.recentAccuracy * 100)}%` : '–';
  text(`Reading you: ${acc}  (luck: 17%)`, W - 22, 50, 12, 'rgba(255,255,255,0.65)', 'right', 'normal');
  button('mind', W - 168, 64, 146, 28, showMind ? 'HIDE ITS MIND' : 'PEEK AT ITS MIND', showMind, true);
  button('mute', W - 236, 64, 60, 28, muted ? 'SOUND' : 'MUTE', muted, true);
}

function drawBubble(str) {
  const k = toScreen(KEEPER.home);
  ctx.font = 'bold 15px Arial';
  const w = Math.min(380, ctx.measureText(str).width + 30);
  const x = Math.min(W - w - 12, Math.max(12, k.x - w / 2)), y = 196;
  ctx.fillStyle = '#ffffff'; roundRect(x, y, w, 40, 12); ctx.fill();
  ctx.beginPath(); ctx.moveTo(k.x - 8, y + 40); ctx.lineTo(k.x + 8, y + 40); ctx.lineTo(k.x, y + 52); ctx.fill();
  text(str, x + w / 2, y + 20, 15, '#14213d');
}

function card(y, h) {
  ctx.fillStyle = 'rgba(4,8,20,0.78)'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fbf6e9'; roundRect(30, y, W - 60, h, 18); ctx.fill();
}

// Plain counts from your recent shots, for before it has proven any habit.
function earlyNotes() {
  const recent = history.slice(-10);
  if (recent.length < 3) return ['Not enough shots yet.'];
  const n = recent.length;
  const left = recent.filter((h) => h.zone % 3 === 0).length;
  const right = recent.filter((h) => h.zone % 3 === 2).length;
  const mid = n - left - right;
  const low = recent.filter((h) => h.zone < 3).length;
  const side = Math.max(left, right, mid);
  const sideWord = side === left ? 'went left' : side === right ? 'went right' : 'went down the middle';
  const notes = [`${side} of your last ${n} shots ${sideWord}.`];
  notes.push(low >= n - low ? `${low} of ${n} were low.` : `${n - low} of ${n} were high.`);
  notes.push('Give it a few more and it will start calling your habits.');
  return notes;
}

// A page from its notebook: what it has learned about you.
function drawNotes(habits, x, y, maxW) {
  text('What I know about you:', x, y, 18, '#7a2e1f', 'left', 'italic bold', 'Georgia, serif');
  y += 30;
  if (habits.length === 0) {
    // Not enough to call anything a habit yet: show plain counts, clearly marked as early notes.
    y = wrap('Nothing proven yet. Early notes:', x, y, maxW, 16, 22, '#3d3a33', 'left', 'Georgia, serif', 'italic') + 4;
    for (const note of earlyNotes()) {
      text('•', x, y, 16, '#7a2e1f', 'left');
      y = wrap(note, x + 16, y, maxW - 16, 15, 21, '#2b2720', 'left', 'Georgia, serif', 'italic') + 4;
    }
    return y;
  }
  for (const h of habits) {
    text('•', x, y, 16, '#7a2e1f', 'left');
    y = wrap(h.text, x + 16, y, maxW - 16, 16, 22, '#2b2720', 'left', 'Georgia, serif', 'italic') + 6;
  }
  return y;
}

function drawTitle() {
  card(110, returning ? 700 : 640);
  text('THE KEEPER', 270, 170, 40, '#14213d', 'center', '900', 'Arial Black, Arial, sans-serif');
  text('REMEMBERS', 270, 214, 40, '#ff8a3d', 'center', '900', 'Arial Black, Arial, sans-serif');
  let y = 262;
  if (!returning) {
    y = wrap('Every penalty you take, it learns. Stay unpredictable, or it will read you.', 270, y, 400, 17, 24, '#2b2720', 'center');
    y += 16;
    const how = [
      ['Hold', 'anywhere to power up, release to shoot. Move to aim.'],
      ['Look', 'left or right before a shot to bluff. It learns your bluffs too.'],
      ['Fool it', 'score while it dives the wrong way for a bonus point.'],
    ];
    for (const [k, v] of how) {
      text(k, 70, y, 16, '#ff8a3d', 'left');
      y = wrap(v, 150, y, 330, 15, 21, '#2b2720') + 10;
    }
    text(`"${voice.lastWelcome || (voice.lastWelcome = voice.say('firstMeeting'))}"`, 270, y + 30, 18, '#14213d', 'center', 'italic bold', 'Georgia, serif');
    text('the keeper', 270, y + 56, 12, '#8a8172', 'center', 'normal');
    text(`Day ${streak}`, 270, y + 100, 13, '#8a8172');
    text('TAP TO START', 270, 700, 22, '#14213d');
    text('(or press Space)', 270, 728, 13, '#8a8172', 'center', 'normal');
  } else {
    const away = daysAway === 0 ? 'Back again today.' : daysAway === 1 ? 'You were away 1 day.' : `You were away ${daysAway} days.`;
    text(voice.lastWelcome || (voice.lastWelcome = voice.say('welcomeBack')), 270, y, 18, '#14213d');
    text(`${away}  ·  Day ${streak} in a row`, 270, y + 28, 14, '#8a8172', 'center', 'normal');
    y = drawNotes(brain.habits(3), 70, y + 70, 400);
    text(`Your record: ${stats.goals} goals from ${stats.shots} shots · fooled it ${stats.fooled}× · best round ${stats.best} pts`, 270, Math.max(y + 20, 600), 12, '#5c5446', 'center', 'normal');
    button('start', 150, 660, 240, 54, 'PROVE IT WRONG');
    button('wipe', 190, 734, 160, 30, 'Wipe its memory', false, true);
  }
}

function drawRoundEnd() {
  const c = roundCard;
  card(120, 690);
  text(`ROUND ${roundNo}`, 270, 165, 16, '#8a8172');
  text(`${c.goals} / ${ROUND_SHOTS}`, 270, 212, 50, c.goals >= 3 ? '#1f7a44' : '#b23a3a', 'center', '900', 'Arial Black, Arial, sans-serif');
  text(`${c.points} points${c.fooledCount ? `  (fooled it ${c.fooledCount}×)` : ''}`, 270, 256, 16, '#2b2720');
  text(`"${c.line}"`, 270, 296, 16, '#14213d', 'center', 'italic bold', 'Georgia, serif');
  const y = drawNotes(c.habits, 70, 350, 400);
  const acc = Math.round(brain.recentAccuracy * 100);
  const readLine = brain.recent.length >= 3
    ? `When it had a read, it was right ${acc}% of the time lately. Luck alone would be about 17%. It has watched ${brain.observed} shots.`
    : `It has watched ${brain.observed} shots and is still forming a read on you.`;
  wrap(readLine, 270, Math.max(y + 24, 520), 400, 13, 19, '#5c5446', 'center');
  button('nextRound', 150, 680, 240, 54, 'NEXT ROUND');
  button('wipe', 190, 752, 160, 30, 'Wipe its memory', false, true);
}

function drawConfirm() {
  card(330, 260);
  text('Wipe its memory?', 270, 385, 24, '#14213d');
  wrap('It forgets every habit it has learned, and your record. This cannot be undone.', 270, 430, 400, 15, 22, '#2b2720', 'center');
  button('wipeYes', 90, 500, 170, 50, 'WIPE IT');
  button('wipeNo', 280, 500, 170, 50, 'KEEP IT');
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now; time += dt;
  buttons.length = 0;
  if (state === 'aim') {
    // keyboard aiming: arrow keys move the aim
    const v = 260 * dt;
    if (keys.ArrowLeft) reticle.x = Math.max(10, reticle.x - v);
    if (keys.ArrowRight) reticle.x = Math.min(W - 10, reticle.x + v);
    if (keys.ArrowUp) reticle.y = Math.max(170, reticle.y - v);
    if (keys.ArrowDown) reticle.y = Math.min(560, reticle.y + v);
  }

  ctx.save();
  if (shake > 0) { ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= 0.86; if (shake < 0.3) shake = 0; }
  drawScene();

  // where the keeper and ball are this frame
  let keeperPos = { x: KEEPER.home.x + Math.sin(time * 1.7) * 0.08, y: KEEPER.home.y };
  let lean = Math.sin(time * 1.7) * 0.04, high = false;
  let ball = { x: SPOT.x, y: SPOT.y, r: 17 };
  let bulge = null;

  if (shot) {
    if (state === 'flight') {
      // slow down the last stretch of close calls, so you see the fingertip save (or miss)
      const close = shot.result.outcome !== 'miss' && Math.abs(shot.result.gap) < 0.3;
      const u0 = shot.t / shot.dur;
      shot.t += dt * (close && u0 > 0.65 ? 0.35 : 1);
      if (shot.t >= shot.dur) { shot.t = shot.dur; finishShot(); }
    }
    const u = Math.min(1, shot.t / shot.dur);
    const physT = u * shot.result.time;
    const kp = keeperAt(shot.plan, physT, shot.result.target);
    keeperPos = kp;
    const dx = kp.x - KEEPER.home.x;
    lean = Math.max(-1, Math.min(1, dx / 2.2));
    high = kp.y > 1.25;
    const target = toScreen(shot.result.target);
    let end = target;
    if (shot.result.outcome === 'save' && u >= 1) end = { x: target.x + (target.x < 270 ? -40 : 40), y: target.y + 50 };
    const ease = 1 - Math.pow(1 - u, 1.6);
    ball = {
      x: SPOT.x + (end.x - SPOT.x) * ease,
      y: SPOT.y + (end.y - SPOT.y) * ease - Math.sin(Math.PI * u) * 40 * (1 - shot.power * 0.6),
      r: 17 - 10 * ease,
    };
    if (shot.result.outcome === 'goal' && u >= 1) bulge = { x: target.x, y: target.y, amount: 1 };
  }

  drawGoal(bulge);
  if (state === 'aim' && showMind) drawMind();
  if (shot && state === 'result') drawRead();
  drawKeeper(keeperPos, lean, high);
  drawStriker(state === 'aim' ? look : shot ? shot.look : null, state === 'flight' && shot.t < 0.15);
  drawBall(ball.x, ball.y, ball.r);

  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt; p.life -= dt; }
  for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life <= 0) particles.splice(i, 1);
  for (const p of particles) { ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.color; ctx.fillRect(p.x - 3, p.y - 3, 6, 6); }
  ctx.globalAlpha = 1;
  ctx.restore();

  if (state === 'aim' || state === 'flight' || state === 'result') drawHUD();
  if (state === 'aim') {
    drawReticle();
    drawPowerBar();
    button('lookLeft', 30, 900, 150, 42, '◀  LOOK LEFT', look === 0);
    button('lookRight', W - 180, 900, 150, 42, 'LOOK RIGHT  ▶', look === 2);
    if (round.length === 0 && brain.observed === 0) text('Hold to power up · release to shoot', 270, 600, 15, 'rgba(255,255,255,0.85)');
  }
  if (state === 'result') {
    text(banner.text, 270, 560, 52, banner.color, 'center', '900', 'Arial Black, Arial, sans-serif');
    if (banner.sub) text(banner.sub, 270, 604, 17, banner.color);
    if (bubble) drawBubble(bubble);
    text('Tap to continue', 270, 925, 14, 'rgba(255,255,255,0.7)', 'center', 'normal');
  }
  if (state === 'title') drawTitle();
  if (state === 'roundEnd') drawRoundEnd();
  if (state === 'confirmWipe') drawConfirm();

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Let automated checks (and curious reviewers) see what the game is doing.
window.__keeper = { brain, stats, get state() { return state; } };
