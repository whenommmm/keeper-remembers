// The keeper's brain: it learns where you shoot.
//
// It is a small team of "experts". Each one watches one kind of habit and keeps
// a running count of where you shot in that situation:
//   favourite    where you shoot overall
//   after-zone   where you shoot after shooting at a given zone
//   after-two    where you shoot after a given pair of shots
//   after-result where you shoot after a goal, a save or a miss
//   pressure     where you shoot when you're behind, level or ahead in the round
//   shot-number  where you shoot on your 1st, 2nd ... 5th shot of a round
//   look         where you shoot after glancing left or right (is your tell honest, or a bluff?)
//
// Every shot, each expert predicts first, then learns. Experts that predicted well
// gain trust and experts that predicted badly lose it (the "Hedge" algorithm for
// combining experts, with a small share of trust always kept back so a forgotten
// expert can recover when your habits change). The keeper's guess is the
// trust-weighted mix of all of them.
//
// Counts fade a little with every shot and more between days, so recent habits
// matter more than old ones.

import { ZONES, ZONE_NAMES } from './rules.js';

const EXPERTS = [
  { id: 'favourite', key: () => 'all' },
  { id: 'after-zone', key: (c) => (c.prevZone == null ? null : `${c.prevZone}`) },
  { id: 'after-two', key: (c) => (c.prev2Zone == null || c.prevZone == null ? null : `${c.prev2Zone}-${c.prevZone}`) },
  { id: 'after-result', key: (c) => c.prevOutcome || null },
  { id: 'pressure', key: (c) => c.pressure },
  { id: 'shot-number', key: (c) => `${c.shotIndex}` },
  { id: 'look', key: (c) => (c.look == null ? null : `${c.look}`) },
];

const PRIOR = 0.6;          // pretend every zone has been seen this many times, so early guesses stay cautious
const LEARNING_RATE = 0.6;  // how fast trust moves between experts
const SHARE = 0.03;         // trust always kept back for every expert
const SHOT_FADE = 0.975;    // counts keep 97.5% of their weight per shot (half-life about 27 shots)
const DAY_FADE = 0.85;      // and 85% per day away
const ACCURACY_WINDOW = 10; // recent predictions used to judge if the keeper is reading you
const OPINION = 0.2;        // below this confidence it has no real read (blind is 1/6, about 0.17)
const MIN_EVIDENCE = 5;     // shots in a situation before it will call something a habit
const MIN_Z = 2.3;          // how far beyond chance a pattern must be to count as a habit
                            // (tests/habit-threshold.mjs: 7% false alarms on a random shooter, 79-99% of real habits caught)

const uniform = () => new Array(ZONES).fill(1 / ZONES);

export class Brain {
  constructor(saved) {
    this.counts = {};
    this.weights = {};
    for (const e of EXPERTS) {
      this.counts[e.id] = {};
      this.weights[e.id] = 1 / EXPERTS.length;
    }
    this.observed = 0;
    this.recent = []; // 1 if the top guess was right, 0 if not
    if (saved) Object.assign(this, JSON.parse(JSON.stringify(saved)));
  }

  expertGuess(expert, ctx) {
    const key = expert.key(ctx);
    const row = key == null ? null : this.counts[expert.id][key];
    if (!row) return uniform();
    const total = row.reduce((a, b) => a + b, 0) + PRIOR * ZONES;
    return row.map((n) => (n + PRIOR) / total);
  }

  // The keeper's prediction for the next shot.
  predict(ctx) {
    const mix = new Array(ZONES).fill(0);
    let totalWeight = 0;
    const byExpert = {};
    for (const e of EXPERTS) {
      const guess = this.expertGuess(e, ctx);
      byExpert[e.id] = guess;
      const w = this.weights[e.id];
      totalWeight += w;
      for (let z = 0; z < ZONES; z++) mix[z] += w * guess[z];
    }
    for (let z = 0; z < ZONES; z++) mix[z] /= totalWeight;
    let zone = 0;
    for (let z = 1; z < ZONES; z++) if (mix[z] > mix[zone]) zone = z;
    return { dist: mix, zone, confidence: mix[zone], byExpert };
  }

  // Learn from a shot: ctx is the situation before it, zone is where you aimed.
  observe(ctx, zone) {
    const prediction = this.predict(ctx);
    // Only score its read when it had an opinion. A near-blind guess (all zones about equal)
    // would otherwise count as "right" whenever you happened to shoot at its default zone.
    if (prediction.confidence >= OPINION) {
      this.recent.push(prediction.zone === zone ? 1 : 0);
      if (this.recent.length > ACCURACY_WINDOW) this.recent.shift();
    }

    // 1. Update trust: each expert loses trust in proportion to how surprised it was.
    let sum = 0;
    for (const e of EXPERTS) {
      const p = Math.max(1e-3, prediction.byExpert[e.id][zone]);
      const loss = -Math.log(p) / Math.log(ZONES); // about 1 for a blind guess, near 0 for a confident right one
      this.weights[e.id] *= Math.exp(-LEARNING_RATE * loss);
      sum += this.weights[e.id];
    }
    for (const e of EXPERTS) {
      this.weights[e.id] = (1 - SHARE) * (this.weights[e.id] / sum) + SHARE / EXPERTS.length;
    }

    // 2. Fade old counts, then add this shot to every expert that applies.
    this.fade(SHOT_FADE);
    for (const e of EXPERTS) {
      const key = e.key(ctx);
      if (key == null) continue;
      const table = this.counts[e.id];
      if (!table[key]) table[key] = new Array(ZONES).fill(0);
      table[key][zone] += 1;
    }
    this.observed += 1;
    return prediction;
  }

  fade(factor) {
    for (const e of EXPERTS) {
      for (const row of Object.values(this.counts[e.id])) {
        for (let z = 0; z < ZONES; z++) row[z] *= factor;
      }
    }
  }

  // Called when the game loads, with the whole days since you last played.
  age(days) {
    if (days > 0) this.fade(Math.pow(DAY_FADE, days));
  }

  // Share of the last few top guesses that were right. Blind guessing scores about 17%.
  get recentAccuracy() {
    if (this.recent.length === 0) return 0;
    return this.recent.reduce((a, b) => a + b, 0) / this.recent.length;
  }

  // Turn the strongest patterns into plain sentences, strongest first.
  habits(max = 3, minZ = MIN_Z) {
    const favourite = this.counts['favourite'].all;
    if (!favourite) return [];
    const base = share(favourite);
    const found = [];

    for (const e of EXPERTS) {
      if (e.id === 'after-two') continue; // too fiddly to say in one sentence
      for (const [key, row] of Object.entries(this.counts[e.id])) {
        const n = row.reduce((a, b) => a + b, 0);
        if (n < MIN_EVIDENCE) continue;
        const pattern = strongestPattern(row, n);
        if (!pattern) continue;
        // Compare against what you'd do anyway (your usual shot), or against pure chance for your
        // overall favourite. A habit only counts if it's well beyond what luck could produce
        // (a z-score of at least MIN_Z, strict because it checks many situations at once).
        const expected = e.id === 'favourite' ? pattern.chance : Math.max(patternShare(base, pattern), pattern.chance);
        const z = (pattern.share - expected) / Math.sqrt((expected * (1 - expected)) / n);
        if (z < minZ) continue;
        found.push({ text: sentence(e.id, key, pattern), strength: z, share: pattern.share, shots: Math.round(n) });
      }
    }
    found.sort((a, b) => b.strength - a.strength);
    return found.slice(0, max);
  }
}

function share(row) {
  const n = row.reduce((a, b) => a + b, 0) || 1;
  return row.map((v) => v / n);
}

// The most specific pattern that holds often enough: an exact zone, then a side, then a height.
function strongestPattern(row, n) {
  const p = row.map((v) => v / n);
  let zone = 0;
  for (let z = 1; z < ZONES; z++) if (p[z] > p[zone]) zone = z;
  if (p[zone] >= 0.5) return { kind: 'zone', value: zone, share: p[zone], chance: 1 / 6 };

  const sides = [p[0] + p[3], p[1] + p[4], p[2] + p[5]];
  let side = 0;
  for (let s = 1; s < 3; s++) if (sides[s] > sides[side]) side = s;
  if (sides[side] >= 0.65) return { kind: 'side', value: side, share: sides[side], chance: 1 / 3 };

  const low = p[0] + p[1] + p[2];
  if (low >= 0.75) return { kind: 'height', value: 0, share: low, chance: 1 / 2 };
  if (1 - low >= 0.75) return { kind: 'height', value: 1, share: 1 - low, chance: 1 / 2 };
  return null;
}

function patternShare(dist, pattern) {
  if (pattern.kind === 'zone') return dist[pattern.value];
  if (pattern.kind === 'side') return dist[pattern.value] + dist[pattern.value + 3];
  const low = dist[0] + dist[1] + dist[2];
  return pattern.value === 0 ? low : 1 - low;
}

const SIDE_WORDS = ['to the left', 'down the middle', 'to the right'];
const HEIGHT_WORDS = ['low', 'high'];
const RESULT_WORDS = { goal: 'After you score', save: 'After I save one', miss: 'After you miss' };
const PRESSURE_WORDS = { behind: "When you're behind", level: "When it's level", ahead: "When you're ahead" };
const SHOT_WORDS = ['', 'On your first shot', 'On your second shot', 'On your third shot', 'On your fourth shot', 'On your last shot'];
const LOOK_WORDS = ['When you look left', '', 'When you look right'];

function targetWords(pattern) {
  if (pattern.kind === 'zone') return ZONE_NAMES[pattern.value];
  if (pattern.kind === 'side') return SIDE_WORDS[pattern.value];
  return HEIGHT_WORDS[pattern.value];
}

function sentence(expertId, key, pattern) {
  const where = targetWords(pattern);
  const pct = Math.round(pattern.share * 100);
  switch (expertId) {
    case 'favourite': return `You go ${where} ${pct}% of the time.`;
    case 'after-zone': return `After shooting ${ZONE_NAMES[Number(key)]}, you go ${where} ${pct}% of the time.`;
    case 'after-result': return `${RESULT_WORDS[key]}, you go ${where} ${pct}% of the time.`;
    case 'pressure': return `${PRESSURE_WORDS[key]}, you go ${where} ${pct}% of the time.`;
    case 'shot-number': return `${SHOT_WORDS[Number(key)]}, you go ${where} ${pct}% of the time.`;
    case 'look': return `${LOOK_WORDS[Number(key)]}, you go ${where} ${pct}% of the time.`;
    default: return `You go ${where} ${pct}% of the time.`;
  }
}

// Build the situation before a shot, from the shots already taken this round.
// history: [{ zone, outcome }] for this session, round: outcomes so far this round.
export function contextFor(history, roundOutcomes, look = null) {
  const last = history[history.length - 1];
  const before = history[history.length - 2];
  const goals = roundOutcomes.filter((o) => o === 'goal').length;
  const others = roundOutcomes.length - goals;
  return {
    prevZone: last ? last.zone : null,
    prev2Zone: before ? before.zone : null,
    prevOutcome: last ? last.outcome : null,
    pressure: goals > others ? 'ahead' : goals < others ? 'behind' : 'level',
    shotIndex: roundOutcomes.length + 1,
    look, // null, 0 (looked left) or 2 (looked right)
  };
}
