'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const combat = require('../combat-systems.js');
const passive = require('../passive-systems.js');
const adapter = require('../tools/tree-adapter.js');

function graph(nodes, connections = []) {
  return passive.createTree({ rootId: 'root', nodes: nodes.map(n => typeof n === 'string' ? { id: n, modifiers: {} } : n), connections });
}
function allocated(tree, ids) {
  let state = passive.createState(tree, { startingPoints: ids.length });
  for (const id of ids) state = passive.allocateNode(tree, state, id);
  return state;
}
const bare = extra => combat.createCombatant(extra);

// ---------- hitChance ----------

test('hitChance: fronteiras 0.05/0.95 e entradas inválidas', () => {
  assert.equal(combat.hitChance(0, 100), 0.05);
  assert.equal(combat.hitChance(-5, 100), 0.05);
  assert.equal(combat.hitChance(NaN, 100), 0.05);
  assert.equal(combat.hitChance(Infinity, 100), 0.05);
  assert.equal(combat.hitChance(undefined, 100), 0.05);
  assert.equal(combat.hitChance(100, 0), 0.95);
  assert.equal(combat.hitChance(100, -10), 0.95);
  assert.equal(combat.hitChance(1000, 100), 0.95); // fórmula acima de 0.95 é clampada
  assert.equal(combat.hitChance(10, 10000), 0.05); // fórmula abaixo de 0.05 é clampada
});

test('hitChance: valores de referência calculados à mão e monotonicidade', () => {
  // 100 / (100 + (100/4)^0.8) = 100 / (100 + 13.1327...) = 0.8839182119718533
  assert.ok(Math.abs(combat.hitChance(100, 100) - 0.8839182119718533) < 1e-12);
  assert.ok(Math.abs(combat.hitChance(200, 100) - 0.9383827879095415) < 1e-12);
  assert.ok(Math.abs(combat.hitChance(100, 200) - 0.8138997632513512) < 1e-12);
  // Sobe com accuracy, desce com evasion
  assert.ok(combat.hitChance(200, 100) > combat.hitChance(100, 100));
  assert.ok(combat.hitChance(100, 100) > combat.hitChance(50, 100));
  assert.ok(combat.hitChance(100, 50) > combat.hitChance(100, 100));
  assert.ok(combat.hitChance(100, 100) > combat.hitChance(100, 200));
  // Determinística
  assert.equal(combat.hitChance(123, 456), combat.hitChance(123, 456));
});

// ---------- ailment effect ----------

test('ailment effect ausente: forma e modificadores exatamente os legados', () => {
  const c = combat.applyAilment(bare(), 'poisoned', 2, 4);
  assert.deepEqual(c.ailments, [{ type: 'poisoned', duration: 2, magnitude: 4 }]);
  const viaCreate = combat.createCombatant({ ailments: [{ type: 'shocked', duration: 3, magnitude: 0 }] });
  assert.deepEqual(viaCreate.ailments, [{ type: 'shocked', duration: 3, magnitude: 0 }]);
  // effect === 1 também é omitido
  const eff1 = combat.applyAilment(bare(), 'shocked', 3, 0, 1);
  assert.deepEqual(eff1.ailments, [{ type: 'shocked', duration: 3, magnitude: 0 }]);
  const mods = combat.getAilmentModifiers(combat.applyAilment(combat.applyAilment(bare(), 'chilled', 3, 0), 'shocked', 3, 0));
  assert.deepEqual(mods, { actionSpeedMultiplier: 0.7, damageTakenMultiplier: 1.2, damageDealtMultiplier: 1 });
  const weak = combat.getAilmentModifiers(combat.applyAilment(bare(), 'weakened', 3, 0));
  assert.equal(weak.damageDealtMultiplier, 0.8);
});

test('ailment effect escala os modificadores não-DoT', () => {
  const shocked2 = combat.applyAilment(bare(), 'shocked', 3, 0, 2);
  assert.deepEqual(shocked2.ailments, [{ type: 'shocked', duration: 3, magnitude: 0, effect: 2 }]);
  assert.equal(combat.getAilmentModifiers(shocked2).damageTakenMultiplier, 1.4);
  const chilled2 = combat.applyAilment(bare(), 'chilled', 3, 0, 2);
  assert.equal(combat.getAilmentModifiers(chilled2).actionSpeedMultiplier, 0.4);
  const weak2 = combat.applyAilment(bare(), 'weakened', 3, 0, 2);
  assert.equal(combat.getAilmentModifiers(weak2).damageDealtMultiplier, 0.6);
  // Clamp do effect a [0, 5] na normalização
  const big = combat.createCombatant({ ailments: [{ type: 'shocked', duration: 3, magnitude: 0, effect: 99 }] });
  assert.equal(big.ailments[0].effect, 5);
  assert.equal(combat.getAilmentModifiers(big).damageTakenMultiplier, 2);
  // Effect não-finito é ignorado (campo omitido)
  const nan = combat.createCombatant({ ailments: [{ type: 'shocked', duration: 3, magnitude: 0, effect: NaN }] });
  assert.deepEqual(nan.ailments, [{ type: 'shocked', duration: 3, magnitude: 0 }]);
});

test('ailment effect: merge guarda o maior e tick preserva o campo', () => {
  let c = combat.applyAilment(bare(), 'shocked', 2, 0, 1.5);
  c = combat.applyAilment(c, 'shocked', 1, 0, 0.5);
  assert.equal(c.ailments[0].effect, 1.5);
  c = combat.applyAilment(c, 'shocked', 1, 0, 3);
  assert.equal(c.ailments[0].effect, 3);
  const ticked = combat.tickCombatant(combat.applyAilment(bare(), 'chilled', 5, 0, 2), 2);
  assert.deepEqual(ticked.ailments, [{ type: 'chilled', duration: 3, magnitude: 0, effect: 2 }]);
  assert.equal(combat.getAilmentModifiers(ticked).actionSpeedMultiplier, 0.4);
});

// ---------- vocabulário de passivas ----------

test('vocabulário Fase 3: normalize aceita os baldes novos e rejeita desconhecidos', () => {
  const tree = graph([
    'root',
    { id: 'n', modifiers: { accuracy: 20, increased: { accuracy: 0.1 }, ailments: { chance: { bleeding: 0.15, all: 0.05 } }, penetration: { fire: 0.05, all: 0.02 }, impale: { chance: 0.1, effect: 0.06 }, leech: { life: 0.004, mana: 0.004, energyShield: 0.01, rate: 0.2 } } }
  ], [['root', 'n']]);
  assert.equal(tree.nodes[1].modifiers.accuracy, 20);
  assert.throws(() => graph([{ id: 'root', modifiers: { accuracy: 'x' } }]), /Invalid numeric modifier/);
  assert.throws(() => graph([{ id: 'root', modifiers: { increased: { accuracy: 'x' } }}]), /Invalid numeric modifier/);
  assert.throws(() => graph([{ id: 'root', modifiers: { ailments: { chance: { frozen: 0.1 } } } }]), /Unknown ailments type/);
  assert.throws(() => graph([{ id: 'root', modifiers: { ailments: { speed: { bleeding: 0.1 } } } }]), /Unknown ailments modifier/);
  assert.throws(() => graph([{ id: 'root', modifiers: { ailments: 7 } }]), /ailments modifiers must be an object/);
  assert.throws(() => graph([{ id: 'root', modifiers: { penetration: { physical: 0.1 } } }]), /Unknown penetration modifier/);
  assert.throws(() => graph([{ id: 'root', modifiers: { impale: { duration: 0.1 } } }]), /Unknown impale modifier/);
  assert.throws(() => graph([{ id: 'root', modifiers: { leech: { gold: 0.1 } } }]), /Unknown leech modifier/);
});

test('agregação Fase 3: somas, expansão do all em ailments/penetration', () => {
  const tree = graph([
    'root',
    { id: 'a', modifiers: { accuracy: 20, increased: { accuracy: 0.1 }, ailments: { chance: { bleeding: 0.15, all: 0.05 }, damage: { all: 0.1 } }, penetration: { fire: 0.05, all: 0.02 }, impale: { chance: 0.1 }, leech: { life: 0.004 } } },
    { id: 'b', modifiers: { accuracy: 30, ailments: { chance: { poisoned: 0.1 } }, penetration: { chaos: 0.03 }, impale: { effect: 0.06 }, leech: { mana: 0.002, rate: 0.5 } } }
  ], [['root', 'a'], ['a', 'b']]);
  const sums = passive.aggregateEffects(tree, allocated(tree, ['a', 'b']));
  assert.equal(sums.accuracy, 50);
  assert.equal(sums.increased.accuracy, 0.1);
  assert.equal(sums.ailments.chance.bleeding, 0.2); // 0.15 + all 0.05
  assert.ok(Math.abs(sums.ailments.chance.poisoned - 0.15) < 1e-12); // 0.1 + all 0.05
  assert.equal(sums.ailments.chance.burning, 0.05); // só o all
  assert.equal(sums.ailments.damage.shocked, 0.1); // damage.all expande nos seis
  assert.equal(sums.ailments.duration.weakened, 0);
  assert.equal(sums.ailments.effect.chilled, 0);
  assert.equal(sums.penetration.fire, 0.07); // 0.05 + all 0.02
  assert.equal(sums.penetration.chaos, 0.05); // 0.03 + all 0.02 (all da penetração inclui chaos)
  assert.equal(sums.penetration.cold, 0.02);
  assert.deepEqual(sums.impale, { chance: 0.1, effect: 0.06 });
  assert.deepEqual(sums.leech, { life: 0.004, mana: 0.002, energyShield: 0, rate: 0.5 });
});

test('agregação sem nós novos: baldes novos zerados (equivalência)', () => {
  const tree = graph(['root', { id: 'v', modifiers: { maxLife: 10 } }], [['root', 'v']]);
  const sums = passive.aggregateEffects(tree, allocated(tree, ['v']));
  assert.equal(sums.accuracy, 0);
  assert.equal(sums.increased.accuracy, 0);
  assert.deepEqual(sums.penetration, { fire: 0, cold: 0, lightning: 0, chaos: 0 });
  assert.deepEqual(sums.impale, { chance: 0, effect: 0 });
  assert.deepEqual(sums.leech, { life: 0, mana: 0, energyShield: 0, rate: 0 });
  for (const kind of ['chance', 'damage', 'duration', 'effect']) {
    assert.deepEqual(sums.ailments[kind], { burning: 0, poisoned: 0, bleeding: 0, chilled: 0, shocked: 0, weakened: 0 });
  }
});

test('applyPassiveEffects compõe accuracy e ignora quando o campo não existe', () => {
  const tree = graph([
    'root',
    { id: 'a', modifiers: { accuracy: 20, increased: { accuracy: 0.5 } } }
  ], [['root', 'a']]);
  const state = allocated(tree, ['a']);
  const withAcc = passive.applyPassiveEffects({ accuracy: 100 }, tree, state);
  assert.equal(withAcc.accuracy, 180); // (100 + 20) * 1.5
  const without = passive.applyPassiveEffects({ maxLifeNote: 1 }, tree, state);
  assert.equal(Object.hasOwn(without, 'accuracy'), false);
});

// ---------- adaptador ----------

const fase3Lines = [
  ['+20 to Accuracy Rating', { accuracy: 20 }],
  ['10% increased Accuracy Rating', { increased: { accuracy: 0.1 } }],
  ['0.4% of Attack Damage Leeched as Life', { leech: { life: 0.004 } }],
  ['0.4% of Attack Damage Leeched as Mana', { leech: { mana: 0.004 } }],
  ['1.5% of Physical Attack Damage Leeched as Life', { leech: { life: 0.015 } }],
  ['0.5% of Physical Attack Damage Leeched as Mana', { leech: { mana: 0.005 } }],
  ['Damage Penetrates 5% Fire Resistance', { penetration: { fire: 0.05 } }],
  ['Damage Penetrates 7% Chaos Resistance', { penetration: { chaos: 0.07 } }],
  ['Damage Penetrates 10% Elemental Resistances', { penetration: { fire: 0.1, cold: 0.1, lightning: 0.1 } }],
  ['10% chance to Impale Enemies on Hit with Attacks', { impale: { chance: 0.1 } }],
  ['12% increased Impale Effect', { impale: { effect: 0.12 } }],
  ['Attacks have 15% chance to cause Bleeding', { ailments: { chance: { bleeding: 0.15 } } }],
  ['Attacks have 15% chance to Ignite', { ailments: { chance: { burning: 0.15 } } }],
  ['15% chance to Ignite', { ailments: { chance: { burning: 0.15 } } }],
  ['10% chance to Shock', { ailments: { chance: { shocked: 0.1 } } }],
  ['15% chance to Poison on Hit', { ailments: { chance: { poisoned: 0.15 } } }],
  ['10% chance to Poison on Hit with Attacks', { ailments: { chance: { poisoned: 0.1 } } }],
  ['20% increased Damage with Ailments', { ailments: { damage: { burning: 0.2, poisoned: 0.2, bleeding: 0.2, chilled: 0.2, shocked: 0.2, weakened: 0.2 } } }],
  ['15% increased Damage with Poison', { ailments: { damage: { poisoned: 0.15 } } }],
  ['20% increased Damage with Bleeding', { ailments: { damage: { bleeding: 0.2 } } }],
  ['25% increased Burning Damage', { ailments: { damage: { burning: 0.25 } } }],
  ['10% increased Damage over Time', { ailments: { damage: { burning: 0.1, poisoned: 0.1, bleeding: 0.1, chilled: 0.1, shocked: 0.1, weakened: 0.1 } } }],
  ['40% increased Duration of Ailments on Enemies', { ailments: { duration: { burning: 0.4, poisoned: 0.4, bleeding: 0.4, chilled: 0.4, shocked: 0.4, weakened: 0.4 } } }],
  ['20% increased Duration of Elemental Ailments on Enemies', { ailments: { duration: { burning: 0.2, chilled: 0.2, shocked: 0.2 } } }],
  ['25% increased Ignite Duration on Enemies', { ailments: { duration: { burning: 0.25 } } }],
  ['25% increased Bleeding Duration', { ailments: { duration: { bleeding: 0.25 } } }],
  ['5% increased Poison Duration', { ailments: { duration: { poisoned: 0.05 } } }],
  ['50% increased Duration of Cold Ailments', { ailments: { duration: { chilled: 0.5 } } }],
  ['20% increased Effect of Shock', { ailments: { effect: { shocked: 0.2 } } }],
  ['20% increased Effect of Chill', { ailments: { effect: { chilled: 0.2 } } }],
  ['10% increased Chill Effect', { ailments: { effect: { chilled: 0.1 } } }],
  ['20% increased Effect of Non-Damaging Ailments', { ailments: { effect: { chilled: 0.2, shocked: 0.2, weakened: 0.2 } } }]
];

test('adaptador Fase 3: cada padrão novo mapeia no dataset sintético', () => {
  for (const [line, expected] of fase3Lines) {
    const dataset = { nodes: { root: { out: ['n'], in: [] }, n: { skill: true, stats: [line], out: [], in: ['root'] } } };
    const { tree, report } = adapter.analyzeDataset(dataset);
    assert.equal(report.mappedStatLines, 1, line);
    assert.deepEqual(tree.nodes.find(node => node.id === 'n').modifiers, expected, line);
  }
});

test('adaptador Fase 3: variantes qualificadas de cada família falham fechado (não mapeadas)', () => {
  // ('8% increased Accuracy Rating with Bows', '+200 to Accuracy Rating
  // with Axes' e 'Attacks with Two Handed Melee Weapons deal 12% increased
  // Damage with Ailments' saíram desta lista na Etapa 2 Fase 4: precisão e
  // ailment QUALIFICADOS são mapeados agora, pros buckets qualified — ver
  // tests/mecanicas-fase4.test.js. '60% increased total Recovery per
  // second from Life Leech' saiu na Etapa 2 Fase 6: a taxa de recuperação
  // do dreno é mapeada agora, pro leech.rate — ver
  // tests/mecanicas-fase6.test.js. As formas abaixo seguem fechadas:
  // penetração/impale qualificados, leech condicional e Freeze.)
  const qualified = [
    '2% of Attack Damage Leeched as Life against Bleeding Enemies',
    'Damage with Weapons Penetrates 5% Elemental Resistances',
    'Damage Penetrates 10% Cold Resistance against Chilled Enemies',
    '10% chance to Impale Enemies on Hit with Two Handed Weapons',
    '15% increased Effect of Impales inflicted by Hits that also inflict Bleeding',
    '10% chance to Poison on Hit with Spell Damage',
    '10% chance to Freeze, Shock and Ignite',
    '30% increased Effect of Shocks you inflict on Cursed Enemies'
  ];
  for (const line of qualified) {
    const dataset = { nodes: { root: { out: ['n'], in: [] }, n: { skill: true, stats: [line], out: [], in: ['root'] } } };
    const { report } = adapter.analyzeDataset(dataset);
    assert.equal(report.mappedStatLines, 0, line);
    assert.deepEqual(report.unsupportedStats, [{ text: line, occurrences: 1 }], line);
  }
});
