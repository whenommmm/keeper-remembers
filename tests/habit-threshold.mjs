// How often the notebook reports a habit for a random shooter (false alarm) vs a real one (caught),
// checked every 10 shots from shot 15 to 60 (a real first or second session), over 40 seeds.
import { Brain, contextFor } from '../js/brain.js';
import * as B from '../js/brain.js';
import { decide } from '../js/keeper.js';
import { resolveShot, seededRandom, zoneOf, GOAL_W, GOAL_H } from '../js/rules.js';
import { SHOOTERS } from './sim.mjs';
function session(shooter, seed, minZ) {
  const rnd = seededRandom(seed); const brain = new Brain(); const history = []; let round = []; let hits = 0, checks = 0;
  for (let i = 1; i <= 60; i++) {
    if (round.length === 5) round = [];
    const c = shooter(contextFor(history, round, null), rnd);
    const ctx = contextFor(history, round, c.look); const plan = decide(brain.predict(ctx), brain, rnd);
    const col = c.zone % 3, row = Math.floor(c.zone / 3), w = GOAL_W / 3, h = GOAL_H / 2;
    const aim = { x: col * w + 0.3 + rnd() * (w - 0.6), y: row * h + 0.15 + rnd() * (h - 0.3) };
    const res = resolveShot(aim, c.power, plan, rnd); const z = zoneOf(aim.x, aim.y);
    brain.observe(ctx, z); history.push({ zone: z, outcome: res.outcome }); round.push(res.outcome);
    if (i >= 15 && i % 10 === 5) { checks++; if (brain.habits(3, minZ).length) hits++; }
  }
  return hits / checks;
}
for (const minZ of [2.0, 2.3, 2.6]) {
  let fa = 0, caught = 0, bl = 0;
  for (let s = 1; s <= 40; s++) { fa += session(SHOOTERS.random, s, minZ); caught += session(SHOOTERS.habits, 100 + s, minZ); bl += session(SHOOTERS.bluffer, 200 + s, minZ); }
  console.log(`minZ ${minZ}: false alarm ${Math.round(fa / 40 * 100)}% | habits caught ${Math.round(caught / 40 * 100)}% | bluffer caught ${Math.round(bl / 40 * 100)}%`);
}
