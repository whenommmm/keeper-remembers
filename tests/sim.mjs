// Simulated shooters against the keeper, to prove the AI is fair and that it learns.
// Run: node tests/sim.mjs
import { Brain, contextFor } from '../js/brain.js';
import { decide, fooled } from '../js/keeper.js';
import { resolveShot, seededRandom, zoneOf, GOAL_W, GOAL_H } from '../js/rules.js';

// A point inside a zone, kept away from the posts and bar so aim spread doesn't dominate.
function aimIn(zone, rnd) {
  const col = zone % 3;
  const row = Math.floor(zone / 3);
  const w = GOAL_W / 3;
  const h = GOAL_H / 2;
  const x = col * w + 0.3 + rnd() * (w - 0.6);
  const y = row * h + 0.15 + rnd() * (h - 0.3);
  return { x, y };
}

function pick(weights, rnd) {
  let r = rnd() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0) return i; }
  return weights.length - 1;
}

// Each shooter returns { zone, power, look } given the situation.
export const SHOOTERS = {
  // Unpredictable but sensible: mostly corners, sometimes the middle, varied power.
  random: (ctx, rnd) => ({ zone: pick([2, 1, 2, 2, 1, 2], rnd), power: 0.45 + rnd() * 0.4, look: null }),

  // Favours bottom left; after a save, switches to the right side.
  habits: (ctx, rnd) => {
    if (ctx.prevOutcome === 'save' && rnd() < 0.75) return { zone: rnd() < 0.5 ? 2 : 5, power: 0.6, look: null };
    return { zone: rnd() < 0.55 ? 0 : Math.floor(rnd() * 6), power: 0.6, look: null };
  },

  // Looks left before every shot, then shoots right: a bluff it repeats.
  bluffer: (ctx, rnd) => ({ zone: rnd() < 0.8 ? (rnd() < 0.5 ? 2 : 5) : Math.floor(rnd() * 6), power: 0.6, look: 0 }),
};

// Same as habits for the first half, then a completely different favourite.
function switcher(half) {
  return (ctx, rnd, i) => {
    const fav = i < half ? 0 : 5;
    return { zone: rnd() < 0.6 ? fav : Math.floor(rnd() * 6), power: 0.6, look: null };
  };
}

export function run(shooter, { shots = 3000, seed = 1, learning = true } = {}) {
  const rnd = seededRandom(seed);
  const brain = new Brain();
  const history = [];
  let round = [];
  const tally = { shots: 0, right: 0, early: 0, save: 0, goal: 0, miss: 0, fooled: 0 };
  const rightByShot = [];

  for (let i = 0; i < shots; i++) {
    if (round.length === 5) round = [];
    const probe = contextFor(history, round, null);
    const choice = shooter(probe, rnd, i);
    const ctx = contextFor(history, round, choice.look);
    const prediction = brain.predict(ctx);
    const plan = learning ? decide(prediction, brain, rnd) : { mode: 'react', zone: prediction.zone, confidence: 0 };
    const aim = aimIn(choice.zone, rnd);
    const result = resolveShot(aim, choice.power, plan, rnd);
    const aimZone = zoneOf(aim.x, aim.y);
    brain.observe(ctx, aimZone);

    tally.shots++;
    if (prediction.zone === aimZone) tally.right++;
    rightByShot.push(prediction.zone === aimZone ? 1 : 0);
    if (plan.mode === 'commit') tally.early++;
    tally[result.outcome]++;
    if (fooled(plan, result, aimZone)) tally.fooled++;
    history.push({ zone: aimZone, outcome: result.outcome });
    round.push(result.outcome);
  }
  const pct = (n) => Math.round((100 * n) / tally.shots);
  return {
    readRight: pct(tally.right), divedEarly: pct(tally.early), saved: pct(tally.save),
    scored: pct(tally.goal), missed: pct(tally.miss), fooled: pct(tally.fooled),
    rightByShot, habits: brain.habits(3).map((h) => h.text),
  };
}

export function switcherRun(seed = 3) {
  return run(switcher(300), { shots: 600, seed });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = [];
  for (const [name, shooter] of Object.entries(SHOOTERS)) {
    const plain = run(shooter, { learning: false });
    const smart = run(shooter);
    rows.push({ shooter: name, 'read right %': smart.readRight, 'dived early %': smart.divedEarly,
      'saved % (plain keeper)': plain.saved, 'saved % (learning keeper)': smart.saved, 'fooled %': smart.fooled });
  }
  console.table(rows);
  for (const [name, shooter] of Object.entries(SHOOTERS)) console.log(name, 'habits:', run(shooter).habits);
  const sw = switcherRun();
  const window = (a, b) => Math.round(100 * sw.rightByShot.slice(a, b).reduce((x, y) => x + y, 0) / (b - a));
  console.log(`switcher read-right %: shots 250-300 ${window(250, 300)} | right after switch 300-320 ${window(300, 320)} | 320-360 ${window(320, 360)} | 360-600 ${window(360, 600)}`);
}
