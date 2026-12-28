'use strict';

// Etapa A (árvore passiva): the adapter now also maps the exact literal
// "N% increased" lines for maximum Life/Mana, Armour, Evasion Rating and the
// five damage types (as increased fractions N/100), plus "+N to all
// Attributes". Everything else stays fail-closed — including "reduced"
// variants (zero occurrences in the 3.29.1 export, deliberately unmapped),
// "% increased Life" without "maximum", attribute percentages, combined
// "Armour and Evasion" lines and decimal leech lines.
// Etapa 2 Fase 1 (2026-12-28) supersedes two of those exclusions BY SPEC:
// combined "Armour and Evasion Rating" lines and generic "Elemental Damage"
// are now mapped (families 34/40 of the mechanics audit), so they left the
// near-miss fixture below and the coverage numbers moved 785 -> 1290.
// Etapa 2 Fase 3 (2026-12-28) supersedes the leech exclusion the same way:
// decimal leech lines are mapped now (family 15 of the audit), so the
// "0.4% of Attack Damage Leeched as Life" line left the fixture too and
// the coverage numbers moved 1290 -> 1511.
// Etapa 2 Fase 4 (2026-12-28) supersedes the qualified-line exclusion the
// same way: damage/critical/speed/block/accuracy scoped by source, weapon
// or hand context are mapped now into the qualified buckets (families 2,
// 3, 4, 20 and 38 of the audit, plus the Fase 1–3 qualified variants), so
// the generic attack-damage lines left the fixture too and the coverage
// numbers moved 1511 -> 2212.
// Etapa 2 Fase 5 (2026-12-28) supersedes the entity-line exclusion the
// same way: minion/totem/trap/mine attributes are mapped now into the
// entities buckets (families 5, 33, 17 and 10 of the audit), so '10%
// increased Totem Damage' left the fixture too and the coverage numbers
// moved 2212 -> 2448. Entity speeds with no consumer (placement/throwing/
// detonation) stay fail-closed in its place.
// Etapa 2 Fase 6 (2026-12-28) supersedes the attribute-percent exclusion
// the same way: '10% increased Strength' is mapped now into
// attributePercent (families 12-19 and 40-44 of the audit — suppression,
// mana cost, duration, charges, curses, gains, leech rate, reservation
// and the remaining qualified accuracy), so it left the fixture too and
// the coverage numbers moved 2448 -> 2710.
// Etapa 2 Fase 7 (2026-12-28) supersedes the own-systems exclusions the
// same way: warcries, brands, retaliation, rage, flasks, advanced damage
// taken (taken as / recoup / flat / increased), Onslaught effect and the
// numbered additional-projectile form are mapped now into the Fase 7
// buckets of passive-systems, so the coverage numbers moved 2710 -> 2856.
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
    // ('10% increased Strength' left this fixture in Etapa 2 Fase 6:
    // attribute percentages are mapped now, into attributePercent.)
    '+20% to Strength',                                // percent attribute gain: not a flat line
    '5% reduced maximum Life',                         // "reduced": zero occurrences in the export, unmapped
    '12% reduced Armour',
    // ('10% increased Armour and Evasion Rating' and '10% increased
    // Elemental Damage' left this fixture in Etapa 2 Fase 1: both forms are
    // mapped now — see the header note. '0.4% of Attack Damage Leeched as
    // Life' left it in Etapa 2 Fase 3: decimal leech is mapped now.
    // '10% increased Attack Damage' and '10% increased Fire Damage with
    // Attack Skills' left it in Etapa 2 Fase 4: qualified source damage is
    // mapped now, into the qualified.attack bucket. '10% increased Totem
    // Damage' left it in Etapa 2 Fase 5: entity damage is mapped now,
    // into the entities.totem bucket.)
    '10% increased Totem Placement speed'              // Fase 5: entity speed with no consumer — placement is instant in the Vale simulation, stays unmapped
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

test('real local export coverage after Etapa 2 Fase 8: 2893 mapped lines', () => {
  const { report } = adapter.adaptFile(adapter.DEFAULT_INPUT);
  assert.equal(report.statLines, 4966);
  assert.equal(report.mappedStatLines, 2893);       // was 2856 after Etapa 2 Fase 7 (Fase 8: +37 keystone nodes, one multiline stat line each)
  assert.equal(report.unsupportedStatLines, 2073);  // was 2110
  assert.equal(report.unsupportedUniqueStats, 1613);// was 1649 distinct texts
  assert.equal(report.mappedNodeCount, 2014);       // was 1977
  assert.equal(report.playable, false);
});
