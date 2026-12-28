'use strict';

// Etapa A (árvore passiva): the `increased` bucket generalized from maxLife
// only to { maxLife, maxMana, armor, evasion }. Every stat follows the PoE
// shape already proven for life: (base + flat) x (1 + sum of increased),
// with NO rounding (the module keeps pool/defense values as floats; only
// minionLimits floors). With increased zero everywhere the results must be
// identical to the pre-Etapa-A engine.
const test = require('node:test');
const assert = require('node:assert/strict');
const passive = require('../passive-systems.js');

function graph(nodes, connections) {
  return passive.createTree({ rootId: 'root', nodes, connections });
}
function allocateAll(tree, ids) {
  let state = passive.createState(tree, { startingPoints: ids.length });
  for (const id of ids) state = passive.allocateNode(tree, state, id);
  return state;
}
const BASE = {
  attributes: { strength: 10, dexterity: 10, intelligence: 10 },
  resources: { life: { current: 80, max: 100 }, mana: { current: 35, max: 50 } },
  defense: { armor: 30, evasion: 20 },
  damage: { physical: 10 }
};

test('increased math per stat: (base + flat) x (1 + increased), unrounded', () => {
  const tree = graph([
    { id: 'root', modifiers: {} },
    { id: 'n', modifiers: {
      maxLife: 20, maxMana: 10, armor: 20, evasion: 10,
      increased: { maxLife: 0.25, maxMana: 0.5, armor: 0.25, evasion: 0.5 }
    } }
  ], [['root', 'n']]);
  const applied = passive.applyPassiveEffects(BASE, tree, allocateAll(tree, ['n']));
  assert.equal(applied.resources.life.max, 150);   // (100 + 20) x 1.25
  assert.equal(applied.resources.mana.max, 90);    // (50 + 10) x 1.5
  assert.equal(applied.defense.armor, 62.5);       // (30 + 20) x 1.25 — float kept, no rounding
  assert.equal(applied.defense.evasion, 45);       // (20 + 10) x 1.5
});

test('increased stacks additively across nodes before the multiplication', () => {
  const tree = graph([
    { id: 'root', modifiers: {} },
    { id: 'a', modifiers: { maxMana: 10, armor: 20, increased: { maxMana: 0.5, armor: 0.25 } } },
    { id: 'b', modifiers: { increased: { maxMana: 0.25, armor: 0.25 } } }
  ], [['root', 'a'], ['a', 'b']]);
  const state = allocateAll(tree, ['a', 'b']);
  const effects = passive.aggregateEffects(tree, state);
  // Etapa 2 Fase 1: the increased bucket gained maxEnergyShield (0 here).
  // Etapa 2 Fase 3: the bucket gained accuracy (0 here) — same spec-change
  // pattern: the new key exists, zeroed, values unchanged.
  assert.deepEqual(effects.increased, { maxLife: 0, maxMana: 0.75, armor: 0.5, evasion: 0, maxEnergyShield: 0, accuracy: 0 });
  const applied = passive.applyPassiveEffects(BASE, tree, state);
  assert.equal(applied.resources.mana.max, 105);   // (50 + 10) x 1.75, not x1.5 then x1.25
  assert.equal(applied.defense.armor, 75);         // (30 + 20) x 1.5
});

test('equivalence: no increased anywhere reproduces the pre-Etapa-A values exactly', () => {
  const tree = graph([
    { id: 'root', modifiers: {} },
    { id: 'n', modifiers: {
      maxLife: 13, maxMana: 14, armor: 15, evasion: 16,
      attributes: { strength: 10, dexterity: 11, intelligence: 12 },
      damage: { physical: 5 }
    } }
  ], [['root', 'n']]);
  const state = allocateAll(tree, ['n']);
  const effects = passive.aggregateEffects(tree, state);
  // Etapa 2 Fase 1: the increased bucket gained maxEnergyShield (0 here).
  // Etapa 2 Fase 3: the bucket gained accuracy (0 here), same pattern.
  assert.deepEqual(effects.increased, { maxLife: 0, maxMana: 0, armor: 0, evasion: 0, maxEnergyShield: 0, accuracy: 0 });
  const applied = passive.applyPassiveEffects(BASE, tree, state);
  // The exact numbers the old flat-only engine produced for this character.
  assert.deepEqual(applied.attributes, { strength: 20, dexterity: 21, intelligence: 22 });
  assert.equal(applied.resources.life.max, 113);
  assert.equal(applied.resources.mana.max, 64);
  assert.equal(applied.defense.armor, 45);
  assert.equal(applied.defense.evasion, 36);
  assert.equal(applied.damage.physical, 15);
});

test('equivalence: explicit increased of zero is the same as no increased key', () => {
  const withZero = graph([
    { id: 'root', modifiers: {} },
    { id: 'n', modifiers: { maxMana: 14, armor: 15, increased: { maxMana: 0, armor: 0, evasion: 0, maxLife: 0 } } }
  ], [['root', 'n']]);
  const without = graph([
    { id: 'root', modifiers: {} },
    { id: 'n', modifiers: { maxMana: 14, armor: 15 } }
  ], [['root', 'n']]);
  const a = passive.applyPassiveEffects(BASE, withZero, allocateAll(withZero, ['n']));
  const b = passive.applyPassiveEffects(BASE, without, allocateAll(without, ['n']));
  assert.deepEqual(a, b);
});

test('increased stays fail-closed outside the four supported stats', () => {
  assert.throws(() => graph([{ id: 'root', modifiers: { increased: { strength: 0.2 } } }], []), /Unknown increased modifier/);
  assert.throws(() => graph([{ id: 'root', modifiers: { increased: { damage: 0.2 } } }], []), /Unknown increased modifier/);
  assert.throws(() => graph([{ id: 'root', modifiers: { increased: { evasion: 'fast' } } }], []), /Invalid numeric modifier/);
  assert.throws(() => graph([{ id: 'root', modifiers: { increased: { maxMana: 2000000 } } }], []), /Invalid numeric modifier/);
});
