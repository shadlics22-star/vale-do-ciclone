'use strict';

// Etapa 2, Fase 4 (parte A) — MOTOR + VOCABULÁRIO + ADAPTADOR: tags de
// fonte no pipeline, buckets qualified (fail-closed), velocidades
// attack/cast, área de efeito, conversão e ganho-como-extra. A parte B
// (loop jogável) vive em mecanicas-fase4-loop.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const combat = require('../combat-systems.js');
const passive = require('../passive-systems.js');
const adapter = require('../tools/tree-adapter.js');
const treeView = require('../passive-tree-view.js');

function graph(nodes, connections = []) {
  return passive.createTree({ rootId: 'root', nodes: nodes.map(n => typeof n === 'string' ? { id: n, modifiers: {} } : n), connections });
}
function allocated(tree, ids) {
  let state = passive.createState(tree, { startingPoints: ids.length });
  for (const id of ids) state = passive.allocateNode(tree, state, id);
  return state;
}
function modifiersOf(stats) {
  const dataset = { nodes: { root: { out: ['n'], in: [] }, n: { skill: true, stats, out: [], in: ['root'] } } };
  const { tree } = adapter.analyzeDataset(dataset);
  return tree.nodes.find(node => node.id === 'n').modifiers;
}
const ALL5 = { physical: 0.1, fire: 0.1, cold: 0.1, lightning: 0.1, chaos: 0.1 };

// ---------- vocabulário: normalizeModifiers ----------

test('vocabulário Fase 4: formas novas aceitas, desconhecidas rejeitadas', () => {
  const tree = graph(['root', { id: 'n', modifiers: {
    attackSpeed: 0.04, castSpeed: 0.03,
    area: { ofEffect: 0.08, damage: 0.1 },
    conversion: { physical: { fire: 0.5 } },
    gainAsExtra: { physical: { chaos: 0.1 } },
    qualified: { spell: { damage: { increased: { lightning: 0.2 } }, critical: { chance: 0.15, multiplier: 0.1 }, castSpeed: 0.05 },
      shield: { block: 0.03 }, wand: { accuracy: { flat: 20, increased: 0.08 }, attackSpeed: 0.04 },
      twoHandedMelee: { ailments: { damage: { bleeding: 0.12 } } } }
  } }], [['root', 'n']]);
  assert.ok(tree);
  assert.throws(() => graph(['root', { id: 'n', modifiers: { qualified: { sorte: { block: 0.1 } } } }], [['root', 'n']]), /Unknown qualifier/);
  assert.throws(() => graph(['root', { id: 'n', modifiers: { qualified: { spell: { penetration: { fire: 0.1 } } } } }], [['root', 'n']]), /Unknown qualified\.spell modifier/);
  assert.throws(() => graph(['root', { id: 'n', modifiers: { conversion: { fire: { fire: 0.5 } } } }], [['root', 'n']]), /onto itself/);
  assert.throws(() => graph(['root', { id: 'n', modifiers: { conversion: { gold: { fire: 0.5 } } } }], [['root', 'n']]), /Unknown conversion origin/);
  assert.throws(() => graph(['root', { id: 'n', modifiers: { area: { radius: 0.5 } } }], [['root', 'n']]), /Unknown area modifier/);
});

test('agregado Fase 4: somas, area.damage dobrando em qualified.area e ailments all expandido', () => {
  const tree = graph(['root',
    { id: 'a', modifiers: { attackSpeed: 0.04, castSpeed: 0.03, area: { ofEffect: 0.08, damage: 0.1 }, conversion: { physical: { fire: 0.3 } }, qualified: { spell: { damage: { increased: { lightning: 0.2 } } } } } },
    { id: 'b', modifiers: { attackSpeed: 0.02, area: { damage: 0.05 }, conversion: { physical: { fire: 0.2, cold: 0.1 } }, gainAsExtra: { physical: { chaos: 0.1 } }, qualified: { spell: { damage: { increased: { lightning: 0.1 } }, ailments: { chance: { all: 0.05 } } }, attack: { block: 0.02 } } } }
  ], [['root', 'a'], ['a', 'b']]);
  const agg = passive.aggregateEffects(tree, allocated(tree, ['a', 'b']));
  assert.equal(agg.attackSpeed, 0.06);
  assert.equal(agg.castSpeed, 0.03);
  assert.equal(agg.area.ofEffect, 0.08);
  assert.ok(Math.abs(agg.area.damage - 0.15) < 1e-12, 'area.damage soma .1 + .05');
  for (const el of passive.DAMAGE_TYPES) assert.ok(Math.abs(agg.qualified.area.damageIncreased[el] - 0.15) < 1e-12, 'area.damage dobra em qualified.area: ' + el);
  assert.equal(agg.conversion.physical.fire, 0.5);
  assert.equal(agg.conversion.physical.cold, 0.1);
  assert.equal(agg.gainAsExtra.physical.chaos, 0.1);
  assert.equal(agg.qualified.spell.damageIncreased.lightning, 0.30000000000000004);
  for (const t of passive.AILMENT_TYPES) assert.equal(agg.qualified.spell.ailments.chance[t], 0.05, 'all expande: ' + t);
  assert.equal(agg.qualified.attack.block, 0.02);
  // applyPassiveEffects NÃO aplica os eixos da Fase 4 (são do golpe, não do personagem)
  const applied = passive.applyPassiveEffects({ damage: { physical: 10 } }, tree, allocated(tree, ['a', 'b']));
  assert.equal(applied.damage.physical, 10);
});

// ---------- hitQualifiers / matchQualified ----------

test('hitQualifiers: fontes, arma, contextos e compostos; desconhecidos ignorados', () => {
  const q = combat.hitQualifiers({ sources: ['attack', 'melee', 'area'], weapon: 'sword', contexts: ['twoHanded'] });
  for (const k of ['attack', 'melee', 'area', 'sword', 'twoHanded', 'twoHandedMelee']) assert.ok(q.has(k), k);
  assert.ok(!q.has('spell'));
  assert.ok(!q.has('oneHandedMelee'));
  const proj = combat.hitQualifiers({ sources: ['attack', 'projectile'], weapon: 'bow', contexts: ['oneHanded'] });
  assert.ok(proj.has('attackProjectile'));
  assert.ok(!proj.has('twoHandedMelee'));
  const junk = combat.hitQualifiers({ sources: ['attack', 'voo'], weapon: 'banana', contexts: ['flutuando'] });
  assert.deepEqual([...junk], ['attack']);
  assert.equal(combat.hitQualifiers(null).size, 0);
  assert.equal(combat.hitQualifiers({}).size, 0);
});

test('matchQualified: casa só com a tag certa (fail-closed) e soma os buckets ativos', () => {
  const tree = graph(['root', { id: 'n', modifiers: { qualified: {
    spell: { damage: { increased: { lightning: 0.5 } }, critical: { chance: 0.2 } },
    attack: { damage: { increased: { lightning: 0.1 } } },
    sword: { damage: { increased: { physical: 0.3 } }, attackSpeed: 0.04 },
    shield: { block: 0.03 },
    twoHandedMelee: { damage: { increased: { physical: 0.12 } } }
  } } }], [['root', 'n']]);
  const agg = passive.aggregateEffects(tree, allocated(tree, ['n']));
  const spellHit = combat.matchQualified(agg.qualified, { sources: ['spell', 'area'], weapon: 'wand', contexts: [] });
  assert.equal(spellHit.damageIncreased.lightning, 0.5);
  assert.equal(spellHit.damageIncreased.physical, 0);
  assert.equal(spellHit.criticalChance, 0.2);
  const attackHit = combat.matchQualified(agg.qualified, { sources: ['attack'], weapon: 'wand', contexts: [] });
  assert.equal(attackHit.damageIncreased.lightning, 0.1, 'bucket de magia NÃO vaza pro ataque; o de ataque aplica');
  const swordHit = combat.matchQualified(agg.qualified, { sources: ['attack', 'melee'], weapon: 'sword', contexts: ['twoHanded'] });
  assert.equal(swordHit.damageIncreased.physical, 0.42, 'sword .3 + twoHandedMelee .12 somam; attack não tem physical');
  assert.equal(swordHit.attackSpeed, 0.04);
  assert.equal(swordHit.block, 0, 'sem escudo no contexto, sem bloqueio de escudo');
  const shieldHit = combat.matchQualified(agg.qualified, { sources: ['attack'], weapon: 'sword', contexts: ['oneHanded', 'shield'] });
  assert.equal(shieldHit.block, 0.03);
  const none = combat.matchQualified(agg.qualified, null);
  assert.equal(none.damageIncreased.physical, 0);
  assert.equal(none.damageMoreFactor.fire, 1);
});

// ---------- calculateDamage: equivalência legada ----------

test('calculateDamage sem opções novas: números EXATAMENTE os legados', () => {
  const attacker = { attributes: { strength: 10, dexterity: 10, intelligence: 10 }, damage: { physical: 40, lightning: 10 }, critical: { chance: 0.05, multiplier: 1.5 }, charges: { power: 1, frenzy: 2, endurance: 0 } };
  const base = combat.calculateDamage(attacker, undefined, { rolls: { critical: 0.01 } });
  const tree = graph(['root', { id: 'n', modifiers: {} }], [['root', 'n']]);
  const agg = passive.aggregateEffects(tree, allocated(tree, ['n']));
  const withEmpty = combat.calculateDamage(attacker, undefined, { rolls: { critical: 0.01 }, qualified: agg.qualified, context: { sources: ['attack', 'melee'], weapon: 'sword', contexts: ['oneHanded'] }, conversion: agg.conversion, gainAsExtra: agg.gainAsExtra });
  assert.deepEqual(withEmpty, base);
  const noCtx = combat.calculateDamage(attacker, undefined, { rolls: { critical: 0.01 }, qualified: agg.qualified });
  assert.deepEqual(noCtx, base);
});

// ---------- calculateDamage: conversão e ganho ----------

test('conversão: move a fração, respeita o teto de 100% por origem com escala proporcional', () => {
  const attacker = { damage: { physical: 100 } };
  const half = combat.calculateDamage(attacker, undefined, { rolls: { critical: 1 }, conversion: { physical: { fire: 0.5 } } });
  assert.deepEqual(half.components, { physical: 50, fire: 50, cold: 0, lightning: 0, chaos: 0 });
  const over = combat.calculateDamage(attacker, undefined, { rolls: { critical: 1 }, conversion: { physical: { fire: 0.8, cold: 0.8 } } });
  assert.deepEqual(over.components, { physical: 0, fire: 50, cold: 50, lightning: 0, chaos: 0 });
  assert.equal(over.total, 100, 'conversão nunca cria nem destrói dano');
});

test('ganho-como-extra: soma a partir do valor ORIGINAL, sem remover da origem', () => {
  const attacker = { damage: { physical: 100 } };
  const gain = combat.calculateDamage(attacker, undefined, { rolls: { critical: 1 }, gainAsExtra: { physical: { chaos: 0.25 } } });
  assert.deepEqual(gain.components, { physical: 100, fire: 0, cold: 0, lightning: 0, chaos: 25 });
  const both = combat.calculateDamage(attacker, undefined, { rolls: { critical: 1 }, conversion: { physical: { fire: 0.5 } }, gainAsExtra: { physical: { chaos: 0.25 } } });
  assert.deepEqual(both.components, { physical: 50, fire: 50, cold: 0, lightning: 0, chaos: 25 }, 'ganho lê o físico original (100), não o pós-conversão (50)');
});

test('convertComponents: um passo só, sem encadear destino→origem', () => {
  const out = combat.convertComponents({ physical: 100, fire: 10, cold: 0, lightning: 0, chaos: 0 }, { physical: { fire: 1 }, fire: { chaos: 1 } }, {});
  assert.deepEqual(out, { physical: 0, fire: 100, cold: 0, lightning: 0, chaos: 10 });
});

// ---------- calculateDamage: camada qualified ----------

test('calculateDamage qualified: dano e crítico só com a tag casada', () => {
  const tree = graph(['root', { id: 'n', modifiers: { qualified: {
    spell: { damage: { increased: { lightning: 0.5 } }, critical: { chance: 1, multiplier: 0.5 } },
    attack: { damage: { increased: { lightning: 0.1 } } }
  } } }], [['root', 'n']]);
  const agg = passive.aggregateEffects(tree, allocated(tree, ['n']));
  const attacker = { damage: { lightning: 100 }, critical: { chance: 0.05, multiplier: 1.5 } };
  const spellCtx = { sources: ['spell', 'area'], weapon: null, contexts: [] };
  const attackCtx = { sources: ['attack'], weapon: null, contexts: [] };
  const spell = combat.calculateDamage(attacker, undefined, { rolls: { critical: 1 }, qualified: agg.qualified, context: spellCtx });
  assert.equal(spell.components.lightning, 150);
  const attack = combat.calculateDamage(attacker, undefined, { rolls: { critical: 1 }, qualified: agg.qualified, context: attackCtx });
  assert.ok(Math.abs(attack.components.lightning - 110) < 1e-9, 'só o bucket de ataque aplica');
  // crítico qualificado: chance .05 x (1+1) = .10 — roll .07 crita com magia, não com ataque
  const critSpell = combat.calculateDamage(attacker, undefined, { rolls: { critical: 0.07 }, qualified: agg.qualified, context: spellCtx });
  assert.equal(critSpell.critical, true);
  assert.equal(critSpell.components.lightning, 100 * 1.5 * (1.5 + 0.5), 'camada qualified x multiplicador 2.0');
  const critAttack = combat.calculateDamage(attacker, undefined, { rolls: { critical: 0.07 }, qualified: agg.qualified, context: attackCtx });
  assert.equal(critAttack.critical, false);
  // plano qualificado entra na base ANTES da conversão
  const flatTree = graph(['root', { id: 'n', modifiers: { qualified: { attack: { damage: { physical: 20 } } } } }], [['root', 'n']]);
  const flatAgg = passive.aggregateEffects(flatTree, allocated(flatTree, ['n']));
  const conv = combat.calculateDamage({ damage: { physical: 80 } }, undefined, { rolls: { critical: 1 }, qualified: flatAgg.qualified, context: attackCtx, conversion: { physical: { fire: 0.5 } } });
  assert.deepEqual(conv.components, { physical: 50, fire: 50, cold: 0, lightning: 0, chaos: 0 }, '(80+20) convertido 50/50');
});

// ---------- adaptador: padrões da Fase 4 ----------

test('adaptador Fase 4: formas principais escrevem nos buckets certos', () => {
  assert.deepEqual(modifiersOf(['10% increased Spell Damage']), { qualified: { spell: { damage: { flat: {}, increased: ALL5, more: {} } } } });
  assert.deepEqual(modifiersOf(['10% increased Attack Damage']), { qualified: { attack: { damage: { flat: {}, increased: ALL5, more: {} } } } });
  assert.deepEqual(modifiersOf(['12% increased Physical Damage with Two Handed Melee Weapons']), { qualified: { twoHandedMelee: { damage: { flat: {}, increased: { physical: 0.12 }, more: {} } } } });
  assert.deepEqual(modifiersOf(['10% increased Elemental Damage with Attack Skills']), { qualified: { attack: { damage: { flat: {}, increased: { fire: 0.1, cold: 0.1, lightning: 0.1 }, more: {} } } } });
  assert.deepEqual(modifiersOf(['12% increased Damage with Bows']), { qualified: { bow: { damage: { flat: {}, increased: { physical: 0.12, fire: 0.12, cold: 0.12, lightning: 0.12, chaos: 0.12 }, more: {} } } } });
  assert.deepEqual(modifiersOf(['16% increased Physical Damage with Maces or Sceptres']), { qualified: { mace: { damage: { flat: {}, increased: { physical: 0.16 }, more: {} } }, sceptre: { damage: { flat: {}, increased: { physical: 0.16 }, more: {} } } } });
  assert.deepEqual(modifiersOf(['4% increased Attack Speed']), { attackSpeed: 0.04 });
  assert.deepEqual(modifiersOf(['3% increased Cast Speed']), { castSpeed: 0.03 });
  assert.deepEqual(modifiersOf(['4% increased Attack and Cast Speed']), { attackSpeed: 0.04, castSpeed: 0.04 });
  assert.deepEqual(modifiersOf(['5% increased Attack Speed with Wands']), { qualified: { wand: { attackSpeed: 0.05 } } });
  assert.deepEqual(modifiersOf(['8% increased Area of Effect']), { area: { ofEffect: 0.08 } });
  assert.deepEqual(modifiersOf(['10% increased Area Damage']), { area: { damage: 0.1 } });
  assert.deepEqual(modifiersOf(['67% of Cold Damage Converted to Chaos Damage']), { conversion: { cold: { chaos: 0.67 } } });
  assert.deepEqual(modifiersOf(['Gain 10% of Physical Damage as Extra Chaos Damage']), { gainAsExtra: { physical: { chaos: 0.1 } } });
  assert.deepEqual(modifiersOf(['+3% Chance to Block Attack Damage while holding a Shield']), { qualified: { shield: { block: 0.03 } } });
  assert.deepEqual(modifiersOf(['+3% Chance to Block Attack Damage while Dual Wielding or holding a Shield']), { qualified: { dualWielding: { block: 0.03 }, shield: { block: 0.03 } } });
  assert.deepEqual(modifiersOf(['20% increased Critical Strike Chance with Claws']), { qualified: { claw: { critical: { chance: 0.2 } } } });
  assert.deepEqual(modifiersOf(['+15% to Critical Strike Multiplier for Spell Damage']), { qualified: { spell: { critical: { multiplier: 0.15 } } } });
  assert.deepEqual(modifiersOf(['8% increased Accuracy Rating with Wands']), { qualified: { wand: { accuracy: { increased: 0.08 } } } });
  assert.deepEqual(modifiersOf(['+200 to Accuracy Rating with Axes']), { qualified: { axe: { accuracy: { flat: 200 } } } });
  assert.deepEqual(modifiersOf(['Attacks with Two Handed Melee Weapons deal 12% increased Damage with Ailments']), { qualified: { twoHandedMelee: { ailments: { damage: { burning: 0.12, poisoned: 0.12, bleeding: 0.12, chilled: 0.12, shocked: 0.12, weakened: 0.12 } } } } });
});

test('adaptador Fase 4: entidade, skill específica e condições seguem NÃO mapeadas', () => {
  // Fase 5 (ajuste mínimo, especificação aprovada mudou): '10% increased
  // Totem Damage' e 'Minions have 4% increased Attack Speed' SAÍRAM da
  // lista — atributos de entidade são mapeados agora, pros baldes
  // entities. Entraram duas linhas de entidade que seguem fora por
  // desenho (velocidade sem consumidor e defesa de entidade).
  const lines = [
    '10% increased Totem Placement speed',
    '12% increased Area of Effect of Aura Skills',
    '15% increased Area of Effect of Hex Skills',
    'Minions have +15% to all Elemental Resistances',
    '10% increased Spell Damage while Dual Wielding',
    'Gain 10% of Wand Physical Damage as Extra Chaos Damage',
    '20% of Maximum Life Converted to Energy Shield',
    'Damage with Weapons Penetrates 2% Elemental Resistances'
  ];
  for (const line of lines) assert.deepEqual(modifiersOf([line]), {}, line);
});

// ---------- cartão da árvore ----------

test('formatModifiers exibe os buckets da Fase 4 em PT-BR', () => {
  const lines = treeView.formatModifiers({ attackSpeed: 0.04, area: { ofEffect: 0.08 }, conversion: { physical: { fire: 0.5 } },
    qualified: { spell: { damage: { increased: { lightning: 0.2 } } }, shield: { block: 0.03 } } });
  const texts = lines.map(l => l.text);
  assert.ok(texts.some(t => t.includes('velocidade de ataque')), texts.join(' | '));
  assert.ok(texts.some(t => t.includes('área de efeito')), texts.join(' | '));
  assert.ok(texts.some(t => t.includes('Converte 50% do dano físico em dano de fogo')), texts.join(' | '));
  assert.ok(texts.some(t => t.includes('dano de raio') && t.includes('com magias')), texts.join(' | '));
  assert.ok(texts.some(t => t.includes('bloqueio') && t.includes('com escudo')), texts.join(' | '));
});
