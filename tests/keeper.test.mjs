// Automated checks that the keeper is fair, learns, adapts and only reports real habits.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, SHOOTERS, switcherRun } from './sim.mjs';

test('fair: against an unpredictable shooter it saves no more than a keeper that only reacts', () => {
  const plain = run(SHOOTERS.random, { learning: false });
  const smart = run(SHOOTERS.random);
  assert.ok(smart.saved <= plain.saved + 3, `learning ${smart.saved}% vs plain ${plain.saved}%`);
  assert.ok(smart.divedEarly <= 5, `dived early ${smart.divedEarly}%`);
});

test('learns: against a shooter with habits it saves clearly more than a reacting keeper', () => {
  const plain = run(SHOOTERS.habits, { learning: false });
  const smart = run(SHOOTERS.habits);
  assert.ok(smart.saved >= plain.saved + 8, `learning ${smart.saved}% vs plain ${plain.saved}%`);
  assert.ok(smart.readRight >= 40, `read right ${smart.readRight}%`);
});

test('reads bluffs: a shooter who always looks left and shoots right gets caught', () => {
  const plain = run(SHOOTERS.bluffer, { learning: false });
  const smart = run(SHOOTERS.bluffer);
  assert.ok(smart.saved >= plain.saved + 8, `learning ${smart.saved}% vs plain ${plain.saved}%`);
});

test('adapts: after a shooter changes habits, its reads recover within about 20-60 shots', () => {
  const r = switcherRun();
  const rate = (a, b) => r.rightByShot.slice(a, b).reduce((x, y) => x + y, 0) / (b - a);
  assert.ok(rate(300, 320) < 0.3, 'it should be fooled right after the switch');
  assert.ok(rate(320, 360) > 0.35, `recovered to ${Math.round(rate(320, 360) * 100)}%`);
});

test('honest notebook: no made-up habits for a random shooter over a long run', () => {
  assert.equal(run(SHOOTERS.random).habits.length, 0);
});
