(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ValeGemSystems = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Gem system, step 1: the five current supports of the Ciclone sword as data.
  //
  // Today the game hardcodes these effects by array index in index.html:
  //   stats()      area  = sword && gems[0] ? 1.25 : 1
  //                rate  = (sword && gems[1] ? 1.3 : 1) * ...
  //                dmg   = dmg * (sword && gems[2] ? 1.4 : 1) * ...
  //   swing()      hits  = gems[3] ? 2 : 1, per-hit factor gems[3] ? 0.65 : 1
  //   worldOnKill() heal = gems[4] ? +3 (NOT gated by the sword)
  //
  // This module reproduces those exact numbers from a catalog + resolution so
  // the behavior can be pinned by tests before any wiring changes. Resolution
  // follows the dossier's group rule for the one group that exists today (the
  // sword's fixed linked group): every active support is linked to the skill.
  // Supports use the same increased-then-more convention as passive-systems:
  // `*Increased` modifiers are summed and applied once; `*More` factors are
  // applied afterwards, one by one.
  const SKILL_DEF = Object.freeze({
    id: 'ciclone',
    kind: 'skill',
    base: Object.freeze({ area: 1, rate: 1, damage: 1, hits: 1, perHitFactor: 1, onKillHeal: 0 })
  });

  // Order matters: SUPPORT_DEFS[i] is the support the legacy save stores as
  // gems[i] (the fixed sword row drawn by the Gemas tab).
  const SUPPORT_DEFS = Object.freeze([
    Object.freeze({ id: 'area-ampliada', kind: 'support', label: 'Área +25%', modifiers: Object.freeze({ areaIncreased: 0.25 }) }),
    Object.freeze({ id: 'ritmo-acelerado', kind: 'support', label: 'Velocidade +30%', modifiers: Object.freeze({ rateIncreased: 0.30 }) }),
    Object.freeze({ id: 'dano-ampliado', kind: 'support', label: 'Dano +40%', modifiers: Object.freeze({ damageIncreased: 0.40 }) }),
    Object.freeze({ id: 'golpe-duplo', kind: 'support', label: 'Golpe duplo ×65%', modifiers: Object.freeze({ hits: 2, perHitMore: 0.65 }) }),
    Object.freeze({ id: 'cura-por-abate', kind: 'support', label: 'Cura +3 PV por abate', modifiers: Object.freeze({ onKillHeal: 3 }) })
  ]);

  const byId = new Map(SUPPORT_DEFS.map(def => [def.id, def]));

  const deepFreeze = value => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      for (const key of Object.keys(value)) deepFreeze(value[key]);
      Object.freeze(value);
    }
    return value;
  };

  function getSkillDef() {
    return SKILL_DEF;
  }

  function listSupports() {
    return SUPPORT_DEFS;
  }

  function getSupportDef(supportId) {
    const def = byId.get(supportId);
    if (!def) throw new TypeError('Unknown support gem id: ' + String(supportId));
    return def;
  }

  // Legacy adapter: the current save/UI model is a boolean array of 5 toggles.
  // Returns the active support ids, in socket order.
  function legacyActive(legacyGems) {
    if (!Array.isArray(legacyGems) || legacyGems.length !== SUPPORT_DEFS.length ||
        !legacyGems.every(v => typeof v === 'boolean')) {
      throw new TypeError('Legacy gems must be an array of 5 booleans');
    }
    return SUPPORT_DEFS.filter((def, i) => legacyGems[i]).map(def => def.id);
  }

  // Resolve the Ciclone from its base params plus the active supports of the
  // sword's linked group.
  //
  // input: { swordEquipped: boolean, activeSupportIds?: string[], legacyGems?: boolean[5] }
  //
  // Sword gating mirrors index.html exactly: area/rate/damage only apply with
  // the sword equipped (stats()); the on-kill heal is NOT sword-gated
  // (worldOnKill()); hits/perHitFactor describe the swing the sword performs
  // (swing() itself no-ops without a sword, at the call site).
  function resolveSkill(input) {
    const src = input && typeof input === 'object' ? input : {};
    const ids = src.activeSupportIds !== undefined ? src.activeSupportIds : legacyActive(src.legacyGems);
    if (!Array.isArray(ids)) throw new TypeError('activeSupportIds must be an array of support gem ids');
    const active = ids.map(getSupportDef);
    const sword = !!src.swordEquipped;
    const base = SKILL_DEF.base;
    let areaIncreased = 0, rateIncreased = 0, damageIncreased = 0, onKillHeal = 0;
    let hits = base.hits;
    const moreFactors = [];
    for (const def of active) {
      const m = def.modifiers;
      if (m.areaIncreased) areaIncreased += m.areaIncreased;
      if (m.rateIncreased) rateIncreased += m.rateIncreased;
      if (m.damageIncreased) damageIncreased += m.damageIncreased;
      if (m.onKillHeal) onKillHeal += m.onKillHeal;
      if (m.hits) hits = Math.max(hits, m.hits);
      if (m.perHitMore !== undefined) moreFactors.push(m.perHitMore);
    }
    let perHitFactor = base.perHitFactor;
    for (const factor of moreFactors) perHitFactor *= factor;
    return deepFreeze({
      skillId: SKILL_DEF.id,
      area: sword ? base.area * (1 + areaIncreased) : base.area,
      rate: sword ? base.rate * (1 + rateIncreased) : base.rate,
      damage: sword ? base.damage * (1 + damageIncreased) : base.damage,
      hits,
      perHitFactor,
      onKillHeal: base.onKillHeal + onKillHeal,
      activeSupports: Object.freeze(active.map(def => def.id))
    });
  }

  return Object.freeze({
    SKILL_DEF,
    SUPPORT_DEFS,
    getSkillDef,
    listSupports,
    getSupportDef,
    legacyActive,
    resolveSkill
  });
});
