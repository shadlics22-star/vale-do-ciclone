'use strict';

// Etapa 2, Fase 7 — sistemas proprios no MOTOR e no VOCABULARIO:
// dano sofrido avancado (conversao taken-as antes da mitigacao, so em
// golpes; reducao plana por golpe; multiplicador por tipo), a forma
// legada exata do combatente sem os campos novos, o agregado zerado das
// familias novas, a validacao fail-closed da autoria e os padroes novos
// do adaptador (linhas literais do export viram os baldes da fase).
const test = require('node:test');
const assert = require('node:assert/strict');
const combat = require('../combat-systems.js');
const passives = require('../passive-systems.js');
const adapter = require('../tools/tree-adapter.js');

function fighter(extra = {}) {
  return combat.createCombatant({
    attributes: { strength: 10, dexterity: 10, intelligence: 10 },
    resources: { life: { current: 1000, max: 1000 }, mana: { current: 0, max: 0 }, energyShield: { current: 0, max: 0 } },
    defense: { armor: 0, evasion: 0, resistances: { fire: 0, cold: 0, lightning: 0, chaos: 0 }, blockChance: 0, blockEffect: 0.5 },
    damage: { physical: 10 },
    ...extra
  });
}
const HIT = { evaded: false, blocked: false, critical: false };

test('legado: combatente sem dano sofrido avancado nao ganha chave nova e o numero e o de hoje', () => {
  const c = fighter();
  assert.equal('damageTakenAs' in c, false);
  assert.equal('damageTaken' in c, false);
  assert.equal('damageTakenFlat' in c, false);
  const hit = combat.resolveHit(c, { physical: 100 }, HIT);
  assert.equal(hit.outcome.dealt, 100);
});

test('taken as: converte ANTES da mitigacao (a parte convertida usa a defesa do destino)', () => {
  const c = fighter({ defense: { armor: 0, evasion: 0, resistances: { fire: 0.5, cold: 0, lightning: 0, chaos: 0 }, blockChance: 0, blockEffect: 0.5 }, damageTakenAs: { physical: { fire: 0.5 } } });
  const hit = combat.resolveHit(c, { physical: 100 }, HIT);
  // 50 fisico integral (sem armadura) + 50 de fogo x (1 - 0,5) = 75.
  assert.equal(hit.outcome.byType.physical, 50);
  assert.equal(hit.outcome.byType.fire, 25);
  assert.equal(hit.outcome.dealt, 75);
});

test('taken as: soma por origem acima de 100% escala proporcional (regra do PoE)', () => {
  const c = fighter({ damageTakenAs: { physical: { fire: 0.8, cold: 0.8 } } });
  const hit = combat.resolveHit(c, { physical: 100 }, HIT);
  assert.equal(hit.outcome.byType.physical, 0);
  assert.equal(hit.outcome.byType.fire, 50);
  assert.equal(hit.outcome.byType.cold, 50);
});

test('taken as NAO se aplica a dano ao longo do tempo', () => {
  const c = fighter({ damageTakenAs: { physical: { fire: 1 } } });
  const hit = combat.resolveHit(c, { physical: 100 }, { ...HIT, damageOverTime: true });
  assert.equal(hit.outcome.byType.physical, 100);
  assert.equal(hit.outcome.byType.fire, 0);
});

test('damageTakenFlat: reduz por golpe, nunca abaixo de zero, e nao toca DoT', () => {
  const c = fighter({ damageTakenFlat: { physical: 10 } });
  assert.equal(combat.resolveHit(c, { physical: 100 }, HIT).outcome.dealt, 90);
  assert.equal(combat.resolveHit(c, { physical: 5 }, HIT).outcome.dealt, 0);
  assert.equal(combat.resolveHit(c, { physical: 100 }, { ...HIT, damageOverTime: true }).outcome.dealt, 100);
});

test('damageTaken: multiplicador por tipo (aumenta e reduz), inclusive em DoT', () => {
  const weak = fighter({ damageTaken: { physical: 0.5 } });
  assert.equal(combat.resolveHit(weak, { physical: 100 }, HIT).outcome.dealt, 150);
  const tough = fighter({ damageTaken: { physical: -0.5 } });
  assert.equal(combat.resolveHit(tough, { physical: 100 }, { ...HIT, damageOverTime: true }).outcome.dealt, 50);
});

test('supressao ganha consumidor: magia de monstro com spell:true e rolagem de supressao', () => {
  const c = fighter({ defense: { armor: 0, evasion: 0, resistances: { fire: 0, cold: 0, lightning: 0, chaos: 0 }, blockChance: 0, blockEffect: 0.5, spellSuppression: 1, suppressionPrevented: 0 } });
  const hit = combat.resolveHit(c, { fire: 100 }, { ...HIT, spell: true, rolls: { suppression: 0 } });
  assert.equal(hit.outcome.suppressed, true);
  assert.equal(hit.outcome.dealt, 50); // (1 - (0,5 + 0)) do pos-mitigacao
  const melee = combat.resolveHit(c, { fire: 100 }, { ...HIT, rolls: { suppression: 0 } });
  assert.equal(melee.outcome.suppressed, undefined);
  assert.equal(melee.outcome.dealt, 100);
});

function treeWith(modifiers) {
  return passives.createTree({ rootId: 'r', nodes: [{ id: 'r', modifiers: {} }, { id: 'a', modifiers }], connections: [['r', 'a']] });
}
function aggOf(modifiers) {
  const tree = treeWith(modifiers);
  let state = passives.createState(tree, { startingPoints: 1 });
  state = passives.allocateNode(tree, state, 'a');
  return passives.aggregateEffects(tree, state);
}

test('vocabulario: agregado nasce zerado em todas as familias da Fase 7', () => {
  const agg = aggOf({});
  assert.deepEqual(agg.warcries, { effect: 0, duration: 0, cooldownRecovery: 0 });
  assert.deepEqual(agg.brands, { damage: 0, duration: 0, attachmentRange: 0 });
  assert.deepEqual(agg.retaliation, { damage: 0, cooldownRecovery: 0 });
  assert.deepEqual(agg.rage, { maxStacks: 0, gainPerHit: 0, effect: 0, lossSlower: 0 });
  assert.deepEqual(agg.flasks, { effect: 0, duration: 0, lifeRecovery: 0, manaRecovery: 0 });
  assert.deepEqual(agg.recoup, { life: 0, mana: 0 });
  assert.deepEqual(agg.buffs, { onslaughtEffect: 0 });
  assert.deepEqual(agg.projectiles, { count: 0 });
  assert.equal(agg.damageTaken.physical, 0);
  assert.equal(agg.damageTakenAs.physical.fire, 0);
  assert.equal(agg.damageTakenFlat.physical, 0);
});

test('vocabulario: somas por familia e fail-closed na autoria', () => {
  const agg = aggOf({ warcries: { effect: 0.2 }, rage: { gainPerHit: 1, maxStacks: 3 }, projectiles: { count: 1 }, damageTakenAs: { physical: { fire: 0.25 } } });
  assert.equal(agg.warcries.effect, 0.2);
  assert.equal(agg.rage.gainPerHit, 1);
  assert.equal(agg.projectiles.count, 1);
  assert.equal(agg.damageTakenAs.physical.fire, 0.25);
  assert.throws(() => treeWith({ warcries: { speed: 0.1 } }), /Unknown warcries modifier/);
  assert.throws(() => treeWith({ rage: { gainPerHit: 0.5 } }), /non-negative integer/);
  assert.throws(() => treeWith({ projectiles: { speed: 0.1 } }), /Unknown projectiles modifier/);
  assert.throws(() => treeWith({ damageTakenAs: { physical: { physical: 0.5 } } }), /cannot map a type onto itself/);
  assert.throws(() => treeWith({ banners: { effect: 0.1 } }), /Unknown modifier type/);
});

test('applyPassiveEffects: taken/takenAs so aparecem com passiva ou base que os carrega', () => {
  const base = { attributes: { strength: 10, dexterity: 10, intelligence: 10 }, resources: { life: { current: 50, max: 100 }, mana: { current: 20, max: 50 } }, defense: { armor: 0, evasion: 0 }, damage: { physical: 10 } };
  const tree = treeWith({ damageTaken: { physical: 0.1 }, damageTakenAs: { physical: { fire: 0.25 } } });
  let state = passives.createState(tree, { startingPoints: 1 });
  const unallocated = passives.applyPassiveEffects(base, tree, state);
  assert.equal('damageTaken' in unallocated, false);
  assert.equal('damageTakenAs' in unallocated, false);
  state = passives.allocateNode(tree, state, 'a');
  const applied = passives.applyPassiveEffects(base, tree, state);
  assert.equal(applied.damageTaken.physical, 0.1);
  assert.equal(applied.damageTakenAs.physical.fire, 0.25);
});

function modifiersOf(stats) {
  const dataset = { nodes: { root: { out: ['n'], in: [] }, n: { skill: true, stats, out: [], in: ['root'] } } };
  const { tree } = adapter.analyzeDataset(dataset);
  return tree.nodes.find(node => node.id === 'n').modifiers;
}

test('adaptador Fase 7: linhas literais viram os baldes certos', () => {
  assert.deepEqual(modifiersOf(['10% increased Warcry Buff Effect']), { warcries: { effect: 0.1 } });
  assert.deepEqual(modifiersOf(['15% increased Warcry Duration']), { warcries: { duration: 0.15 } });
  assert.deepEqual(modifiersOf(['12% increased Brand Damage']), { brands: { damage: 0.12 } });
  assert.deepEqual(modifiersOf(['Brand Skills have 10% increased Duration']), { brands: { duration: 0.1 } });
  assert.deepEqual(modifiersOf(['Retaliation Skills deal 16% increased Damage']), { retaliation: { damage: 0.16 } });
  assert.deepEqual(modifiersOf(['+3 to Maximum Rage']), { rage: { maxStacks: 3 } });
  assert.deepEqual(modifiersOf(['Gain 1 Rage on Melee Hit']), { rage: { gainPerHit: 1 } });
  assert.deepEqual(modifiersOf(['Flasks applied to you have 5% increased Effect']), { flasks: { effect: 0.05 } });
  assert.deepEqual(modifiersOf(['10% increased Life Recovery from Flasks']), { flasks: { lifeRecovery: 0.1 } });
  assert.deepEqual(modifiersOf(['6% of Damage taken Recouped as Life']), { recoup: { life: 0.06 } });
  assert.deepEqual(modifiersOf(['25% of Physical Damage taken as Fire Damage']), { damageTakenAs: { physical: { fire: 0.25 } } });
  assert.deepEqual(modifiersOf(['-10 Physical Damage taken from Hits']), { damageTakenFlat: { physical: 10 } });
  assert.deepEqual(modifiersOf(['15% increased Effect of Onslaught on you']), { buffs: { onslaughtEffect: 0.15 } });
  assert.deepEqual(modifiersOf(['Skills fire 2 additional Projectiles']), { projectiles: { count: 2 } });
});

test('adaptador Fase 7: o que nao tem consumidor segue fora (precedente da Fase 6)', () => {
  // Sem numero literal -> fora (o runner exige amount literal).
  assert.deepEqual(modifiersOf(['Skills fire an additional Projectile']), {});
  // Cargas de frasco: a pocao do Vale e consumivel sem cargas (desenho do dono).
  assert.deepEqual(modifiersOf(['10% increased Flask Charges gained']), {});
  // Velocidade de projetil: os projeteis do Vale sao golpes instantaneos.
  assert.deepEqual(modifiersOf(['10% increased Projectile Speed']), {});
  // Banners/cadaveres/tinturas: nenhuma skill correspondente no loop.
  assert.deepEqual(modifiersOf(['Banner Skills have 15% increased Duration']), {});
  assert.deepEqual(modifiersOf(['Tinctures applied to you have 10% increased Effect']), {});
});
