// Grid search over the keeper's physical limits (not shipped; used to pick the numbers in rules.js).
import { KEEPER } from '../js/rules.js';
import { run, SHOOTERS } from './sim.mjs';
const out = [];
for (const reaction of [0.3, 0.34, 0.38]) for (const speed of [4.2, 4.6, 5.0]) for (const reach of [0.7, 0.78]) {
  Object.assign(KEEPER, { reaction, speed, reach });
  const r = run(SHOOTERS.random, { learning: false, shots: 3000 });
  out.push({ reaction, speed, reach, saved: r.saved, scored: r.scored, missed: r.missed });
}
console.table(out);
