'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const combat = require('../combat-systems.js');

const bare = extra => combat.createCombatant({
  attributes: { strength: 10, dexterity: 10, intelligence: 10 },
  resources: { life: { current: 100, max: 100 }, mana: { current: 0, max: 0 }, energyShield: { current: 0, max: 0 } },
  critical: { chance: 0, multiplier: 1.5 },
  ...extra
});

test('public API is available through CommonJS', () => {
  for (const name of ['createCombatant', 'calculateDamage', 'resolveHit', 'tickCombatant', 'addCharge']) {
    assert.equal(typeof combat[name], 'function');
  }
});

test('the same module attaches to the browser global without CommonJS', () => {
  const sandbox = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../combat-systems.js'), 'utf8'), sandbox);
  assert.equal(typeof sandbox.ValeCombatSystems.createCombatant, 'function');
  assert.equal(sandbox.ValeCombatSystems.createCombatant().resources.life.max, 70);
});

test('defaults create a useful character and preserve supplied stats/resources', () => {
  const d = combat.createCombatant();
  assert.deepEqual(d.attributes, { strength: 10, dexterity: 10, intelligence: 10 });
  assert.deepEqual(d.resources.life, { current: 70, max: 70 });
  assert.deepEqual(d.resources.mana, { current: 50, max: 50 });
  assert.deepEqual(d.resources.energyShield, { current: 5, max: 5 });
  assert.equal(d.defense.evasion, 20);
  const c = combat.createCombatant({
    attributes: { strength: 22, dexterity: 17, intelligence: 31 },
    resources: { life: { current: 44, max: 90 }, mana: { current: 8, max: 60 }, energyShield: { current: 3, max: 20 } },
    defense: { armor: 120, evasion: 80, resistances: { fire: 0.4 }, blockChance: 0.2 },
    damage: { physical: 12, lightning: 4 }
  });
  assert.equal(c.attributes.strength, 22);
  assert.deepEqual(c.resources.life, { current: 44, max: 90 });
  assert.equal(c.defense.armor, 120);
  assert.equal(c.defense.resistances.fire, 0.4);
  assert.equal(c.damage.lightning, 4);
});

test('dexterity increases default evasion and can avoid a rolled attack', () => {
  const c = combat.createCombatant({ attributes: { dexterity: 100 } });
  assert.equal(c.defense.evasion, 200);
  const result = combat.resolveHit(c, { physical: 10 }, { rolls: { evasion: 0.6 } });
  assert.equal(result.outcome.evaded, true);
});

test('constructing or calculating never mutates caller-owned data', () => {
  const source = { attributes: { strength: 18 }, damage: { physical: 9 } };
  const before = structuredClone(source);
  const c = combat.createCombatant(source);
  combat.calculateDamage(c);
  assert.deepEqual(source, before);
});

test('damage calculation combines typed base damage and supports a forced noncritical hit', () => {
  const a = bare({ damage: { physical: 10, fire: 5 } });
  const result = combat.calculateDamage(a, undefined, { critical: false });
  assert.deepEqual(result.components, { physical: 10, fire: 5, cold: 0, lightning: 0, chaos: 0 });
  assert.equal(result.total, 15);
  assert.equal(result.critical, false);
});

test('critical hits apply multiplier and can be selected deterministically', () => {
  const a = bare({ critical: { chance: 0.5, multiplier: 2 } });
  assert.equal(combat.calculateDamage(a, { physical: 20 }, { critical: true }).total, 40);
  assert.equal(combat.calculateDamage(a, { physical: 20 }, { rolls: { critical: 0.4 } }).critical, true);
  assert.equal(combat.calculateDamage(a, { physical: 20 }, { rolls: { critical: 0.8 } }).critical, false);
});

test('charges cap, consume, and provide actual damage/defense bonuses', () => {
  let c = bare({ critical: { chance: 0.1, multiplier: 1.5 } });
  c = combat.addCharge(c, 'power', 99);
  c = combat.addCharge(c, 'frenzy', 2);
  c = combat.addCharge(c, 'endurance', 1);
  assert.deepEqual(c.charges, { power: 3, frenzy: 2, endurance: 1 });
  assert.deepEqual(combat.chargeBonuses(c), { criticalChance: 0.25, damageMultiplier: 1.08, damageTakenMultiplier: 0.96 });
  assert.equal(combat.calculateDamage(c, { physical: 100 }, { critical: false }).total, 108);
  assert.deepEqual(combat.consumeCharge(c, 'power', 2).charges, { power: 1, frenzy: 2, endurance: 1 });
  assert.equal(combat.consumeCharge(c, 'frenzy', 99).charges.frenzy, 0);
});

test('armor mitigates physical damage using hit size, while elemental damage is separate', () => {
  const target = bare({ defense: { armor: 1000 } });
  const hit = combat.resolveHit(target, { physical: 100 }, { evaded: false, blocked: false });
  assert.equal(hit.outcome.byType.physical, 50);
  assert.equal(hit.outcome.lifeLost, 50);
  assert.equal(hit.state.resources.life.current, 50);
});

test('resistances reduce matching elements and are capped at 75 percent', () => {
  const target = bare({ defense: { resistances: { fire: 0.5, cold: 1, chaos: -0.5 } } });
  const hit = combat.resolveHit(target, { fire: 20, cold: 20, chaos: 20 }, { evaded: false, blocked: false });
  assert.equal(hit.outcome.byType.fire, 10);
  assert.equal(hit.outcome.byType.cold, 5);
  assert.equal(hit.outcome.byType.chaos, 30);
});

test('energy shield absorbs non-chaos damage before life; chaos bypasses it', () => {
  const target = bare({ resources: { life: { current: 100, max: 100 }, energyShield: { current: 20, max: 20 } } });
  const hit = combat.resolveHit(target, { fire: 20, chaos: 10 }, { evaded: false, blocked: false });
  assert.equal(hit.outcome.energyShieldLost, 20);
  assert.equal(hit.outcome.lifeLost, 10);
  assert.equal(hit.state.resources.energyShield.current, 0);
  assert.equal(hit.state.resources.life.current, 90);
});

test('block chance and explicit deterministic rolls are honored', () => {
  const target = bare({ defense: { blockChance: 0.25, blockEffect: 0.6 } });
  const blocked = combat.resolveHit(target, { fire: 50 }, { evaded: false, rolls: { block: 0.1 } });
  assert.equal(blocked.outcome.blocked, true);
  assert.equal(blocked.outcome.lifeLost, 20);
  const notBlocked = combat.resolveHit(target, { fire: 50 }, { evaded: false, rolls: { block: 0.5 } });
  assert.equal(notBlocked.outcome.lifeLost, 50);
});

test('evasion can avoid a hit without changing resources', () => {
  const target = bare({ defense: { evasion: 100 } });
  const result = combat.resolveHit(target, { physical: 10 }, { rolls: { evasion: 0.4 } });
  assert.equal(result.outcome.evaded, true);
  assert.equal(result.outcome.dealt, 0);
  assert.equal(result.state.resources.life.current, 100);
});

test('endurance charges reduce damage taken', () => {
  let target = bare();
  target = combat.addCharge(target, 'endurance', 2);
  const result = combat.resolveHit(target, { fire: 100 }, { evaded: false, blocked: false });
  assert.equal(result.outcome.lifeLost, 92);
});

test('shocked increases incoming damage and chilled/weakened expose combat modifiers', () => {
  let target = combat.applyAilment(bare(), 'shocked', 5, 0);
  assert.equal(combat.resolveHit(target, { fire: 10 }, { evaded: false, blocked: false }).outcome.lifeLost, 12);
  const c = combat.applyAilment(combat.applyAilment(bare(), 'chilled', 3, 0), 'weakened', 3, 0);
  assert.deepEqual(combat.getAilmentModifiers(c), { actionSpeedMultiplier: 0.7, damageTakenMultiplier: 1, damageDealtMultiplier: 0.8 });
  assert.equal(combat.calculateDamage(c, { physical: 10 }, { critical: false }).total, 8);
});

test('damage cannot reduce life or shield below zero', () => {
  const target = bare({ resources: { life: { current: 3, max: 100 }, energyShield: { current: 2, max: 2 } } });
  const result = combat.resolveHit(target, { fire: 100, chaos: 100 }, { evaded: false, blocked: false });
  assert.equal(result.state.resources.life.current, 0);
  assert.equal(result.state.resources.energyShield.current, 0);
  assert.equal(result.outcome.dealt, 5);
});

test('ailments refresh by strongest duration/magnitude and can be removed', () => {
  let c = combat.applyAilment(bare(), 'poisoned', 2, 4);
  c = combat.applyAilment(c, 'poisoned', 1, 7);
  assert.deepEqual(c.ailments, [{ type: 'poisoned', duration: 2, magnitude: 7 }]);
  assert.deepEqual(combat.removeAilment(c, 'poisoned').ailments, []);
  assert.throws(() => combat.applyAilment(c, 'sleep', 1, 1), /Unknown ailment/);
});

test('burning deals fire damage over elapsed duration and respects resistance', () => {
  let c = bare({ resources: { life: { current: 100, max: 100 }, energyShield: { current: 0, max: 0 } }, defense: { resistances: { fire: 0.5 } } });
  c = combat.applyAilment(c, 'burning', 3, 10);
  const next = combat.tickCombatant(c, 2);
  assert.equal(next.resources.life.current, 90);
  assert.deepEqual(next.ailments, [{ type: 'burning', duration: 1, magnitude: 10 }]);
  assert.equal(c.resources.life.current, 100, 'original object remains unchanged');
});

test('poison damage bypasses shield and ailment expires after its remaining time', () => {
  let c = bare({ resources: { life: { current: 100, max: 100 }, energyShield: { current: 25, max: 25 } } });
  c = combat.applyAilment(c, 'poisoned', 1, 7);
  const next = combat.tickCombatant(c, 4);
  assert.equal(next.resources.life.current, 93);
  assert.equal(next.resources.energyShield.current, 25);
  assert.deepEqual(next.ailments, []);
});

test('regeneration restores life, mana, and energy shield without exceeding maxima', () => {
  const c = bare({
    resources: { life: { current: 95, max: 100 }, mana: { current: 2, max: 10 }, energyShield: { current: 0, max: 8 } },
    regeneration: { life: 10, mana: 3, energyShield: 2 }
  });
  const next = combat.tickCombatant(c, 2);
  assert.deepEqual(next.resources, {
    life: { current: 100, max: 100 }, mana: { current: 8, max: 10 }, energyShield: { current: 4, max: 8 }
  });
});

test('invalid charge types are rejected and malformed numbers fall back safely', () => {
  assert.throws(() => combat.addCharge(bare(), 'rage', 1), /Unknown charge/);
  const c = combat.createCombatant({ attributes: { strength: Infinity }, defense: { armor: -5 }, critical: { chance: 3 } });
  assert.equal(c.attributes.strength, 10);
  assert.equal(c.defense.armor, 0);
  assert.equal(c.critical.chance, 1);
});
