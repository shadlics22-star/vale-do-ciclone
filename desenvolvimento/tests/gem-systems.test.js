'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const gems = require('../gem-systems.js');

// The numbers pinned here are the CURRENT live behavior of index.html, which
// hardcodes the five sword gems by index in stats()/swing()/worldOnKill().
// If any of these change, the game behavior changed — that is the point.
const close = (actual, expected, label) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, label + ': expected ' + expected + ', got ' + actual);

test('catalog holds the Ciclone and the five current supports in legacy order', () => {
  assert.equal(gems.getSkillDef().id, 'ciclone');
  assert.deepEqual(gems.getSkillDef().base, { area: 1, rate: 1, damage: 1, hits: 1, perHitFactor: 1, onKillHeal: 0 });
  assert.deepEqual(gems.listSupports().map(d => d.id),
    ['area-ampliada', 'ritmo-acelerado', 'dano-ampliado', 'golpe-duplo', 'cura-por-abate']);
  assert.ok(Object.isFrozen(gems.listSupports()));
});

test('official example: Ciclone area 1 + linked +25% support resolves to exactly 1.25', () => {
  const resolved = gems.resolveSkill({ swordEquipped: true, activeSupportIds: ['area-ampliada'] });
  assert.equal(resolved.area, 1.25);
});

test('all five supports on + sword equipped reproduce today\'s numbers', () => {
  const resolved = gems.resolveSkill({ swordEquipped: true, legacyGems: [true, true, true, true, true] });
  assert.equal(resolved.area, 1.25, 'area: 1 * (1 + 0.25)');
  close(resolved.rate, 1.3, 'rate: 1 * (1 + 0.30)');
  close(resolved.damage, 1.4, 'damage: 1 * (1 + 0.40)');
  assert.equal(resolved.hits, 2, 'double strike swings twice');
  close(resolved.perHitFactor, 0.65, 'each hit lands at 65%');
  close(resolved.perHitFactor * resolved.hits, 1.3, 'total swing factor is 2 x 0.65');
  assert.equal(resolved.onKillHeal, 3, '+3 HP per kill');
  assert.deepEqual(resolved.activeSupports,
    ['area-ampliada', 'ritmo-acelerado', 'dano-ampliado', 'golpe-duplo', 'cura-por-abate']);
});

test('no supports active resolves to the bare skill, sword or not', () => {
  for (const swordEquipped of [true, false]) {
    const resolved = gems.resolveSkill({ swordEquipped, legacyGems: [false, false, false, false, false] });
    assert.deepEqual(
      { area: resolved.area, rate: resolved.rate, damage: resolved.damage, hits: resolved.hits, perHitFactor: resolved.perHitFactor, onKillHeal: resolved.onKillHeal },
      { area: 1, rate: 1, damage: 1, hits: 1, perHitFactor: 1, onKillHeal: 0 });
  }
});

test('without the sword, area/rate/damage stay at base (stats() gating)', () => {
  const resolved = gems.resolveSkill({ swordEquipped: false, legacyGems: [true, true, true, true, true] });
  assert.equal(resolved.area, 1);
  assert.equal(resolved.rate, 1);
  assert.equal(resolved.damage, 1);
});

test('on-kill heal is NOT sword-gated, mirroring worldOnKill()', () => {
  const resolved = gems.resolveSkill({ swordEquipped: false, activeSupportIds: ['cura-por-abate'] });
  assert.equal(resolved.onKillHeal, 3);
});

test('each support resolves in isolation to its own hardcoded effect', () => {
  const only = id => gems.resolveSkill({ swordEquipped: true, activeSupportIds: [id] });
  assert.equal(only('area-ampliada').area, 1.25);
  assert.equal(only('area-ampliada').damage, 1);
  close(only('ritmo-acelerado').rate, 1.3, 'rate alone');
  assert.equal(only('ritmo-acelerado').area, 1);
  close(only('dano-ampliado').damage, 1.4, 'damage alone');
  const double = only('golpe-duplo');
  assert.equal(double.hits, 2);
  close(double.perHitFactor, 0.65, 'per-hit alone');
  assert.equal(only('cura-por-abate').onKillHeal, 3);
  assert.equal(only('cura-por-abate').area, 1);
});

test('legacy adapter maps the 5 booleans to support ids in socket order', () => {
  assert.deepEqual(gems.legacyActive([true, false, true, false, true]),
    ['area-ampliada', 'dano-ampliado', 'cura-por-abate']);
  assert.deepEqual(gems.legacyActive([false, false, false, false, false]), []);
  assert.throws(() => gems.legacyActive([true, true]), { name: 'TypeError', message: /array of 5 booleans/ });
  assert.throws(() => gems.legacyActive('all'), { name: 'TypeError', message: /array of 5 booleans/ });
});

test('unknown support id fails with a stable error and nothing resolves partially', () => {
  assert.throws(() => gems.getSupportDef('meteoro'), { name: 'TypeError', message: 'Unknown support gem id: meteoro' });
  assert.throws(() => gems.resolveSkill({ swordEquipped: true, activeSupportIds: ['area-ampliada', 'meteoro'] }),
    { name: 'TypeError', message: 'Unknown support gem id: meteoro' });
});
