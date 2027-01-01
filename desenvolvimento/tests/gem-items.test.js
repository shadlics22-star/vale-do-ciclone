'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const gemItems = require('../gem-items.js');
const gemSystems = require('../gem-systems.js');

const close = (actual, expected, label) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, label + ': expected ' + expected + ', got ' + actual);

test('catalog: Ciclone is an active, the five legacy sword gems are supports, all names original', () => {
  // [catalogo-v1] Ajuste minimo documentado no DEVLOG: a especificacao
  // aprovada pelo dono em 31/12/2026 expandiu o catalogo de 3 para 24
  // ativas; as tres originais seguem fixadas como o PREFIXO da lista, na
  // mesma ordem, e o total aprovado entra na assercao.
  assert.deepEqual(gemItems.listActives().map(d => d.id).slice(0, 3),
    ['ciclone', 'flecha-do-vendaval', 'labareda-da-cratera']);
  assert.equal(gemItems.listActives().length, 24, 'Catalogo de Gemas v1: 24 ativas (8 por cor)');
  const supportIds = gemItems.listSupports().map(d => d.id);
  for (const legacy of ['area-ampliada', 'ritmo-acelerado', 'dano-ampliado', 'golpe-duplo', 'cura-por-abate']) {
    assert.ok(supportIds.includes(legacy), legacy + ' carried over from gem-systems');
  }
  assert.ok(supportIds.length >= 6 + 2, 'at least 6 NEW-era supports plus the legacy five minus overlap: got ' + supportIds.length);
  assert.ok(Object.isFrozen(gemItems.listGems()));
});

test('catalog: every gem has a classic color tied to its dominant attribute', () => {
  const attr = { red: 'strength', green: 'dexterity', blue: 'intelligence' };
  for (const def of gemItems.listGems()) {
    assert.ok(['red', 'green', 'blue'].includes(def.color), def.id + ' color ' + def.color);
    assert.equal(gemItems.GEM_COLORS[def.color].attribute, attr[def.color]);
  }
  assert.equal(gemItems.getGemDef('ciclone').color, 'red', 'Ciclone is FOR/red');
  assert.equal(gemItems.getGemDef('flecha-do-vendaval').color, 'green', 'projectile is DES/green');
  assert.equal(gemItems.getGemDef('labareda-da-cratera').color, 'blue', 'spell is INT/blue');
});

test('catalog: supports carry a PoE-style mana cost multiplier inside 100-150%', () => {
  for (const def of gemItems.listSupports()) {
    assert.ok(def.manaMultiplier >= 1.0 && def.manaMultiplier <= 1.5,
      def.id + ' multiplier ' + def.manaMultiplier);
  }
});

test('catalog: tag restrictions are data (projectile-only, spell-only, melee-free)', () => {
  assert.deepEqual(gemItems.getGemDef('perfuracao').restrictions.requiresTags, ['projetil']);
  assert.deepEqual(gemItems.getGemDef('eco-de-feitico').restrictions.requiresTags, ['feitico']);
  assert.equal(gemItems.getGemDef('dano-ampliado').restrictions, null);
  const ciclone = gemItems.getGemDef('ciclone');
  const flecha = gemItems.getGemDef('flecha-do-vendaval');
  const labareda = gemItems.getGemDef('labareda-da-cratera');
  assert.equal(gemItems.supportAppliesTo(gemItems.getGemDef('perfuracao'), flecha), true);
  assert.equal(gemItems.supportAppliesTo(gemItems.getGemDef('perfuracao'), ciclone), false, 'pierce does not apply to a melee skill');
  assert.equal(gemItems.supportAppliesTo(gemItems.getGemDef('eco-de-feitico'), labareda), true);
  assert.equal(gemItems.supportAppliesTo(gemItems.getGemDef('eco-de-feitico'), ciclone), false, 'spell echo does not apply to a melee skill');
  assert.equal(gemItems.supportAppliesTo(gemItems.getGemDef('dano-ampliado'), ciclone), true);
});

test('legacy equivalence: level-1 quality-0 modifiers match gem-systems exactly', () => {
  for (const def of gemSystems.listSupports()) {
    const inst = gemItems.createGemInstance(def.id, { uid: 't-' + def.id });
    assert.deepEqual(gemItems.effectiveModifiers(inst), def.modifiers, def.id + ' level-1 modifiers');
  }
  assert.deepEqual(gemItems.getGemDef('ciclone').base, gemSystems.getSkillDef().base);
});

test('instance: defaults are level 1, xp 0, quality 0 and the instance is frozen', () => {
  const gem = gemItems.createGemInstance('ciclone', { uid: 'g1' });
  assert.deepEqual({ ...gem }, { uid: 'g1', defId: 'ciclone', kind: 'active', color: 'red', level: 1, xp: 0, quality: 0 });
  assert.ok(Object.isFrozen(gem));
  assert.throws(() => gemItems.createGemInstance('meteoro'), { name: 'TypeError', message: 'Unknown gem id: meteoro' });
  assert.throws(() => gemItems.createGemInstance('ciclone', { level: 21 }), { name: 'RangeError', message: /level out of range/ });
  assert.throws(() => gemItems.createGemInstance('ciclone', { quality: 21 }), { name: 'RangeError', message: /quality out of range/ });
});

test('xp share: a socketed gem receives exactly 10% of the character xp gain (floored)', () => {
  assert.equal(gemItems.socketedXpShare(1000), 100);
  assert.equal(gemItems.socketedXpShare(95), 9);
  assert.equal(gemItems.socketedXpShare(9), 0);
  assert.equal(gemItems.SOCKETED_XP_SHARE, 0.10);
  assert.throws(() => gemItems.socketedXpShare(-1), { name: 'RangeError' });
});

test('xp gain: accumulates inside the level, levels up with leftover carried over', () => {
  const need1 = gemItems.xpForNextLevel(1);
  assert.equal(need1, 80);
  let gem = gemItems.createGemInstance('ciclone', { uid: 'gx' });
  let r = gemItems.gainGemXp(gem, 30);
  assert.equal(r.gem.level, 1); assert.equal(r.gem.xp, 30); assert.equal(r.toLevel, 1);
  r = gemItems.gainGemXp(r.gem, need1 - 30 + 5);
  assert.equal(r.fromLevel, 1); assert.equal(r.toLevel, 2); assert.equal(r.gem.xp, 5);
  assert.equal(gem.level, 1, 'original instance untouched (pure gain)');
  // multi-level jump in a single gain
  const big = gemItems.gainGemXp(gem, gemItems.xpForNextLevel(1) + gemItems.xpForNextLevel(2));
  assert.equal(big.toLevel, 3); assert.equal(big.gem.xp, 0);
});

test('xp gain: level 20 is the hard cap — no more xp, no level 21', () => {
  assert.equal(gemItems.GEM_MAX_LEVEL, 20);
  const maxed = gemItems.createGemInstance('ciclone', { uid: 'gm', level: 20 });
  const r = gemItems.gainGemXp(maxed, 100000);
  assert.equal(r.gem.level, 20); assert.equal(r.gem.xp, 0);
  assert.throws(() => gemItems.xpForNextLevel(20), { name: 'RangeError', message: /No next level/ });
  // a gain that crosses into 20 discards the overflow
  const almost = gemItems.createGemInstance('ciclone', { uid: 'ga', level: 19 });
  const r2 = gemItems.gainGemXp(almost, gemItems.xpForNextLevel(19) + 5000);
  assert.equal(r2.gem.level, 20); assert.equal(r2.gem.xp, 0);
});

test('quality: clamps at 20 and scales only the *Increased modifiers', () => {
  assert.equal(gemItems.GEM_MAX_QUALITY, 20);
  let gem = gemItems.createGemInstance('dano-ampliado', { uid: 'gq' });
  gem = gemItems.addGemQuality(gem, 25);
  assert.equal(gem.quality, 20, 'quality capped at 20');
  const mods = gemItems.effectiveModifiers(gem);
  close(mods.damageIncreased, 0.40 * 1.20, 'quality 20 = +20% relative on the increased value');
  const golpe = gemItems.addGemQuality(gemItems.createGemInstance('golpe-duplo', { uid: 'gq2' }), 20);
  assert.deepEqual(gemItems.effectiveModifiers(golpe), { hits: 2, perHitMore: 0.65 }, 'hits/perHitMore do not scale with quality');
});

test('level scaling: *Increased grows by perLevel per level above 1', () => {
  const gem = gemItems.createGemInstance('dano-ampliado', { uid: 'gl', level: 11 });
  close(gemItems.effectiveModifiers(gem).damageIncreased, 0.40 * (1 + 0.02 * 10), 'level 11 = 0.40 * 1.20');
  const cura = gemItems.createGemInstance('cura-por-abate', { uid: 'gl2', level: 20 });
  assert.deepEqual(gemItems.effectiveModifiers(cura), { onKillHeal: 3 }, 'onKillHeal never scales');
});
