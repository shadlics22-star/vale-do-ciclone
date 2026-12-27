'use strict';

// Etapa A (árvore passiva): the adapter now also maps the exact literal
// "N% increased" lines for maximum Life/Mana, Armour, Evasion Rating and the
// five damage types (as increased fractions N/100), plus "+N to all
// Attributes". Everything else stays fail-closed — including "reduced"
// variants (zero occurrences in the 3.29.1 export, deliberately unmapped),
// "% increased Life" without "maximum", attribute percentages, combined
// "Armour and Evasion" lines and decimal leech lines.
const test = require('node:test');
const assert = require('node:assert/strict');
const adapter = require('../tools/tree-adapter.js');
const passive = require('../passive-systems.js');

function datasetWith(stats) {
  return { nodes: {
    root: { out: ['n'], in: [] },
    n: { skill: true, stats, out: [], in: ['root'] }
  } };
}
function modifiersOf(stats) {
  const { tree } = adapter.analyzeDataset(datasetWith(stats));
  return tree.nodes.find(node => node.id === 'n').modifiers;
}

test('maps each new percent pattern to the increased fraction N/100', () => {
  assert.deepEqual(modifiersOf(['12% increased maximum Life']), { increased: { maxLife: 0.12 } });
  assert.deepEqual(modifiersOf(['10% increased maximum Mana']), { increased: { maxMana: 0.1 } });
  assert.deepEqual(modifiersOf(['20% increased Armour']), { increased: { armor: 0.2 } });
  assert.deepEqual(modifiersOf(['15% increased Evasion Rating']), { increased: { evasion: 0.15 } });
});

test('maps each PoE damage type name to damage.increased of the matching type', () => {
  const cases = [
    ['24% increased Physical Damage', 'physical', 0.24],
    ['30% increased Fire Damage', 'fire', 0.3],
    ['18% increased Cold Damage', 'cold', 0.18],
    ['22% increased Lightning Damage', 'lightning', 0.22],
    ['16% increased Chaos Damage', 'chaos', 0.16]
  ];
  for (const [line, type, fraction] of cases) {
    assert.deepEqual(modifiersOf([line]), { damage: { flat: {}, increased: { [type]: fraction }, more: {} } }, line);
  }
});

test('maps "+N to all Attributes" to all three attributes at once', () => {
  assert.deepEqual(modifiersOf(['+5 to all Attributes']), {
    attributes: { strength: 5, dexterity: 5, intelligence: 5 }
  });
});

test('percent lines accumulate with flat lines and with each other on one node', () => {
  assert.deepEqual(modifiersOf([
    '+12 to maximum Life', '25% increased maximum Life', '25% increased maximum Life',
    '25% increased Fire Damage', '25% increased Fire Damage'
  ]), {
    maxLife: 12,
    increased: { maxLife: 0.5 },
    damage: { flat: {}, increased: { fire: 0.5 }, more: {} }
  });
});

test('near-miss lines stay unsupported (fail-closed)', () => {
  const lines = [
    '5% increased Life',                              // no "maximum": ambiguous, not mapped
    '10% increased Strength',                          // attribute percent: out of scope
    '+20% to Strength',                                // percent attribute gain: not a flat line
    '5% reduced maximum Life',                         // "reduced": zero occurrences in the export, unmapped
    '12% reduced Armour',
    '10% increased Armour and Evasion Rating',         // combined line: not a single-stat pattern
    '0.4% of Attack Damage Leeched as Life',           // decimal percent / leech: out of scope
    '10% increased Elemental Damage',                  // not one of the five damage types
    '10% increased Attack Damage',                     // generic attack damage: no matching type
    '10% increased Fire Damage with Attack Skills'     // qualified line: not the exact pattern
  ];
  const { report } = adapter.analyzeDataset(datasetWith(lines));
  assert.equal(report.mappedStatLines, 0);
  assert.equal(report.unsupportedStatLines, lines.length);
  assert.deepEqual(report.unsupportedStats.map(entry => entry.text).sort(), lines.slice().sort());
});

test('report advertises the new mapped categories and semantics', () => {
  const { report } = adapter.analyzeDataset(datasetWith([]));
  for (const category of ['increased.maxLife', 'increased.maxMana', 'increased.armor', 'increased.evasion',
    'damage.increased.physical', 'damage.increased.fire', 'damage.increased.cold',
    'damage.increased.lightning', 'damage.increased.chaos']) {
    assert.ok(report.mappedCategories.includes(category), category);
  }
  assert.match(report.mappingSemantics, /increased fraction N\/100/);
  assert.equal(report.playable, false);
});

test('adapted percent and damage modifiers flow through the passive engine', () => {
  const { tree } = adapter.analyzeDataset(datasetWith([
    '+10 to maximum Mana', '50% increased maximum Mana',
    '20% increased Armour', '30% increased Fire Damage'
  ]));
  const state = passive.allocateNode(tree, passive.createState(tree, { startingPoints: 1 }), 'n');
  const applied = passive.applyPassiveEffects({
    attributes: { strength: 0, dexterity: 0, intelligence: 0 },
    resources: { life: { current: 0, max: 100 }, mana: { current: 0, max: 40 } },
    defense: { armor: 30, evasion: 0 },
    damage: { fire: 10 }
  }, tree, state);
  assert.equal(applied.resources.mana.max, 75);  // (40 + 10) x 1.5
  assert.equal(applied.defense.armor, 36);       // 30 x 1.2
  assert.equal(applied.damage.fire, 13);         // 10 x 1.3
});

test('real local export coverage after Etapa A: 785 mapped lines', () => {
  const { report } = adapter.adaptFile(adapter.DEFAULT_INPUT);
  assert.equal(report.statLines, 4966);
  assert.equal(report.mappedStatLines, 785);        // was 303 before Etapa A
  assert.equal(report.unsupportedStatLines, 4181);  // was 4663
  assert.equal(report.unsupportedUniqueStats, 2498);// was 2583 distinct texts
  assert.equal(report.mappedNodeCount, 709);        // was 294
  assert.equal(report.playable, false);
});
