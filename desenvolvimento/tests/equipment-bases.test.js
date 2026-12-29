'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const bases = require('../equipment-bases.js');

// Vini's socket table (26/12/2026), keyed by game slot + hands for weapons.
function viniRange(base) {
  if (base.slot === 'sword') return base.hands === 2 ? [1, 6] : [1, 3];
  if (base.slot === 'offhand') return [1, 3];
  if (base.slot === 'head' || base.slot === 'legs' || base.slot === 'hands' || base.slot === 'feet') return [1, 4];
  if (base.slot === 'body') return [1, 6];
  return [0, 0]; // waist, neck, ring
}

const EXPECTED_CLASSES = {
  // one-hand weapons (PoE 1 classification)
  'espadas-1h': 1, 'estocadas': 1, 'machados-1h': 1, 'macas-1h': 1, 'cetros': 1,
  'adagas': 1, 'adagas-runicas': 1, 'garras': 1, 'varinhas': 1,
  // two-hand weapons
  'espadas-2h': 2, 'machados-2h': 2, 'macas-2h': 2, 'cajados': 2, 'cajados-guerra': 2, 'arcos': 2,
  // off-hand
  'escudos': 'offhand', 'aljavas': 'offhand',
  // armour (legs is our own slot, kept)
  'elmos': null, 'armaduras': null, 'luvas': null, 'botas': null, 'calcas': null,
  // jewellery
  'cintos': null, 'aneis': null, 'amuletos': null
};

test('catalog has every PoE 1 class with the correct hands value', () => {
  const classes = bases.listClasses();
  assert.equal(classes.length, Object.keys(EXPECTED_CLASSES).length, 'class count');
  for (const [id, hands] of Object.entries(EXPECTED_CLASSES)) {
    const def = bases.getClassDef(id);
    assert.ok(def, 'class exists: ' + id);
    assert.equal(def.hands, hands, id + ' hands');
    assert.ok(def.label && def.label.length > 0, id + ' has a label');
  }
  assert.equal(bases.getClassDef('nao-existe'), null);
});

test('every class has 2-3 droppable bases in growing tiers', () => {
  for (const classDef of bases.listClasses()) {
    const rows = bases.listBases().filter(b => b.classId === classDef.id && b.droppable);
    assert.ok(rows.length >= 2 && rows.length <= 3, classDef.id + ' has ' + rows.length + ' bases');
    const tiers = rows.map(b => b.tier);
    assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b), classDef.id + ' tiers ordered');
    for (const b of rows) {
      assert.equal(b.slot, classDef.slot, b.id + ' slot follows its class');
      assert.equal(b.hands, classDef.hands, b.id + ' hands follows its class');
      assert.ok(b.minLevel >= 1, b.id + ' has a minimum level');
    }
  }
});

test('every base socket range matches Vini table exactly', () => {
  for (const b of bases.listBases()) {
    if (b.special) continue; // the Ciclone sword is the decided exception
    assert.deepEqual(b.sockets, viniRange(b), b.id + ' (' + b.name + ') sockets');
  }
});

test('base ids and names are unique and non-empty', () => {
  const all = bases.listBases();
  const ids = new Set(all.map(b => b.id));
  const names = new Set(all.map(b => b.name));
  assert.equal(ids.size, all.length, 'ids unique');
  assert.equal(names.size, all.length, 'names unique');
  for (const b of all) {
    assert.ok(typeof b.name === 'string' && b.name.trim().length >= 3, b.id + ' name present');
    assert.ok(typeof b.short === 'string' && b.short.length > 0, b.id + ' short present');
  }
});

test('weapon bases carry an ordered damage range and positive speed', () => {
  for (const b of bases.listBases()) {
    if (b.kind === 'weapon1h' || b.kind === 'weapon2h') {
      assert.ok(b.damage && b.damage.min >= 1 && b.damage.max >= b.damage.min, b.id + ' damage range');
      assert.ok(b.speed > 0, b.id + ' speed');
    }
    if (b.kind === 'armor' && b.classId !== 'luvas' && b.classId !== 'botas') {
      assert.ok(b.defense > 0, b.id + ' defense');
    }
    if (b.classId === 'escudos') {
      assert.ok(b.armor > 0 && b.block > 0 && b.block < 1, b.id + ' shield armor/block');
    }
  }
  // Tier-1 weapon damage stays close to today's common sword drop (3).
  const t1 = bases.getBaseDef('espadas-1h-1');
  assert.ok(t1.damage.min <= 3 && t1.damage.max >= 3, 'tier-1 sword brackets the current drop value');
});

test('quiver bases require a bow; bows are detectable', () => {
  for (const b of bases.listBases().filter(x => x.classId === 'aljavas')) {
    assert.equal(b.requiresBow, true, b.id + ' requiresBow');
    assert.ok(b.damage && b.damage.max >= b.damage.min, b.id + ' quiver damage');
  }
  assert.equal(bases.isBow('arcos-1'), true);
  assert.equal(bases.isBow(bases.getBaseDef('arcos-3')), true);
  assert.equal(bases.isBow('espadas-1h-1'), false);
  assert.equal(bases.isBow('nao-existe'), false);
});

test('the Ciclone sword stays a unique special base with 6 sockets', () => {
  const special = bases.getBaseDef(bases.SPECIAL_BASE_ID);
  assert.ok(special, 'special base exists');
  assert.equal(special.id, 'espada-ciclone');
  assert.deepEqual(special.sockets, [6, 6]);
  assert.equal(special.hands, 1);
  assert.equal(special.droppable, false, 'special base never drops');
  assert.ok(!bases.listDroppableBases().includes(special));
  assert.ok(!bases.basesForSlot('sword').includes(special));
});

test('slot pools and socket rolls stay inside the catalog', () => {
  for (const slot of ['sword', 'offhand', 'head', 'body', 'legs', 'hands', 'feet', 'waist', 'neck', 'ring']) {
    const pool = bases.basesForSlot(slot);
    assert.ok(pool.length >= 2, slot + ' pool has bases');
    for (let i = 0; i < 40; i++) {
      const rolled = bases.rollBaseForSlot(slot, () => (i * 0.37) % 1);
      assert.ok(pool.includes(rolled), slot + ' roll comes from the pool');
      const n = bases.rollSocketCount(rolled, () => (i * 0.53) % 1);
      assert.ok(n >= rolled.sockets[0] && n <= rolled.sockets[1], rolled.id + ' socket roll in range');
    }
  }
  assert.equal(bases.rollBaseForSlot('slot-invalido'), null);
});
