// Save rates per zone: diving early to the right zone vs reacting (realistic shots, varied power).
// Used to set DIVE_SAVE and REACT_SAVE in js/keeper.js.
import { resolveShot, seededRandom, GOAL_W, GOAL_H, ZONE_NAMES } from '../js/rules.js';
const rnd = seededRandom(9); const N = 8000; const rows = [];
for (let zone = 0; zone < 6; zone++) {
  let dive = 0, react = 0;
  for (let i = 0; i < N; i++) {
    const col = zone % 3, row = Math.floor(zone / 3), w = GOAL_W / 3, h = GOAL_H / 2;
    const aim = { x: col * w + 0.3 + rnd() * (w - 0.6), y: row * h + 0.15 + rnd() * (h - 0.3) };
    const power = 0.45 + rnd() * 0.4;
    if (resolveShot(aim, power, { mode: 'commit', zone }, rnd).outcome === 'save') dive++;
    if (resolveShot(aim, power, { mode: 'react', zone }, rnd).outcome === 'save') react++;
  }
  rows.push({ zone: ZONE_NAMES[zone], diveRight: +(dive / N).toFixed(2), react: +(react / N).toFixed(2) });
}
console.table(rows);
