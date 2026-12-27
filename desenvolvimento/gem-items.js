(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ValeGemItems = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Gem ITEMS, Fase 6A: gems as inventory items, mirroring the CLASSIC
  // Path of Exile 1 mechanics (Vini's decision, 27/12/2026) with every gem
  // NAME original to Vale do Ciclone — no GGG gem/skill names are reused.
  //
  // A gem definition has: id, name, kind ('active' | 'support'), color
  // ('red' = FOR, 'green' = DES, 'blue' = INT). An INSTANCE of a gem carries
  // level (1-20), its own xp and quality (0-20), exactly like PoE: while
  // SOCKETED, a gem gains xp equal to 10% of the xp the character gains.
  //
  // The five supports that already exist in gem-systems.js (the Ciclone
  // sword's fixed row) enter this catalog as support ITEMS with the same
  // level-1 modifier numbers — tests/gem-items.test.js pins the equivalence
  // against gem-systems.resolveSkill so the two catalogs cannot drift.
  // The Ciclone itself is the catalog's first active gem; two more original
  // actives (a projectile and a spell) exist so support tag restrictions
  // (projectile-only, spell-only) are real, testable rules.
  //
  // Level scaling (our simplification, documented): a support's *Increased
  // modifiers grow by `perLevel` (fraction) per level above 1, and quality
  // adds +1% relative effectiveness per point on those same *Increased
  // modifiers. hits / perHitMore / onKillHeal never scale. Active gems keep
  // their base numbers at every level in this phase (per-skill quality
  // effects are Fase 6B design space).
  //
  // This module is pure data + pure functions: instances are immutable,
  // every gain returns a new instance. Socketing rules live in
  // socket-systems.js.

  const GEM_MAX_LEVEL = 20;
  const GEM_MAX_QUALITY = 20;
  const SOCKETED_XP_SHARE = 0.10;

  const GEM_COLORS = Object.freeze({
    red: Object.freeze({ id: 'red', label: 'Vermelha', attribute: 'strength', attributeLabel: 'FOR' }),
    green: Object.freeze({ id: 'green', label: 'Verde', attribute: 'dexterity', attributeLabel: 'DES' }),
    blue: Object.freeze({ id: 'blue', label: 'Azul', attribute: 'intelligence', attributeLabel: 'INT' })
  });

  const BASE_STATS = Object.freeze({ area: 1, rate: 1, damage: 1, hits: 1, perHitFactor: 1, onKillHeal: 0 });

  const ACTIVE_DEFS = Object.freeze([
    Object.freeze({
      id: 'ciclone', kind: 'active', name: 'Ciclone', color: 'red',
      tags: Object.freeze(['corpo-a-corpo', 'area']),
      manaCost: 8,
      base: BASE_STATS // identical to gem-systems SKILL_DEF.base, pinned by test
    }),
    Object.freeze({
      id: 'flecha-do-vendaval', kind: 'active', name: 'Flecha do Vendaval', color: 'green',
      tags: Object.freeze(['projetil', 'ataque']),
      manaCost: 6,
      base: BASE_STATS
    }),
    Object.freeze({
      id: 'labareda-da-cratera', kind: 'active', name: 'Labareda da Cratera', color: 'blue',
      tags: Object.freeze(['feitico', 'fogo', 'area']),
      manaCost: 10,
      base: BASE_STATS
    })
  ]);

  // modifiers follow the gem-systems convention: *Increased are summed and
  // applied once; *More factors multiply afterwards; hits takes the max;
  // onKillHeal sums. manaMultiplier is the PoE cost multiplier (100-150%).
  const SUPPORT_DEFS = Object.freeze([
    // The five legacy sword supports (same level-1 numbers as gem-systems).
    Object.freeze({ id: 'area-ampliada', kind: 'support', name: 'Área Ampliada', color: 'blue', manaMultiplier: 1.10, perLevel: 0.02, restrictions: null, modifiers: Object.freeze({ areaIncreased: 0.25 }) }),
    Object.freeze({ id: 'ritmo-acelerado', kind: 'support', name: 'Ritmo Acelerado', color: 'green', manaMultiplier: 1.10, perLevel: 0.02, restrictions: null, modifiers: Object.freeze({ rateIncreased: 0.30 }) }),
    Object.freeze({ id: 'dano-ampliado', kind: 'support', name: 'Dano Ampliado', color: 'red', manaMultiplier: 1.20, perLevel: 0.02, restrictions: null, modifiers: Object.freeze({ damageIncreased: 0.40 }) }),
    Object.freeze({ id: 'golpe-duplo', kind: 'support', name: 'Golpe Duplo', color: 'green', manaMultiplier: 1.30, perLevel: 0, restrictions: null, modifiers: Object.freeze({ hits: 2, perHitMore: 0.65 }) }),
    Object.freeze({ id: 'cura-por-abate', kind: 'support', name: 'Cura por Abate', color: 'red', manaMultiplier: 1.00, perLevel: 0, restrictions: null, modifiers: Object.freeze({ onKillHeal: 3 }) }),
    // New supports for the classic socket system (original names).
    Object.freeze({ id: 'perfuracao', kind: 'support', name: 'Perfuração', color: 'green', manaMultiplier: 1.20, perLevel: 0.02, restrictions: Object.freeze({ requiresTags: Object.freeze(['projetil']) }), modifiers: Object.freeze({ damageIncreased: 0.30 }) }),
    Object.freeze({ id: 'eco-de-feitico', kind: 'support', name: 'Eco de Feitiço', color: 'blue', manaMultiplier: 1.30, perLevel: 0, restrictions: Object.freeze({ requiresTags: Object.freeze(['feitico']) }), modifiers: Object.freeze({ hits: 2, perHitMore: 0.70 }) }),
    Object.freeze({ id: 'brasa-da-cratera', kind: 'support', name: 'Brasa da Cratera', color: 'red', manaMultiplier: 1.25, perLevel: 0.02, restrictions: null, modifiers: Object.freeze({ damageIncreased: 0.35 }) })
  ]);

  const defsById = new Map();
  for (const def of ACTIVE_DEFS) defsById.set(def.id, def);
  for (const def of SUPPORT_DEFS) defsById.set(def.id, def);

  const deepFreeze = value => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      for (const key of Object.keys(value)) deepFreeze(value[key]);
      Object.freeze(value);
    }
    return value;
  };

  function getGemDef(defId) {
    const def = defsById.get(defId);
    if (!def) throw new TypeError('Unknown gem id: ' + String(defId));
    return def;
  }

  function listActives() { return ACTIVE_DEFS; }
  function listSupports() { return SUPPORT_DEFS; }
  function listGems() { return Object.freeze([...ACTIVE_DEFS, ...SUPPORT_DEFS]); }

  // Xp needed to go from `level` to `level + 1` (levels 1..19). Our curve:
  // round(80 * level^1.6) — 80 at level 1, ~1.9k at level 19.
  function xpForNextLevel(level) {
    if (!Number.isInteger(level) || level < 1 || level >= GEM_MAX_LEVEL) {
      throw new RangeError('No next level from gem level: ' + String(level));
    }
    return Math.round(80 * Math.pow(level, 1.6));
  }

  let uidSeq = 0;

  // Create an immutable gem instance. Options: { uid, level = 1, xp = 0,
  // quality = 0 }. xp is the progress INSIDE the current level.
  function createGemInstance(defId, options) {
    const def = getGemDef(defId);
    const opts = options && typeof options === 'object' ? options : {};
    const level = opts.level === undefined ? 1 : opts.level;
    const xp = opts.xp === undefined ? 0 : opts.xp;
    const quality = opts.quality === undefined ? 0 : opts.quality;
    if (!Number.isInteger(level) || level < 1 || level > GEM_MAX_LEVEL) {
      throw new RangeError('Gem level out of range 1-' + GEM_MAX_LEVEL + ': ' + String(level));
    }
    if (!Number.isFinite(xp) || xp < 0) throw new RangeError('Gem xp must be a finite number >= 0: ' + String(xp));
    if (level < GEM_MAX_LEVEL && xp >= xpForNextLevel(level)) {
      throw new RangeError('Gem xp ' + String(xp) + ' already reaches level ' + (level + 1));
    }
    if (!Number.isInteger(quality) || quality < 0 || quality > GEM_MAX_QUALITY) {
      throw new RangeError('Gem quality out of range 0-' + GEM_MAX_QUALITY + ': ' + String(quality));
    }
    const uid = opts.uid === undefined ? 'gem-' + (++uidSeq) : opts.uid;
    if (typeof uid !== 'string' || !uid) throw new TypeError('Gem uid must be a non-empty string');
    return deepFreeze({ uid, defId: def.id, kind: def.kind, color: def.color, level, xp, quality });
  }

  // The share of a character xp gain that a SOCKETED gem receives (PoE: 10%).
  function socketedXpShare(characterXpGain) {
    if (!Number.isFinite(characterXpGain) || characterXpGain < 0) {
      throw new RangeError('Character xp gain must be a finite number >= 0: ' + String(characterXpGain));
    }
    return Math.floor(characterXpGain * SOCKETED_XP_SHARE);
  }

  // Pure gain: returns { gem, fromLevel, toLevel } with a NEW instance.
  // A level-20 gem gains nothing (xp stays 0). Leftover xp carries over
  // across multiple level-ups inside a single gain.
  function gainGemXp(instance, amount) {
    if (!instance || typeof instance !== 'object') throw new TypeError('Gem instance required');
    if (!Number.isFinite(amount) || amount < 0) throw new RangeError('Gem xp gain must be a finite number >= 0: ' + String(amount));
    const fromLevel = instance.level;
    if (fromLevel >= GEM_MAX_LEVEL || amount === 0) {
      return deepFreeze({ gem: instance, fromLevel, toLevel: fromLevel });
    }
    let level = fromLevel;
    let xp = instance.xp + Math.floor(amount);
    while (level < GEM_MAX_LEVEL && xp >= xpForNextLevel(level)) {
      xp -= xpForNextLevel(level);
      level += 1;
    }
    if (level >= GEM_MAX_LEVEL) xp = 0;
    const gem = deepFreeze({ ...instance, level, xp });
    return deepFreeze({ gem, fromLevel, toLevel: level });
  }

  // Quality is clamped to 0..20 (PoE cap), never an error on overflow.
  function addGemQuality(instance, delta) {
    if (!instance || typeof instance !== 'object') throw new TypeError('Gem instance required');
    if (!Number.isFinite(delta)) throw new RangeError('Quality delta must be finite: ' + String(delta));
    const quality = Math.max(0, Math.min(GEM_MAX_QUALITY, instance.quality + Math.trunc(delta)));
    return deepFreeze({ ...instance, quality });
  }

  // A support applies to an active when every required tag is present on the
  // active's tag list. Unrestricted supports apply to every active.
  function supportAppliesTo(supportDef, activeDef) {
    if (!supportDef || supportDef.kind !== 'support') throw new TypeError('Support def required');
    if (!activeDef || activeDef.kind !== 'active') throw new TypeError('Active def required');
    const required = supportDef.restrictions && supportDef.restrictions.requiresTags;
    if (!required || !required.length) return true;
    const tags = new Set(activeDef.tags || []);
    return required.every(tag => tags.has(tag));
  }

  // Modifiers of a support instance at its level/quality (see header):
  // *Increased scale with level and quality; the rest is level-invariant.
  function effectiveModifiers(instance) {
    const def = getGemDef(instance && instance.defId);
    if (def.kind !== 'support') throw new TypeError('Not a support gem: ' + String(instance && instance.defId));
    const levelFactor = 1 + (def.perLevel || 0) * (instance.level - 1);
    const qualityFactor = 1 + 0.01 * instance.quality;
    const out = {};
    for (const [key, value] of Object.entries(def.modifiers)) {
      out[key] = key.endsWith('Increased') ? value * levelFactor * qualityFactor : value;
    }
    return deepFreeze(out);
  }

  return Object.freeze({
    GEM_MAX_LEVEL,
    GEM_MAX_QUALITY,
    SOCKETED_XP_SHARE,
    GEM_COLORS,
    ACTIVE_DEFS,
    SUPPORT_DEFS,
    getGemDef,
    listActives,
    listSupports,
    listGems,
    xpForNextLevel,
    createGemInstance,
    socketedXpShare,
    gainGemXp,
    addGemQuality,
    supportAppliesTo,
    effectiveModifiers
  });
});
