'use strict';

// Etapa 2, Fase 8 — KEYSTONES no vocabulario e no MOTOR: o registro
// fechado de 37 ids (fail-closed na autoria), o agregado por uniao, a
// equivalencia legada pinada (sem keystone alocada, combatente/outcome/
// ailment tem exatamente a forma e os numeros de hoje) e cada mecanica
// que mora no combat-systems: nunca-critar (Resolute/Precise), critico
// sem bonus (Elemental Overload/Perfect Agony), conversao e zeragem do
// Avatar of Fire/Bitter Frost/Voracious Flame, Chaos Inoculation,
// Glancing Blows, Imbalanced Guard, Mind Over Matter, Eldritch Battery,
// Unwavering Stance, a graca do Lethe Shade e o empilhamento de DoT.
const test = require('node:test');
const assert = require('node:assert/strict');
const combat = require('../combat-systems.js');
const passives = require('../passive-systems.js');

function fighter(extra = {}) {
  return combat.createCombatant({
    attributes: { strength: 10, dexterity: 10, intelligence: 10 },
    resources: { life: { current: 1000, max: 1000 }, mana: { current: 100, max: 100 }, energyShield: { current: 0, max: 0 } },
    defense: { armor: 0, evasion: 0, resistances: { fire: 0, cold: 0, lightning: 0, chaos: 0 }, blockChance: 0, blockEffect: 0.5 },
    damage: { physical: 10 },
    critical: { chance: 1, multiplier: 2 },
    ...extra
  });
}
const HIT = { evaded: false, blocked: false, critical: false };

test('vocabulario: registro fechado de 37 keystones, agregado por uniao, autoria fail-closed', () => {
  assert.equal(passives.KEYSTONE_IDS.length, 37);
  assert.equal(combat.KEYSTONE_IDS.length, 37);
  assert.deepEqual([...passives.KEYSTONE_IDS].sort(), [...combat.KEYSTONE_IDS].sort());
  const tree = passives.createTree({ rootId: 'root', nodes: [
    { id: 'root', modifiers: {} },
    { id: 'a', modifiers: { keystones: { mindOverMatter: true } } },
    { id: 'b', modifiers: { keystones: { avatarOfFire: true, mindOverMatter: true } } }
  ], connections: [['root', 'a'], ['a', 'b']] });
  let state = passives.createState(tree, { startingPoints: 2 });
  state = passives.allocateNode(tree, state, 'a');
  state = passives.allocateNode(tree, state, 'b');
  assert.deepEqual(passives.aggregateEffects(tree, state).keystones, { mindOverMatter: true, avatarOfFire: true });
  // Keystone fora do registro (sistema que o jogo nao tem) e rejeitada.
  assert.throws(() => passives.createTree({ rootId: 'root', nodes: [
    { id: 'root', modifiers: {} }, { id: 'x', modifiers: { keystones: { conduit: true } } }
  ], connections: [['root', 'x']] }), /Unknown keystone/);
  // Valor que nao e `true` tambem e rejeitado (flag, nao numero).
  assert.throws(() => passives.createTree({ rootId: 'root', nodes: [
    { id: 'root', modifiers: {} }, { id: 'x', modifiers: { keystones: { vaalPact: 1 } } }
  ], connections: [['root', 'x']] }), /Keystone modifier must be true/);
  // Arvore sem keystone: o agregado traz o balde vazio, como as outras familias.
  const plain = passives.createTree({ rootId: 'root', nodes: [{ id: 'root', modifiers: {} }], connections: [] });
  assert.deepEqual(passives.aggregateEffects(plain, passives.createState(plain)).keystones, {});
});

test('legado: sem keystone, combatente/outcome/ailment nao ganham chave nova', () => {
  const c = fighter();
  assert.equal('keystones' in c, false);
  const hit = combat.resolveHit(c, { physical: 100 }, HIT);
  assert.equal('manaLost' in hit.outcome, false);
  assert.equal(hit.outcome.dealt, 100);
  const ailed = combat.applyAilment(c, 'burning', 4, 20);
  assert.equal('age' in ailed.ailments[0], false);
  assert.deepEqual(Object.keys(ailed.ailments[0]).sort(), ['duration', 'magnitude', 'type']);
});

test('Resolute Technique e Precise Technique: o atacante nunca crita, nem forcado', () => {
  for (const id of ['resoluteTechnique', 'preciseTechnique']) {
    const atk = fighter({ keystones: [id] });
    const rolled = combat.calculateDamage(atk, { physical: 100 }, { rolls: { critical: 0 } });
    assert.equal(rolled.critical, false, id);
    assert.equal(rolled.total, 100, id);
    const forced = combat.calculateDamage(atk, { physical: 100 }, { critical: true });
    assert.equal(forced.critical, false, id + ' forcado');
  }
  // So o Resolute Technique tem "seus golpes nao podem ser evadidos";
  // o Precise Technique e so o nunca-critar + bonus por precisao (loop).
  const rt = fighter({ keystones: ['resoluteTechnique'] });
  const hit = combat.resolveHit(fighter(), { physical: 100 }, { attacker: rt, evaded: true, blocked: false });
  assert.equal(hit.outcome.evaded, false, 'resolute anti-evasao');
  assert.equal(hit.outcome.dealt, 100);
});

test('Elemental Overload e Perfect Agony: crita, mas o bonus de critico e 1', () => {
  for (const id of ['elementalOverload', 'perfectAgony']) {
    const atk = fighter({ keystones: [id] });
    const rolled = combat.calculateDamage(atk, { fire: 100 }, { rolls: { critical: 0 } });
    assert.equal(rolled.critical, true, id);
    assert.equal(rolled.total, 100, id + ': sem o x2 do multiplicador');
  }
  // A janela do Elemental Overload (medida pelo loop) so toca elemental.
  const atk = fighter({ keystones: ['elementalOverload'] });
  const rolled = combat.calculateDamage(atk, { fire: 100, physical: 100 }, { rolls: { critical: 0.99 }, elementalMore: 0.4 });
  // (chance de critico 1 com roll 0,99: nao crita — o elementalMore nao depende do critico)
  assert.equal(rolled.components.fire, 140);
  assert.equal(rolled.components.physical, 100);
});

test('Avatar of Fire: metade de fisico/frio/raio vira fogo e o resto zera', () => {
  const atk = fighter({ keystones: ['avatarOfFire'], critical: { chance: 0, multiplier: 2 } });
  const rolled = combat.calculateDamage(atk, { physical: 100, cold: 50, chaos: 30 }, { rolls: { critical: 0.99 } });
  assert.equal(rolled.components.fire, 75);       // 50 do fisico + 25 do frio
  assert.equal(rolled.components.physical, 0);
  assert.equal(rolled.components.cold, 0);
  assert.equal(rolled.components.chaos, 0);       // caos nao converte e zera
  assert.equal(rolled.total, 75);
});

test('Bitter Frost e Voracious Flame: so o proprio elemento causa dano', () => {
  const cold = combat.calculateDamage(fighter({ keystones: ['bitterFrost'], critical: { chance: 0, multiplier: 2 } }), { cold: 80, fire: 50 }, { rolls: { critical: 0.99 } });
  assert.equal(cold.components.cold, 80);
  assert.equal(cold.components.fire, 0);
  const fire = combat.calculateDamage(fighter({ keystones: ['voraciousFlame'], critical: { chance: 0, multiplier: 2 } }), { cold: 80, fire: 50 }, { rolls: { critical: 0.99 } });
  assert.equal(fire.components.fire, 50);
  assert.equal(fire.components.cold, 0);
});

test('Chaos Inoculation: vida maxima 1 e imunidade a caos', () => {
  const c = fighter({ keystones: ['chaosInoculation'] });
  assert.equal(c.resources.life.max, 1);
  assert.equal(c.resources.life.current, 1);
  assert.equal(c.defense.resistances.chaos, 1);
  const hit = combat.resolveHit(c, { chaos: 500 }, HIT);
  assert.equal(hit.outcome.dealt, 0);
});

test('Glancing Blows: chance de bloqueio dobra e o golpe bloqueado toma 65%', () => {
  const c = fighter({ keystones: ['glancingBlows'], defense: { armor: 0, evasion: 0, resistances: { fire: 0, cold: 0, lightning: 0, chaos: 0 }, blockChance: 0.4, blockEffect: 0.5 } });
  assert.equal(c.defense.blockChance, 0.8);
  const hit = combat.resolveHit(c, { physical: 100 }, { evaded: false, blocked: true, critical: false });
  assert.equal(hit.outcome.dealt, 65);
  // Sem a keystone, o mesmo bloqueio toma 50% (blockEffect legado).
  const plain = combat.resolveHit(fighter(), { physical: 100 }, { evaded: false, blocked: true, critical: false });
  assert.equal(plain.outcome.dealt, 50);
});

test('Imbalanced Guard: armadura dobrada com teto de 50% e resistencia limitada a 50%', () => {
  const def = { armor: 100, evasion: 0, resistances: { fire: 0.75, cold: 0, lightning: 0, chaos: 0 }, blockChance: 0, blockEffect: 0.5 };
  const hit = combat.resolveHit(fighter({ keystones: ['imbalancedGuard'], defense: def }), { physical: 100, fire: 100 }, HIT);
  assert.ok(Math.abs(hit.outcome.byType.physical - 100 * (1 - 200 / 1200)) < 1e-9, 'armadura x2: 200/(200+1000)');
  assert.equal(hit.outcome.byType.fire, 50, 'resistencia de 75% limitada a 50%');
  const legacy = combat.resolveHit(fighter({ defense: def }), { physical: 100, fire: 100 }, HIT);
  assert.ok(Math.abs(legacy.outcome.byType.physical - 100 * (1 - 100 / 1100)) < 1e-9, 'legado: armadura simples, teto 90%');
  assert.equal(legacy.outcome.byType.fire, 25, 'legado: resistencia cheia');
});

test('Mind Over Matter: 40% do dano a vida sai da mana antes', () => {
  const c = fighter({ keystones: ['mindOverMatter'] });
  const hit = combat.resolveHit(c, { physical: 100 }, HIT);
  assert.equal(hit.outcome.manaLost, 40);
  assert.equal(hit.state.resources.mana.current, 60);
  assert.equal(hit.state.resources.life.current, 940);
  assert.equal(hit.outcome.dealt, 100);
  // Mana curta: cobra o que tem e o resto vai pra vida.
  const poor = fighter({ keystones: ['mindOverMatter'], resources: { life: { current: 1000, max: 1000 }, mana: { current: 10, max: 100 }, energyShield: { current: 0, max: 0 } } });
  const hit2 = combat.resolveHit(poor, { physical: 100 }, HIT);
  assert.equal(hit2.outcome.manaLost, 10);
  assert.equal(hit2.state.resources.life.current, 910);
});

test('Eldritch Battery: o escudo nao protege a vida; com Mind Over Matter, protege a mana', () => {
  const eb = fighter({ keystones: ['eldritchBattery'], resources: { life: { current: 1000, max: 1000 }, mana: { current: 100, max: 100 }, energyShield: { current: 40, max: 40 } } });
  const hit = combat.resolveHit(eb, { physical: 100 }, HIT);
  assert.equal(hit.state.resources.energyShield.current, 40, 'escudo intacto');
  assert.equal(hit.state.resources.life.current, 900, 'vida toma tudo');
  const both = fighter({ keystones: ['eldritchBattery', 'mindOverMatter'], resources: { life: { current: 1000, max: 1000 }, mana: { current: 100, max: 100 }, energyShield: { current: 40, max: 40 } } });
  const hit2 = combat.resolveHit(both, { physical: 100 }, HIT);
  assert.equal(hit2.state.resources.energyShield.current, 0, 'escudo absorve a fatia de 40 da mana');
  assert.equal(hit2.state.resources.mana.current, 100, 'mana intacta');
  assert.equal(hit2.state.resources.life.current, 940);
  assert.equal('manaLost' in hit2.outcome, false, 'nada saiu da mana');
});

test('Unwavering Stance: o defensor nunca evade', () => {
  const c = fighter({ keystones: ['unwaveringStance'] });
  const hit = combat.resolveHit(c, { physical: 100 }, { evaded: true, blocked: false, critical: false });
  assert.equal(hit.outcome.evaded, false);
  assert.equal(hit.outcome.dealt, 100);
});

test('Lethe Shade: o DoT cai pela metade no primeiro segundo do ailment', () => {
  let c = fighter({ keystones: ['letheShade'] });
  c = combat.applyAilment(c, 'burning', 4, 20);
  assert.equal(c.ailments[0].age, 0, 'ailment nasce com idade so com a keystone');
  const t1 = combat.tickCombatant(c, 1);
  assert.equal(t1.resources.life.current, 990, 'graca: 20 x 0,5');
  const t2 = combat.tickCombatant(t1, 1);
  assert.equal(t2.resources.life.current, 970, 'idade >= 1: DoT cheio');
});

test('empilhamento de DoT (mecanismo do Crimson Dance/Voracious Flame): soma com teto por instância', () => {
  let c = fighter();
  for (let i = 0; i < 3; i++) c = combat.applyAilment(c, 'bleeding', 4, 10, undefined, { stackLimit: 8 });
  assert.equal(c.ailments.length, 1, 'segue um ailment por tipo');
  assert.equal(c.ailments[0].magnitude, 30);
  for (let i = 0; i < 10; i++) c = combat.applyAilment(c, 'bleeding', 4, 10, undefined, { stackLimit: 8 });
  assert.equal(c.ailments[0].magnitude, 80, 'teto de 8 instancias');
  // Sem stackLimit, a fusao legada pelo maximo segue valendo.
  let plain = fighter();
  plain = combat.applyAilment(plain, 'bleeding', 4, 10);
  plain = combat.applyAilment(plain, 'bleeding', 4, 10);
  assert.equal(plain.ailments[0].magnitude, 10);
});

test('fatores de golpe do loop: takenFactor (Wind Dancer) e dotFactor (Lethe Shade)', () => {
  const hit = combat.resolveHit(fighter(), { physical: 100 }, { ...HIT, takenFactor: 0.8 });
  assert.equal(hit.outcome.dealt, 80);
  const dot = combat.resolveHit(fighter(), { fire: 100 }, { ...HIT, damageOverTime: true, dotFactor: 0.5 });
  assert.equal(dot.outcome.dealt, 50);
  const dotSemFator = combat.resolveHit(fighter(), { fire: 100 }, { ...HIT, damageOverTime: true, takenFactor: 0.8 });
  assert.equal(dotSemFator.outcome.dealt, 100, 'takenFactor nao toca DoT');
});
