// The rules of a penalty: goal geometry, shot physics and whether the keeper saves it.
// Everything is in metres and seconds, seen face-on from the penalty spot.
// Pure functions only, so the browser game and the test simulations share one set of rules.

export const GOAL_W = 7.32;
export const GOAL_H = 2.44;
export const BALL_R = 0.11;

// Six zones: three columns (left, centre, right) by two rows (low, high).
// Zone index = row * 3 + column, so 0 = bottom left and 5 = top right.
export const ZONES = 6;
export const ZONE_NAMES = ['bottom left', 'bottom centre', 'bottom right', 'top left', 'top centre', 'top right'];

export function zoneOf(x, y) {
  const col = Math.min(2, Math.max(0, Math.floor(x / (GOAL_W / 3))));
  const row = y >= GOAL_H / 2 ? 1 : 0;
  return row * 3 + col;
}

export function zoneCentre(zone) {
  const col = zone % 3;
  const row = Math.floor(zone / 3);
  return { x: (col + 0.5) * (GOAL_W / 3), y: (row + 0.5) * (GOAL_H / 2) };
}

// The keeper starts in the middle of the goal, about chest height.
export const KEEPER = {
  home: { x: GOAL_W / 2, y: 1.0 },
  reach: 0.78,     // how far the gloves reach from the body's centre
  speed: 4.6,      // how fast the keeper moves across the goal
  reaction: 0.34,  // delay before a keeper who hasn't guessed can react
  // Tuned with tests/tune.mjs so a keeper that only reacts saves about 28% of
  // sensible, unpredictable penalties (about 69% go in, 3% miss).
};

// Power is 0..1. A soft, placed shot takes 0.85 s to arrive; a full blast takes 0.4 s.
export function flightTime(power) {
  return 0.85 - 0.45 * power;
}

// How far a shot can stray from where you aimed (one standard deviation, metres).
// Placed shots go where you aim. Past 60% power, accuracy drops quickly.
export function spread(power) {
  return 0.12 + 0.45 * Math.max(0, power - 0.6) / 0.4;
}

function gaussian(rnd) {
  const u = Math.max(1e-9, rnd());
  const v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Where the keeper is at time t (seconds after the kick), for a given plan.
// "commit": dived at the kick, towards the zone it predicted.
// "react": waited for the reaction delay, then went for the ball.
export function keeperAt(plan, t, target) {
  const home = KEEPER.home;
  let goal;
  let moveTime;
  if (plan.mode === 'commit') {
    goal = zoneCentre(plan.zone);
    moveTime = t;
  } else {
    goal = { x: Math.min(GOAL_W, Math.max(0, target.x)), y: Math.min(GOAL_H, Math.max(0, target.y)) };
    moveTime = Math.max(0, t - KEEPER.reaction);
  }
  const dx = goal.x - home.x;
  const dy = goal.y - home.y;
  const dist = Math.hypot(dx, dy);
  const travelled = Math.min(dist, KEEPER.speed * moveTime);
  const k = dist === 0 ? 0 : travelled / dist;
  return { x: home.x + dx * k, y: home.y + dy * k };
}

// Resolve one penalty. aim = {x, y} in goal metres, power 0..1, plan from the keeper.
// Returns where the ball went, when it arrived, where the keeper was, and the result.
export function resolveShot(aim, power, plan, rnd) {
  const s = spread(power);
  const target = { x: aim.x + gaussian(rnd) * s, y: Math.max(0, aim.y + gaussian(rnd) * s * 0.7) };
  const time = flightTime(power);
  const keeper = keeperAt(plan, time, target);

  const inside = target.x > BALL_R && target.x < GOAL_W - BALL_R && target.y < GOAL_H - BALL_R;
  if (!inside) return { target, time, keeper, outcome: 'miss', gap: Infinity };

  const gap = Math.hypot(target.x - keeper.x, target.y - keeper.y) - KEEPER.reach;
  return { target, time, keeper, outcome: gap <= 0 ? 'save' : 'goal', gap };
}

// A small seeded random generator, so simulations are repeatable.
export function seededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
