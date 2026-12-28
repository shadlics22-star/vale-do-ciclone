'use strict';

// Etapa 2, Fase 6 — eixos medios: vocabulario novo do passive-systems
// (suppression, manaCost, duration, charges, curses, gains,
// attributePercent, qualified.costEfficiency), agregacao, composicao no
// applyPassiveEffects, supressao e efeitos por carga no combat-systems,
// limite de maldicoes no aura-systems, padroes novos do adaptador e os
// cartoes PT-BR da arvore. A equivalencia legada (sem passiva dos eixos
// novos, os mesmos numeros de hoje) esta pinada em cada camada.
const test = require('node:test');
const assert = require('node:assert/strict');
const passive = require('../passive-systems.js');
const combat = require('../combat-systems.js');
const auras = require('../aura-systems.js');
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

test('vocabulario Fase 6: aceita os eixos novos e rejeita o resto (fail-closed)', () => {
  assert.doesNotThrow(() => treeWith([['a', {
    suppression: { chance: .2, prevented: .1 },
    manaCost: { flat: -2, increased: .1, efficiency: .15, curseEfficiency: .2 },
    duration: { skill: .2, curse: .1 },
    charges: { max: { power: 1 }, min: { frenzy: 1 }, duration: { endurance: .5 },
      effects: { power: { criticalChance: .004, criticalMultiplier: .05 }, endurance: { physicalReduction: .04, elementalReduction: .04 }, frenzy: { attackSpeed: .02, damage: .03 } },
      gainOn: { block: { endurance: .25 }, critical: { power: .2 }, kill: { frenzy: .1 } } },
    curses: { effect: .2, limit: 1 },
    gains: { lifeOnHit: 4, manaOnHit: 2, lifeOnKill: 5, manaOnKill: 3, energyShieldOnKill: 6, lifeOnKillPercent: .02, manaOnKillPercent: .01 },
    attributePercent: { strength: .1 },
    qualified: { spell: { costEfficiency: .1 } }
  }]]));
  const bad = [
    { suppression: { chance: .1, dodge: .2 } },
    { manaCost: { reduced: .1 } },
    { duration: { ailment: .1 } },
    { charges: { max: { power: 1.5 } } },            // teto de carga e inteiro
    { charges: { max: { rage: 1 } } },               // tipo de carga desconhecido
    { charges: { effects: { power: { leech: .1 } } } },
    { charges: { gainOn: { hit: { power: .1 } } } }, // gatilho sem evento no jogo
    { curses: { limit: -1 } },
    { curses: { limit: .5 } },
    { curses: { radius: .1 } },
    { gains: { energyShieldOnHit: 3 } },
    { attributePercent: { luck: .1 } },
    { qualified: { spell: { manaCost: .1 } } }
  ];
  for (const modifiers of bad) assert.throws(() => treeWith([['a', modifiers]]), TypeError, JSON.stringify(modifiers));
});

test('agregacao soma todos os eixos da Fase 6 e nasce zerada sem os nos', () => {
  const tree = treeWith([
    ['a', { suppression: { chance: .2, prevented: .05 }, manaCost: { efficiency: .1 }, charges: { max: { power: 1 }, effects: { power: { damage: .02 } }, gainOn: { kill: { power: .1 } } }, curses: { effect: .1, limit: 1 }, gains: { lifeOnKill: 4 }, attributePercent: { dexterity: .05 }, duration: { skill: .1 } }],
    ['b', { suppression: { chance: .1 }, manaCost: { efficiency: .05, flat: -1 }, charges: { max: { power: 1 } }, gains: { lifeOnKill: 3, manaOnHit: 2 }, qualified: { attack: { costEfficiency: .07 } } }]
  ]);
  const agg = passive.aggregateEffects(tree, allocated(tree, ['a', 'b']));
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, actual + ' ~= ' + expected);
  near(agg.suppression.chance, .3);
  near(agg.suppression.prevented, .05);
  near(agg.manaCost.efficiency, .15);
  assert.equal(agg.manaCost.flat, -1);
  assert.equal(agg.charges.max.power, 2);
  near(agg.charges.effects.power.damage, .02);
  near(agg.charges.gainOn.kill.power, .1);
  near(agg.curses.effect, .1);
  assert.equal(agg.curses.limit, 1);
  assert.equal(agg.gains.lifeOnKill, 7);
  assert.equal(agg.gains.manaOnHit, 2);
  near(agg.attributePercent.dexterity, .05);
  near(agg.duration.skill, .1);
  near(agg.qualified.attack.costEfficiency, .07);

  const empty = treeWith([['a', { maxLife: 5 }]]);
  const zero = passive.aggregateEffects(empty, allocated(empty, ['a']));
  assert.deepEqual(zero.suppression, { chance: 0, prevented: 0 });
  assert.deepEqual(zero.manaCost, { flat: 0, increased: 0, efficiency: 0, curseEfficiency: 0 });
  assert.deepEqual(zero.duration, { skill: 0, curse: 0 });
  assert.deepEqual(zero.curses, { effect: 0, limit: 0 });
  assert.deepEqual(zero.gains, { lifeOnHit: 0, manaOnHit: 0, lifeOnKill: 0, manaOnKill: 0, energyShieldOnKill: 0, lifeOnKillPercent: 0, manaOnKillPercent: 0 });
  assert.equal(zero.charges.max.power, 0);
  assert.equal(zero.charges.effects.endurance.physicalReduction, 0);
  assert.equal(zero.charges.gainOn.block.endurance, 0);
  assert.equal(zero.qualified.spell.costEfficiency, 0);
});

test('applyPassiveEffects: percentual de atributo compoe depois do flat; supressao compoe e trava', () => {
  const tree = treeWith([['a', { attributes: { strength: 10 }, attributePercent: { strength: .1 }, suppression: { chance: .8, prevented: .3 } }]]);
  const state = allocated(tree, ['a']);
  const base = { attributes: { strength: 50, dexterity: 10, intelligence: 10 }, defense: { spellSuppression: .5, suppressionPrevented: .1 } };
  const applied = passive.applyPassiveEffects(base, tree, state);
  assert.equal(applied.attributes.strength, 66);            // (50 + 10) x 1.1
  assert.equal(applied.defense.spellSuppression, 1);        // .5 + .8, travado em 1
  assert.ok(Math.abs(applied.defense.suppressionPrevented - .4) < 1e-12);

  const plain = treeWith([['a', { attributes: { strength: 10 } }]]);
  const legacy = passive.applyPassiveEffects(base, plain, allocated(plain, ['a']));
  assert.equal(legacy.attributes.strength, 60);             // legado: so o flat
  assert.equal(legacy.defense.spellSuppression, .5);        // sem no de supressao, a base fica
});

test('combat: supressao reduz magia que acertaria, nunca ataque nem DoT, e nao polui o outcome legado', () => {
  const defender = combat.createCombatant({ defense: { spellSuppression: .5, suppressionPrevented: .1 }, resources: { life: { current: 1000, max: 1000 }, energyShield: { current: 0, max: 0 } } });
  const suppressed = combat.resolveHit(defender, { fire: 100 }, { spell: true, evaded: false, blocked: false, rolls: { suppression: .2, critical: 1 } });
  assert.equal(suppressed.outcome.suppressed, true);
  assert.equal(suppressed.outcome.byType.fire, 40);         // 100 x (1 - (.5 + .1))

  const rolledHigh = combat.resolveHit(defender, { fire: 100 }, { spell: true, evaded: false, blocked: false, rolls: { suppression: .9, critical: 1 } });
  assert.equal(rolledHigh.outcome.suppressed, undefined);
  assert.equal(rolledHigh.outcome.byType.fire, 100);

  const asAttack = combat.resolveHit(defender, { fire: 100 }, { evaded: false, blocked: false, rolls: { suppression: .2, critical: 1 } });
  assert.equal(asAttack.outcome.suppressed, undefined);
  assert.equal(asAttack.outcome.byType.fire, 100);

  const asDot = combat.resolveHit(defender, { fire: 100 }, { spell: true, damageOverTime: true, evaded: false, blocked: false, rolls: { suppression: .2, critical: 1 } });
  assert.equal(asDot.outcome.suppressed, undefined);
  assert.equal(asDot.outcome.byType.fire, 100);

  const noChance = combat.createCombatant({ defense: {}, resources: { life: { current: 1000, max: 1000 }, energyShield: { current: 0, max: 0 } } });
  const legacy = combat.resolveHit(noChance, { fire: 100 }, { spell: true, evaded: false, blocked: false, rolls: { suppression: 0, critical: 1 } });
  assert.equal(legacy.outcome.suppressed, undefined);       // chance 0: nem com rolagem 0
  assert.equal(legacy.outcome.byType.fire, 100);
});

test('combat: efeitos por carga entram nos bonus so com mods; sem mods, as tres chaves legadas', () => {
  const plain = combat.createCombatant({ charges: { power: 3, frenzy: 2, endurance: 1 } });
  assert.deepEqual(combat.chargeBonuses(plain), { criticalChance: .2, damageMultiplier: 1.08, damageTakenMultiplier: .96 });
  assert.equal('chargeEffectMods' in plain, false);

  const modded = combat.createCombatant({
    charges: { power: 2, frenzy: 1, endurance: 3 },
    chargeEffectMods: { power: { criticalChance: .004, criticalMultiplier: .1, damage: .02 }, endurance: { physicalReduction: .04, elementalReduction: .04 }, frenzy: { damage: .03 } }
  });
  const bonuses = combat.chargeBonuses(modded);
  assert.ok(Math.abs(bonuses.criticalChance - (.05 + 2 * .05 + 2 * .004)) < 1e-12);
  assert.ok(Math.abs(bonuses.criticalMultiplierBonus - .2) < 1e-12);
  assert.ok(Math.abs(bonuses.damageMultiplier - (1 + .04 + 2 * .02 + .03)) < 1e-12);
  // Reducao por carga soma DENTRO do tipo (3 endurance x .04 = .12) e vira
  // um fator por tipo: (1 - .12) = .88 — nao compoe por carga individual.
  assert.ok(Math.abs(bonuses.physicalDamageTakenMultiplier - .88) < 1e-12);
  assert.ok(Math.abs(bonuses.elementalDamageTakenMultiplier - .88) < 1e-12);

  // O multiplicador de critico por carga entra no golpe calculado.
  const hit = combat.calculateDamage(modded, { physical: 100 }, { critical: true });
  assert.ok(Math.abs(hit.total - 100 * (1.5 + 2 * .1 + .2) * bonuses.damageMultiplier) < 1e-9, 'crit com bonus por carga: ' + hit.total);
  // E a reducao fisica por carga entra no dano sofrido (alem do .04 legado por endurance).
  const taken = combat.resolveHit(modded, { physical: 100 }, { evaded: false, blocked: false, rolls: { critical: 1 } });
  assert.ok(Math.abs(taken.outcome.byType.physical - 100 * .88 * .88) < 1e-9, 'fisico sofrido: ' + taken.outcome.byType.physical);
});

test('aura-systems: limite de maldicoes recusa a nova no teto e sempre renova a mesma', () => {
  const curseA = { id: 'a', duration: 8, effects: { damageTaken: 1.35 } };
  const curseB = { id: 'b', duration: 8, effects: { damageTaken: 1.2 } };
  let target = auras.applyCurse({}, curseA, { limit: 1 });
  assert.equal(target.curses.length, 1);
  target = auras.applyCurse(target, curseB, { limit: 1 });
  assert.equal(target.curses.length, 1, 'segunda maldicao distinta recusada no limite 1');
  assert.equal(target.curses[0].id, 'a');
  target = auras.applyCurse(target, { ...curseA, duration: 9 }, { limit: 1 });
  assert.equal(target.curses.length, 1);
  assert.equal(target.curses[0].duration, 9, 'renovacao da mesma maldicao sempre passa');
  const legacy = auras.applyCurse(auras.applyCurse({}, curseA), curseB);
  assert.equal(legacy.curses.length, 2, 'sem a opcao limit, o comportamento e o legado');
});

test('adaptador Fase 6: uma linha representativa por familia destrava no bucket certo', () => {
  assert.deepEqual(modifiersOf(['+5% chance to Suppress Spell Damage']), { suppression: { chance: .05 } });
  assert.deepEqual(modifiersOf(['Prevent +3% of Suppressed Spell Damage']), { suppression: { prevented: .03 } });
  assert.deepEqual(modifiersOf(['15% increased Cost Efficiency']), { manaCost: { efficiency: .15 } });
  assert.deepEqual(modifiersOf(['20% increased Mana Cost Efficiency of Curse Skills']), { manaCost: { curseEfficiency: .2 } });
  assert.deepEqual(modifiersOf(['25% increased Cost Efficiency of Attacks']), { qualified: { attack: { costEfficiency: .25 } } });
  assert.deepEqual(modifiersOf(['10% increased Mana Cost of Skills']), { manaCost: { increased: .1 } });
  assert.deepEqual(modifiersOf(['8% increased Mana Reservation Efficiency of Skills']), { reservationEfficiency: { mana: 8 } });
  assert.deepEqual(modifiersOf(['8% increased Reservation Efficiency of Skills']), { reservationEfficiency: { life: 8, mana: 8 } });
  assert.deepEqual(modifiersOf(['50% increased Life Reservation Efficiency of Skills']), { reservationEfficiency: { life: 50 } });
  assert.deepEqual(modifiersOf(['10% increased Skill Effect Duration']), { duration: { skill: .1 } });
  assert.deepEqual(modifiersOf(['5% reduced Skill Effect Duration']), { duration: { skill: -.05 } });
  assert.deepEqual(modifiersOf(['15% increased Curse Duration']), { duration: { curse: .15 } });
  assert.deepEqual(modifiersOf(['+1 to Maximum Power Charges']), { charges: { max: { power: 1 } } });
  assert.deepEqual(modifiersOf(['-1 to Maximum Frenzy Charges']), { charges: { max: { frenzy: -1 } } });
  assert.deepEqual(modifiersOf(['+1 to Maximum Power Charges and Maximum Endurance Charges']), { charges: { max: { power: 1, endurance: 1 } } });
  assert.deepEqual(modifiersOf(['+4 to Minimum Endurance Charges']), { charges: { min: { endurance: 4 } } });
  assert.deepEqual(modifiersOf(['20% increased Frenzy Charge Duration']), { charges: { duration: { frenzy: .2 } } });
  assert.deepEqual(modifiersOf(['200% increased Charge Duration']), { charges: { duration: { power: 2, frenzy: 2, endurance: 2 } } });
  assert.deepEqual(modifiersOf(['+5% to Critical Strike Multiplier per Power Charge']), { charges: { effects: { power: { criticalMultiplier: .05 } } } });
  assert.deepEqual(modifiersOf(['+0.3% to Critical Strike Chance per Power Charge']), { charges: { effects: { power: { criticalChance: .003 } } } });
  assert.deepEqual(modifiersOf(['8% increased Damage per Endurance Charge']), { charges: { effects: { endurance: { damage: .08 } } } });
  assert.deepEqual(modifiersOf(['2% increased Attack Speed per Frenzy Charge']), { charges: { effects: { frenzy: { attackSpeed: .02 } } } });
  assert.deepEqual(modifiersOf(['1% additional Physical Damage Reduction per Endurance Charge']), { charges: { effects: { endurance: { physicalReduction: .01 } } } });
  assert.deepEqual(modifiersOf(['20% chance to gain a Power Charge when you Block']), { charges: { gainOn: { block: { power: .2 } } } });
  assert.deepEqual(modifiersOf(['15% chance to gain a Power Charge on Critical Strike']), { charges: { gainOn: { critical: { power: .15 } } } });
  assert.deepEqual(modifiersOf(['10% chance to gain a Power Charge on Kill']), { charges: { gainOn: { kill: { power: .1 } } } });
  assert.deepEqual(modifiersOf(['10% increased Effect of your Curses']), { curses: { effect: .1 } });
  assert.deepEqual(modifiersOf(['Gain 15 Life per Enemy Killed']), { gains: { lifeOnKill: 15 } });
  assert.deepEqual(modifiersOf(['Gain 2 Mana per Enemy Hit with Attacks']), { gains: { manaOnHit: 2 } });
  assert.deepEqual(modifiersOf(['Gain 15 Energy Shield per Enemy Killed']), { gains: { energyShieldOnKill: 15 } });
  assert.deepEqual(modifiersOf(['Recover 2% of Life on Kill']), { gains: { lifeOnKillPercent: .02 } });
  assert.deepEqual(modifiersOf(['60% increased total Recovery per second from Life Leech']), { leech: { rate: .6 } });
  assert.deepEqual(modifiersOf(['15% increased Maximum total Life Recovery per second from Leech']), { leech: { rate: .15 } });
  assert.deepEqual(modifiersOf(['10% increased Strength']), { attributePercent: { strength: .1 } });
  assert.deepEqual(modifiersOf(['12% increased Accuracy Rating while Dual Wielding']), { qualified: { dualWielding: { accuracy: { increased: .12 } } } });
  assert.deepEqual(modifiersOf(['8% increased Accuracy Rating with Two Handed Melee Weapons']), { qualified: { twoHandedMelee: { accuracy: { increased: .08 } } } });
  assert.deepEqual(modifiersOf(['8% increased Accuracy Rating with Maces or Sceptres']), { qualified: { mace: { accuracy: { increased: .08 } }, sceptre: { accuracy: { increased: .08 } } } });
});

test('adaptador Fase 6: o que ficou fora continua fora (fail-closed documentado)', () => {
  const lines = [
    '+10% chance to Suppress Spell Damage while on Full Life',   // condicional: sem contexto temporal/estado no adaptador
    'Prevent +6% of Suppressed Spell Damage while on Full Energy Shield',
    '+1% Chance to Suppress Spell Damage per 15 Dexterity',     // escala por atributo: outra familia
    'You can apply an additional Curse',                        // sem amount literal: o runner exige numero
    '2% chance to gain a Power, Frenzy or Endurance Charge on Kill', // sorteio de tipo: fora dos buckets por tipo
    '30% chance to gain an Endurance Charge when you are Hit',  // gatilho sem evento proprio no loop
    '20% more Accuracy Rating while wielding a Sword',          // qualified.accuracy nao tem camada more
    'Anger has 50% increased Mana Reservation Efficiency',      // aura especifica: a aura do Vale e unica
    'Recover 2% of Life when you Kill a Cursed Enemy',          // condicional de estado do alvo
    '10% increased Wand Damage per Power Charge'                // dano de arma por carga: eixo inexistente
  ];
  const { report } = adapter.analyzeDataset(datasetWith(lines));
  assert.equal(report.mappedStatLines, 0);
  assert.equal(report.unsupportedStatLines, lines.length);
});

test('cartao PT-BR da arvore descreve os eixos da Fase 6', () => {
  const lines = treeView.formatModifiers({
    suppression: { chance: .2, prevented: .03 },
    manaCost: { efficiency: .15 },
    duration: { skill: .1 },
    charges: { max: { power: 1 }, effects: { endurance: { physicalReduction: .04 } }, gainOn: { block: { endurance: .25 } } },
    curses: { effect: .2, limit: 1 },
    gains: { lifeOnKill: 15 },
    attributePercent: { strength: .1 },
    qualified: { spell: { costEfficiency: .1 } }
  }).map(line => line.text).join('\n');
  for (const expected of [
    'chance de suprimir dano de magia', 'Previne 3%',
    'eficiência de custo de mana', 'duração dos efeitos das habilidades',
    'carga máxima de poder', 'redução de dano físico por carga de resistência',
    'ganhar uma carga de resistência ao bloquear',
    'efeito das suas maldições', 'maldição adicional simultânea',
    'vida por inimigo abatido', 'de Força aumentado', 'eficiência de custo com magias'
  ]) assert.ok(lines.includes(expected), expected + ' em:\n' + lines);
});
