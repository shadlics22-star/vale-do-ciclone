'use strict';

// Etapa 2, Fase 5 — atributos das entidades: vocabulário `entities`
// (lacaios/totens/armadilhas/minas), agregação, applyEntityEffects
// (composição da spec com equivalência legada pinada), limites de
// armadilhas/minas no minionLimits estendido, regeneração de entidade no
// summon-systems e os padrões novos do adaptador.
const test = require('node:test');
const assert = require('node:assert/strict');
const passive = require('../passive-systems.js');
const summons = require('../summon-systems.js');
const adapter = require('../tools/tree-adapter.js');
const treeView = require('../passive-tree-view.js');

function treeWith(nodeDefs) {
  const nodes = [{ id: 'root', modifiers: {} }];
  const connections = [];
  let prev = 'root';
  for (const [id, modifiers] of nodeDefs) { nodes.push({ id, modifiers }); connections.push([prev, id]); prev = id; }
  return passive.createTree({ rootId: 'root', nodes, connections });
}
function allocated(tree, ids) {
  let state = passive.createState(tree, { startingPoints: ids.length });
  for (const id of ids) state = passive.allocateNode(tree, state, id);
  return state;
}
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

test('vocabulário de entidades: aceita os eixos por tipo e rejeita o resto (fail-closed)', () => {
  assert.doesNotThrow(() => treeWith([['a', { entities: { minion: { damage: { increased: { physical: .1 } }, life: .2, attackSpeed: .1, castSpeed: .1, duration: .1, area: .1, critical: { chance: .2 }, regeneration: .01, conversion: { physical: { chaos: .3 } }, gainAsExtra: { physical: { fire: .1 } } } } }]]));
  assert.doesNotThrow(() => treeWith([['a', { entities: { trap: { triggerArea: .3 } } }]]));
  assert.doesNotThrow(() => treeWith([['a', { minionLimits: { traps: 2, mines: 1 } }]]));
  // tipo de entidade que o jogo não tem
  assert.throws(() => treeWith([['a', { entities: { golem: { life: .1 } } }]]), /Unknown entity kind/);
  // eixos sem consumidor real: armadura de lacaio, velocidades de
  // posicionamento/arremesso/detonação, attackSpeed de armadilha
  assert.throws(() => treeWith([['a', { entities: { minion: { armor: 10 } } }]]), /Unknown entities\.minion modifier/);
  assert.throws(() => treeWith([['a', { entities: { totem: { placementSpeed: .1 } } }]]), /Unknown entities\.totem modifier/);
  assert.throws(() => treeWith([['a', { entities: { mine: { detonationSpeed: .1 } } }]]), /Unknown entities\.mine modifier/);
  assert.throws(() => treeWith([['a', { entities: { trap: { attackSpeed: .1 } } }]]), /Unknown entities\.trap modifier/);
  assert.throws(() => treeWith([['a', { entities: { trap: { conversion: { physical: { chaos: .3 } } } } }]]), /Unknown entities\.trap modifier/);
  // autoconversão de entidade é rejeitada como a do personagem
  assert.throws(() => treeWith([['a', { entities: { minion: { conversion: { fire: { fire: .5 } } } } }]]), /cannot map a type onto itself/);
});

test('agregado: baldes de entidade somam por tipo e os limites novos somam junto', () => {
  const tree = treeWith([
    ['a', { entities: { minion: { damage: { increased: { physical: .1 }, flat: { fire: 2 } }, life: .2, critical: { chance: .3, multiplier: .2 }, conversion: { physical: { chaos: .3 } } } }, minionLimits: { traps: 2 } }],
    ['b', { entities: { minion: { damage: { increased: { physical: .15 }, more: { physical: .1 } }, lifeMore: .1, regeneration: .01 }, totem: { life: .15 } }, minionLimits: { mines: 3, traps: 1 } }]
  ]);
  const agg = passive.aggregateEffects(tree, allocated(tree, ['a', 'b']));
  const m = agg.entities.minion;
  assert.equal(m.damage.physical, 0);
  assert.equal(m.damage.fire, 2);
  assert.ok(Math.abs(m.damageIncreased.physical - .25) < 1e-12);
  assert.ok(Math.abs(m.damageMoreFactor.physical - 1.1) < 1e-12);
  assert.equal(m.life, .2);
  assert.equal(m.lifeMore, .1);
  assert.deepEqual(m.critical, { chance: .3, multiplier: .2 });
  assert.equal(m.conversion.physical.chaos, .3);
  assert.equal(m.regeneration, .01);
  assert.equal(agg.entities.totem.life, .15);
  assert.equal(agg.entities.trap.damageIncreased.physical, 0, 'tipo não tocado fica zerado');
  assert.deepEqual(agg.minionLimits, { minions: 0, totems: 0, traps: 3, mines: 3 });
});

test('applyEntityEffects: balde zerado reproduz a spec legada das quatro entidades', () => {
  const emptyTree = treeWith([]);
  const zero = passive.aggregateEffects(emptyTree, passive.createState(emptyTree)).entities;
  const cases = [
    ['minion', { maxLife: 55, damage: { physical: 6 }, interval: 1, duration: 30, radius: 110, blastRadius: 42 }],
    ['totem', { maxLife: 45, damage: { physical: 8 }, interval: 1.2, duration: 20, radius: 130, blastRadius: 42 }],
    ['trap', { maxLife: 1, damage: { physical: 22 }, interval: .5, duration: 25, radius: 42, blastRadius: 42 }],
    ['mine', { maxLife: 1, damage: { physical: 30 }, interval: .5, duration: 25, radius: 48, blastRadius: 65 }]
  ];
  for (const [kind, spec] of cases) {
    const out = passive.applyEntityEffects(spec, zero[kind], kind);
    assert.equal(out.maxLife, spec.maxLife, kind + ' vida');
    assert.deepEqual(out.damage, { physical: spec.damage.physical, fire: 0, cold: 0, lightning: 0, chaos: 0 }, kind + ' dano');
    assert.equal(out.interval, spec.interval, kind + ' intervalo');
    assert.equal(out.duration, spec.duration, kind + ' duração');
    assert.equal(out.radius, spec.radius, kind + ' raio');
    assert.equal(out.blastRadius, spec.blastRadius, kind + ' explosão');
    assert.ok(!('regeneration' in out), kind + ' sem regeneração inventada');
  }
});

test('applyEntityEffects: dano, vida, cadência, duração e raios compõem por tipo', () => {
  const aggOf = mods => { const t = treeWith([['a', mods]]); return passive.aggregateEffects(t, allocated(t, ['a'])).entities; };
  // lacaio: +50% de dano físico, +20% de vida, +25% de velocidade de ataque
  const minion = aggOf({ entities: { minion: { damage: { increased: { physical: .5 } }, life: .2, attackSpeed: .25 } } }).minion;
  const mOut = passive.applyEntityEffects({ maxLife: 55, damage: { physical: 6 }, interval: 1, duration: 30, radius: 110 }, minion, 'minion');
  assert.equal(mOut.damage.physical, 9);
  assert.equal(mOut.maxLife, 66);
  assert.ok(Math.abs(mOut.interval - .8) < 1e-12);
  // totem: vida more compõe multiplicativo depois do increased
  const totem = aggOf({ entities: { totem: { life: .5, lifeMore: .2, duration: .5 } } }).totem;
  const tOut = passive.applyEntityEffects({ maxLife: 40, damage: { physical: 8 }, interval: 1.2, duration: 20, radius: 130 }, totem, 'totem');
  assert.equal(tOut.maxLife, 72); // 40 x 1.5 x 1.2
  assert.equal(tOut.duration, 30);
  // armadilha: triggerArea escala o raio do gatilho pela raiz
  const trap = aggOf({ entities: { trap: { triggerArea: .21, damage: { increased: { physical: .3 } } } } }).trap;
  const trOut = passive.applyEntityEffects({ maxLife: 1, damage: { physical: 22 }, interval: .5, duration: 25, radius: 42 }, trap, 'trap');
  assert.equal(trOut.damage.physical, 29); // round(22 x 1.3)
  assert.ok(Math.abs(trOut.radius - 42 * Math.sqrt(1.21)) < 1e-9);
  // mina: area escala SÓ a explosão; o raio de gatilho não é área da skill
  const mine = aggOf({ entities: { mine: { area: .21 } } }).mine;
  const miOut = passive.applyEntityEffects({ maxLife: 1, damage: { physical: 30 }, interval: .5, duration: 25, radius: 48, blastRadius: 65 }, mine, 'mine');
  assert.equal(miOut.radius, 48);
  assert.ok(Math.abs(miOut.blastRadius - 65 * Math.sqrt(1.21)) < 1e-9);
});

test('applyEntityEffects: conversão e ganho de lacaios seguem a ordem da Fase 4', () => {
  const tree = treeWith([['a', { entities: { minion: { conversion: { physical: { chaos: .3 } }, gainAsExtra: { physical: { fire: .1 } } } } }]]);
  const bucket = passive.aggregateEffects(tree, allocated(tree, ['a'])).entities.minion;
  const out = passive.applyEntityEffects({ maxLife: 55, damage: { physical: 10 }, interval: 1, duration: 30, radius: 110 }, bucket, 'minion');
  assert.deepEqual(out.damage, { physical: 7, fire: 1, cold: 0, lightning: 0, chaos: 3 });
  // teto de conversão: somando mais de 100% por origem, escala proporcional
  const tree2 = treeWith([['a', { entities: { minion: { conversion: { physical: { chaos: .8, fire: .8 } } } } }]]);
  const bucket2 = passive.aggregateEffects(tree2, allocated(tree2, ['a'])).entities.minion;
  const out2 = passive.applyEntityEffects({ maxLife: 55, damage: { physical: 16 }, interval: 1, duration: 30, radius: 110 }, bucket2, 'minion');
  assert.deepEqual(out2.damage, { physical: 0, fire: 8, cold: 0, lightning: 0, chaos: 8 });
});

test('summon-systems: regeneração de entidade cura no tick; sem ela, o tick é o legado', () => {
  const base = summons.createState();
  const cast = summons.summon(base, 'minion', { id: 'lac', maxLife: 100, damage: { physical: 5 }, interval: 1, duration: 30, radius: 100, regeneration: .1 });
  assert.equal(cast.entity.regeneration, .1);
  const hurt = summons.damageEntity(cast.state, 'lac', 50, []);
  assert.equal(hurt.state.entities[0].life, 50);
  const healed = summons.tick(hurt.state, 2, []);
  assert.equal(healed.state.entities[0].life, 70, '10%/s de 100 por 2s = +20');
  // legado: entidade sem regeneração não cura
  const plain = summons.summon(base, 'minion', { id: 'sem', maxLife: 100, damage: { physical: 5 }, interval: 1, duration: 30, radius: 100 });
  const hurt2 = summons.damageEntity(plain.state, 'sem', 50, []);
  const ticked2 = summons.tick(hurt2.state, 2, []);
  assert.equal(ticked2.state.entities[0].life, 50);
  assert.equal(ticked2.state.entities[0].regeneration, 0);
});

test('adaptador Fase 5: linhas de entidade mapeiam pros baldes e limites certos', () => {
  assert.deepEqual(modifiersOf(['Minions deal 10% increased Damage']), { entities: { minion: { damage: { flat: {}, increased: { physical: .1, fire: .1, cold: .1, lightning: .1, chaos: .1 }, more: {} } } } });
  assert.deepEqual(modifiersOf(['Minions have 10% increased maximum Life']), { entities: { minion: { life: .1 } } });
  assert.deepEqual(modifiersOf(['Golems have 15% increased Maximum Life']), { entities: { minion: { life: .15 } } }, 'golem é lacaio: escreve no balde genérico');
  assert.deepEqual(modifiersOf(['Summoned Skeletons have 30% of Physical Damage Converted to Chaos Damage']), { entities: { minion: { conversion: { physical: { chaos: .3 } } } } });
  assert.deepEqual(modifiersOf(['Minions Regenerate 1.5% of Life per second']), { entities: { minion: { regeneration: .015 } } });
  assert.deepEqual(modifiersOf(['15% increased Totem Life']), { entities: { totem: { life: .15 } } });
  assert.deepEqual(modifiersOf(['Attacks used by Totems have 6% increased Attack Speed']), { entities: { totem: { attackSpeed: .06 } } });
  assert.deepEqual(modifiersOf(['20% increased Trap Trigger Area of Effect']), { entities: { trap: { triggerArea: .2 } } });
  assert.deepEqual(modifiersOf(['Skills used by Mines have 10% increased Area of Effect']), { entities: { mine: { area: .1 } } });
  assert.deepEqual(modifiersOf(['+1 to Maximum number of Raised Zombies']), { minionLimits: { minions: 1 } });
  assert.deepEqual(modifiersOf(['+1 to maximum number of Summoned Totems']), { minionLimits: { totems: 1 } });
  assert.deepEqual(modifiersOf(['Can have up to 2 additional Traps placed at a time']), { minionLimits: { traps: 2 } });
  assert.deepEqual(modifiersOf(['Can have up to 3 additional Remote Mines placed at a time']), { minionLimits: { mines: 3 } });
});

test('adaptador Fase 5: o que ficou fora continua fail-closed', () => {
  const lines = [
    '10% increased Totem Placement speed',                    // posicionamento é instantâneo na simulação
    '5% increased Trap Throwing Speed',                        // arremesso idem
    'Mines have 20% increased Detonation Speed',               // detonação idem (proximidade)
    'Minions have +15% to all Elemental Resistances',          // nada causa dano a entidades em jogo
    'Totems gain +16% to all Elemental Resistances',           // idem
    '20% increased Effect of Buffs granted by your Golems',    // golem do PoE concede buff; o lacaio do Vale, não
    'Raised Beast Spectres have 3 additional modifiers randomly chosen in each Area', // espectro capturado não existe
    'Mine Damage Penetrates 10% Elemental Resistances',        // golpe de invocação não carrega penetração própria
    'Minions have 10% increased Movement Speed',               // entidades não se movem na simulação
    'Minions deal 20% increased Damage while you are affected by a Herald' // condição temporal/de estado
  ];
  const { report } = adapter.analyzeDataset(datasetWith(lines));
  assert.equal(report.mappedStatLines, 0);
  assert.equal(report.unsupportedStatLines, lines.length);
});

test('cartão da árvore: formatModifiers descreve os baldes de entidade e os limites novos', () => {
  const lines = treeView.formatModifiers({ entities: { minion: { damage: { increased: { physical: .1 } }, life: .2, regeneration: .01 }, trap: { triggerArea: .3 } }, minionLimits: { traps: 2 } });
  const texts = lines.map(l => l.text);
  assert.ok(texts.some(t => t.includes('dano físico') && t.includes('dos lacaios')), texts.join(' | '));
  assert.ok(texts.some(t => t.includes('vida máxima') && t.includes('dos lacaios')), texts.join(' | '));
  assert.ok(texts.some(t => t.includes('regeneram')), texts.join(' | '));
  assert.ok(texts.some(t => t.includes('área de gatilho') && t.includes('das armadilhas')), texts.join(' | '));
  assert.ok(texts.some(t => t.includes('limite de armadilhas')), texts.join(' | '));
});
