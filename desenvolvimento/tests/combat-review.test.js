'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const combat = require('../combat-systems.js');

function seeded(seed) {
  let x = seed >>> 0;
  return () => {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    return (x >>> 0) / 0x100000000;
  };
}

const close = (a, b, epsilon = 1e-8) => assert.ok(Math.abs(a - b) <= epsilon, `${a} not close to ${b}`);

test('review: normalization merges duplicate ailment types and prevents stacked duplicate DoT', () => {
  const source = {
    resources: { life: { current: 100, max: 100 }, energyShield: { current: 0, max: 0 } },
    ailments: [
      { type: 'poisoned', duration: 1, magnitude: 3 },
      { type: 'poisoned', duration: 4, magnitude: 8 },
      { type: 'unknown', duration: 50, magnitude: 50 }
    ]
  };
  const c = combat.createCombatant(source);
  assert.deepEqual(c.ailments, [{ type: 'poisoned', duration: 4, magnitude: 8 }]);
  assert.equal(combat.tickCombatant(c, 1).resources.life.current, 92);
  assert.equal(source.ailments.length, 3, 'input is not mutated');
});

test('review: physical bleeding DoT ignores hit-only armor and is invariant to tick subdivision', () => {
  const c = combat.createCombatant({
    resources: { life: { current: 100, max: 100 }, energyShield: { current: 0, max: 0 } },
    defense: { armor: 1000 },
    ailments: [{ type: 'bleeding', duration: 2, magnitude: 10 }]
  });
  const oneStep = combat.tickCombatant(c, 1);
  const twoSteps = combat.tickCombatant(combat.tickCombatant(c, 0.5), 0.5);
  close(oneStep.resources.life.current, 90);
  close(twoSteps.resources.life.current, oneStep.resources.life.current);
});

test('review: seeded randomized hit resolution preserves finite bounded resources and purity', () => {
  const rand = seeded(0x5eedc0de);
  for (let i = 0; i < 2500; i++) {
    const maxLife = rand() * 10000;
    const maxEs = rand() * 10000;
    const defender = combat.createCombatant({
      attributes: { strength: rand() * 300, dexterity: rand() * 300, intelligence: rand() * 300 },
      resources: {
        life: { max: maxLife, current: rand() * maxLife },
        mana: { max: 500, current: rand() * 500 },
        energyShield: { max: maxEs, current: rand() * maxEs }
      },
      defense: {
        armor: rand() * 1e6,
        evasion: rand() * 1e6,
        blockChance: rand(), blockEffect: rand(),
        resistances: { fire: rand() * 2 - 0.5, cold: rand() * 2 - 0.5, lightning: rand() * 2 - 0.5, chaos: rand() * 2 - 0.5 }
      },
      charges: { endurance: Math.floor(rand() * 4) }
    });
    const attacker = combat.createCombatant({
      damage: { physical: rand() * 1e5, fire: rand() * 1e5, cold: rand() * 1e5, lightning: rand() * 1e5, chaos: rand() * 1e5 },
      critical: { chance: rand(), multiplier: 1 + rand() * 5 }
    });
    const raw = { ...attacker.damage };
    const before = structuredClone(defender);
    const resolved = combat.resolveHit(defender, raw, {
      attacker,
      rolls: { evasion: rand(), critical: rand(), block: rand() }
    });
    const after = resolved.state;
    for (const pool of ['life', 'mana', 'energyShield']) {
      assert.ok(Number.isFinite(after.resources[pool].current));
      assert.ok(after.resources[pool].current >= 0);
      assert.ok(after.resources[pool].current <= after.resources[pool].max);
    }
    for (const value of Object.values(resolved.outcome.byType)) assert.ok(Number.isFinite(value) && value >= 0);
    assert.ok(Number.isFinite(resolved.outcome.dealt) && resolved.outcome.dealt >= 0);
    assert.deepEqual(defender, before, 'defender input remains unchanged');
    assert.ok(after.resources.life.current <= defender.resources.life.current);
    assert.ok(after.resources.energyShield.current <= defender.resources.energyShield.current);
  }
});

test('review: hostile magnitude values remain finite and malformed negative damage cannot heal', () => {
  const attacker = combat.createCombatant({
    damage: { physical: Number.MAX_VALUE, fire: Number.MAX_VALUE, cold: -100, lightning: NaN, chaos: Infinity },
    critical: { chance: Infinity, multiplier: Number.MAX_VALUE }
  });
  const calculated = combat.calculateDamage(attacker, undefined, { critical: true, damageMultiplier: Number.MAX_VALUE });
  assert.ok(Number.isFinite(calculated.total));
  assert.ok(Object.values(calculated.components).every(n => Number.isFinite(n) && n >= 0));
  const target = combat.createCombatant({ resources: { life: { current: 50, max: 50 } } });
  const result = combat.resolveHit(target, { physical: -1e10, fire: NaN, chaos: Infinity }, { evaded: false, blocked: false });
  assert.equal(result.state.resources.life.current, 50);
  assert.equal(result.outcome.dealt, 0);
});

test('review: 100% configured block is reliable for any legal unit roll below one', () => {
  const target = combat.createCombatant({
    resources: { life: { current: 100, max: 100 }, energyShield: { current: 0, max: 0 } },
    defense: { blockChance: 1, blockEffect: 1 }
  });
  for (const roll of [0, 0.5, 0.999999999999]) {
    const hit = combat.resolveHit(target, { fire: 100 }, { rolls: { block: roll }, evaded: false });
    assert.equal(hit.outcome.blocked, true);
    assert.equal(hit.outcome.dealt, 0);
  }
});
