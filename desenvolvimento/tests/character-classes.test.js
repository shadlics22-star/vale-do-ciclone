'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const classes = require('../character-classes.js');
const combat = require('../combat-systems.js');

const EXPECTED = [
  // id, base FOR/DES/INT, vida (50+2*FOR), mana (30+2*INT), ES (INT*0.5), evasão (2*DES)
  ['barbaro',    { strength: 16, dexterity: 8,  intelligence: 6  }, 82, 42, 3,   16],
  ['feiticeira', { strength: 6,  dexterity: 8,  intelligence: 16 }, 62, 62, 8,   16],
  ['paladino',   { strength: 13, dexterity: 7,  intelligence: 10 }, 76, 50, 5,   14],
  ['espadachim', { strength: 12, dexterity: 13, intelligence: 5  }, 74, 40, 2.5, 26],
  ['andarilho',  { strength: 8,  dexterity: 16, intelligence: 6  }, 66, 42, 3,   32],
  ['necromante', { strength: 7,  dexterity: 9,  intelligence: 14 }, 64, 58, 7,   18],
  ['errante',    { strength: 10, dexterity: 10, intelligence: 10 }, 70, 50, 5,   20]
];

test('registry exposes exactly the seven authored classes in fixed order', () => {
  const list = classes.listClasses();
  assert.deepEqual(list.map(d => d.id), EXPECTED.map(e => e[0]));
  for (const def of list) {
    assert.equal(typeof def.displayName, 'string');
    assert.ok(def.displayName.length > 0);
    assert.equal(typeof def.startNodeId, 'string');
    assert.ok(def.startNodeId.length > 0);
    assert.ok(Object.isFrozen(def), 'class defs are frozen');
  }
  assert.equal(new Set(list.map(d => d.startNodeId)).size, 7, 'each class has its own start node');
  assert.equal(new Set(list.map(d => d.startSector)).size, 7, 'each class starts in its own sector');
});

test('every class spends the same closed attribute budget of 30', () => {
  assert.equal(classes.ATTRIBUTE_BUDGET, 30);
  for (const [id, attrs] of EXPECTED) {
    const def = classes.getClassDef(id);
    assert.deepEqual(def.baseAttributes, attrs, id);
    const total = attrs.strength + attrs.dexterity + attrs.intelligence;
    assert.equal(total, classes.ATTRIBUTE_BUDGET, id + ' sums to the shared budget');
  }
});

test('derived stats match the existing createCombatant formulas for all seven classes', () => {
  for (const [id, attrs, life, mana, shield, evasion] of EXPECTED) {
    const derived = classes.getDerivedStats(id, combat);
    assert.deepEqual(derived.attributes, attrs, id);
    assert.equal(derived.life.max, life, id + ' life');
    assert.equal(derived.life.current, life, id + ' starts at full life');
    assert.equal(derived.mana.max, mana, id + ' mana');
    assert.equal(derived.energyShield.max, shield, id + ' energy shield');
    assert.equal(derived.evasion, evasion, id + ' evasion');
    // Cross-check against a direct createCombatant call with the same attributes.
    const direct = combat.createCombatant({ attributes: { ...attrs } });
    assert.equal(derived.life.max, direct.resources.life.max);
    assert.equal(derived.mana.max, direct.resources.mana.max);
    assert.equal(derived.energyShield.max, direct.resources.energyShield.max);
    assert.equal(derived.evasion, direct.defense.evasion);
  }
});

test('dossier examples: Bárbaro has 82 life / 42 mana, Feiticeira has 62 mana / 8 ES', () => {
  const barbaro = classes.getDerivedStats('barbaro', combat);
  assert.equal(barbaro.life.max, 82);
  assert.equal(barbaro.mana.max, 42);
  const feiticeira = classes.getDerivedStats('feiticeira', combat);
  assert.equal(feiticeira.mana.max, 62);
  assert.equal(feiticeira.energyShield.max, 8);
});

test('createCharacter builds a level-1 combatant fed by the class base attributes', () => {
  for (const [id, attrs, life] of EXPECTED) {
    const character = classes.createCharacter(id, combat);
    assert.equal(character.classId, id);
    assert.equal(character.level, 1);
    assert.equal(character.xp, 0);
    assert.equal(character.startNodeId, classes.getClassDef(id).startNodeId);
    assert.deepEqual(character.combatant.attributes, attrs, id);
    assert.equal(character.combatant.resources.life.max, life, id);
    assert.ok(Object.isFrozen(character), 'character snapshot is frozen');
  }
});

test('unknown class id fails with the stable contract error', () => {
  assert.throws(() => classes.getClassDef('mago'), { name: 'TypeError', message: 'Unknown class id: mago' });
  assert.throws(() => classes.createCharacter('mago', combat), { name: 'TypeError', message: 'Unknown class id: mago' });
  assert.throws(() => classes.getDerivedStats('', combat), { name: 'TypeError', message: 'Unknown class id: ' });
});

test('createCharacter without combat systems available fails closed', () => {
  // Requiring combat-systems.js in this process also publishes the global;
  // hide it temporarily to prove the factory does not silently improvise.
  const saved = globalThis.ValeCombatSystems;
  delete globalThis.ValeCombatSystems;
  try {
    assert.throws(() => classes.createCharacter('barbaro'), { name: 'TypeError', message: /ValeCombatSystems is required/ });
  } finally {
    globalThis.ValeCombatSystems = saved;
  }
});
