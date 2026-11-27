// How the keeper turns its brain's prediction into a decision.
//
// A real keeper either guesses and dives early, or waits and reacts. This one
// works out which gives the better chance of a save:
//   diving early saves about 73% of shots if it picked the right zone, and none if it didn't;
//   reacting saves almost everything down the middle but only 9-14% in the corners.
// It weighs those against how likely its read is to be right, using both its
// confidence and how often it has actually been right lately, and dives early only
// when that beats reacting. So an unpredictable shooter only ever faces a keeper
// that reacts, and a keeper never dives early for the middle.

// Measured with tests/measure.mjs (realistic shots, varied power), per zone:
// bottom left, bottom centre, bottom right, top left, top centre, top right.
export const DIVE_SAVE = [0.74, 0.75, 0.75, 0.72, 0.73, 0.72];
export const REACT_SAVE = [0.14, 0.99, 0.14, 0.09, 0.94, 0.09];

export const MIN_SHOTS = 5;           // shots it must watch before it ever dives early
export const FOOLED_CONFIDENCE = 0.4; // a read this sure that guesses wrong counts as "fooled"

export function decide(prediction, brain, rnd) {
  const ready = brain.observed >= MIN_SHOTS;
  // How likely the read is right: its confidence, tempered by its real recent hit rate.
  const pRight = brain.recent.length >= 5 ? (prediction.confidence + brain.recentAccuracy) / 2 : prediction.confidence;
  const z = prediction.zone;

  // Expected save chance if it reacts: rescale the prediction so the top zone carries pRight.
  const rest = 1 - prediction.confidence;
  let reactSave = 0;
  for (let k = 0; k < 6; k++) {
    const p = k === z ? pRight : rest > 0 ? (prediction.dist[k] / rest) * (1 - pRight) : 0;
    reactSave += p * REACT_SAVE[k];
  }
  const diveSave = pRight * DIVE_SAVE[z];
  const edge = diveSave - reactSave;

  // When diving is better, it usually dives, more surely the bigger the edge,
  // so the player can't learn an exact rule to play against.
  const chance = ready && edge > 0 ? Math.min(1, 0.5 + edge / 0.15) : 0;
  const commit = rnd() < chance;
  return { mode: commit ? 'commit' : 'react', zone: z, confidence: prediction.confidence, edge };
}

// You fooled it when it dived early on a confident read and you scored somewhere else.
export function fooled(plan, result, aimZone) {
  return plan.mode === 'commit' && plan.confidence >= FOOLED_CONFIDENCE &&
    result.outcome === 'goal' && aimZone !== plan.zone;
}
