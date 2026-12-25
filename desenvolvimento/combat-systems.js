(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ValeCombatSystems = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Pure, deterministic combat helpers. Rates are per second; chances/resists are fractions.
  const ELEMENTS = Object.freeze(['physical', 'fire', 'cold', 'lightning', 'chaos']);
  const AILMENTS = Object.freeze(['burning', 'poisoned', 'bleeding', 'chilled', 'shocked', 'weakened']);
  const CHARGE_TYPES = Object.freeze(['power', 'frenzy', 'endurance']);
  const DOT_ELEMENT = Object.freeze({ burning: 'fire', poisoned: 'chaos', bleeding: 'physical' });
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const MAX_MAGNITUDE = 1e9;
  const finite = (v, fallback) => typeof v === 'number' && Number.isFinite(v) ? clamp(v, -MAX_MAGNITUDE, MAX_MAGNITUDE) : fallback;
  const nonNegative = (v, fallback) => Math.max(0, finite(v, fallback));
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const record = v => isRecord(v) ? v : {};

  function createCombatant(input) {
    const src = record(input), attrs = record(src.attributes), res = record(src.resources);
    const strength = nonNegative(attrs.strength, 10);
    const dexterity = nonNegative(attrs.dexterity, 10);
    const intelligence = nonNegative(attrs.intelligence, 10);
    const resource = (key, derivedMax, startFull) => {
      const raw = record(res[key]);
      const max = nonNegative(own(raw, 'max') ? raw.max : derivedMax, derivedMax);
      const current = clamp(finite(raw.current, startFull ? max : 0), 0, max);
      return { current, max };
    };
    const defense = record(src.defense), resist = record(defense.resistances);
    const damage = record(src.damage), crit = record(src.critical), regen = record(src.regeneration);
    // Ailments are unique per type; bound hostile/malformed serialized arrays before normalization.
    const rawAilments = Array.isArray(src.ailments) ? src.ailments.slice(0, 64) : [];
    const ailmentByType = new Map();
    for (const a of rawAilments) {
      if (!isRecord(a) || !AILMENTS.includes(a.type) || finite(a.duration, 0) <= 0) continue;
      const entry = { type: a.type, duration: nonNegative(a.duration, 0), magnitude: nonNegative(a.magnitude, 0) };
      const old = ailmentByType.get(a.type);
      if (!old) ailmentByType.set(a.type, entry);
      else {
        old.duration = Math.max(old.duration, entry.duration);
        old.magnitude = Math.max(old.magnitude, entry.magnitude);
      }
    }
    const ailments = Array.from(ailmentByType.values());
    const rawCharges = record(src.charges), chargeLimits = record(src.chargeLimits);
    const charges = {}, limits = {};
    for (const type of CHARGE_TYPES) {
      limits[type] = Math.floor(nonNegative(chargeLimits[type], 3));
      charges[type] = Math.floor(clamp(nonNegative(rawCharges[type], 0), 0, limits[type]));
    }
    const r = {};
    for (const el of ['fire', 'cold', 'lightning', 'chaos']) r[el] = clamp(finite(resist[el], 0), -1, 0.75);
    return {
      attributes: { strength, dexterity, intelligence },
      resources: {
        life: resource('life', 50 + strength * 2, true),
        mana: resource('mana', 30 + intelligence * 2, true),
        energyShield: resource('energyShield', intelligence * 0.5, true)
      },
      defense: {
        armor: nonNegative(defense.armor, 0),
        evasion: nonNegative(defense.evasion, dexterity * 2),
        resistances: r,
        blockChance: clamp(finite(defense.blockChance, 0), 0, 1),
        blockEffect: clamp(finite(defense.blockEffect, 0.5), 0, 1)
      },
      damage: Object.fromEntries(ELEMENTS.map(el => [el, nonNegative(damage[el], 0)])),
      critical: {
        chance: clamp(finite(crit.chance, 0.05), 0, 1),
        multiplier: Math.max(1, finite(crit.multiplier, 1.5))
      },
      regeneration: {
        life: nonNegative(regen.life, 0), mana: nonNegative(regen.mana, 0),
        energyShield: nonNegative(regen.energyShield, 0)
      },
      ailments,
      charges,
      chargeLimits: limits
    };
  }

  function withResources(combatant, updates) {
    const next = { ...combatant, resources: { ...combatant.resources } };
    for (const key of ['life', 'mana', 'energyShield']) {
      if (updates[key]) next.resources[key] = { ...updates[key] };
    }
    return next;
  }

  function getAilmentModifiers(combatant) {
    const types = new Set((combatant.ailments || []).map(a => a.type));
    return {
      actionSpeedMultiplier: types.has('chilled') ? 0.7 : 1,
      damageTakenMultiplier: types.has('shocked') ? 1.2 : 1,
      damageDealtMultiplier: types.has('weakened') ? 0.8 : 1
    };
  }

  function chargeBonuses(combatant) {
    const c = combatant.charges || {};
    return {
      criticalChance: Math.min(1, nonNegative(combatant.critical && combatant.critical.chance, 0.05) + nonNegative(c.power, 0) * 0.05),
      damageMultiplier: 1 + nonNegative(c.frenzy, 0) * 0.04,
      damageTakenMultiplier: Math.max(0.2, 1 - nonNegative(c.endurance, 0) * 0.04)
    };
  }

  function calculateDamage(attacker, baseDamage, options) {
    const a = createCombatant(attacker), opts = record(options);
    const base = baseDamage === undefined ? a.damage : typeof baseDamage === 'number' ? { physical: baseDamage } : record(baseDamage);
    const rolls = record(opts.rolls), modifiers = getAilmentModifiers(a), charges = chargeBonuses(a);
    const chance = charges.criticalChance;
    const isCritical = typeof opts.critical === 'boolean' ? opts.critical : clamp(finite(rolls.critical, 1), 0, 1) < chance;
    const multiplier = nonNegative(opts.damageMultiplier, 1) * modifiers.damageDealtMultiplier * charges.damageMultiplier * (isCritical ? a.critical.multiplier + a.charges.power * 0.1 : 1);
    const components = {};
    for (const el of ELEMENTS) components[el] = Math.max(0, finite(base[el], 0)) * multiplier;
    return { components, total: ELEMENTS.reduce((sum, el) => sum + components[el], 0), critical: isCritical, criticalChance: chance, multiplier };
  }

  function applyAilment(combatant, type, duration, magnitude) {
    if (!AILMENTS.includes(type)) throw new TypeError('Unknown ailment: ' + type);
    const state = createCombatant(combatant), d = nonNegative(duration, 0), m = nonNegative(magnitude, 0);
    if (d === 0) return state;
    const ailments = state.ailments.filter(a => a.type !== type);
    const old = state.ailments.find(a => a.type === type);
    ailments.push({ type, duration: Math.max(d, old ? old.duration : 0), magnitude: Math.max(m, old ? old.magnitude : 0) });
    return { ...state, ailments };
  }

  function removeAilment(combatant, type) {
    const state = createCombatant(combatant);
    return { ...state, ailments: state.ailments.filter(a => a.type !== type) };
  }

  function addCharge(combatant, type, amount) {
    if (!CHARGE_TYPES.includes(type)) throw new TypeError('Unknown charge: ' + type);
    const state = createCombatant(combatant), n = Math.max(0, Math.floor(nonNegative(amount, 1)));
    return { ...state, charges: { ...state.charges, [type]: Math.min(state.chargeLimits[type], state.charges[type] + n) } };
  }

  function consumeCharge(combatant, type, amount) {
    if (!CHARGE_TYPES.includes(type)) throw new TypeError('Unknown charge: ' + type);
    const state = createCombatant(combatant), n = Math.max(0, Math.floor(nonNegative(amount, 1)));
    return { ...state, charges: { ...state.charges, [type]: Math.max(0, state.charges[type] - n) } };
  }

  function incomingDamage(target, raw, attacker, options) {
    const state = target, hit = record(raw), opts = record(options), rolls = record(opts.rolls);
    const defense = state.defense, attackerState = attacker ? createCombatant(attacker) : null;
    const wasEvaded = opts.evaded === true || (opts.evaded !== false && clamp(finite(rolls.evasion, 1), 0, 1) < defense.evasion / (defense.evasion + 100));
    if (wasEvaded) return { state, outcome: { evaded: true, blocked: false, critical: false, input: 0, lifeLost: 0, energyShieldLost: 0, dealt: 0, byType: Object.fromEntries(ELEMENTS.map(el => [el, 0])) } };

    const critical = opts.critical === true || (opts.critical !== false && attackerState && clamp(finite(rolls.critical, 1), 0, 1) < chargeBonuses(attackerState).criticalChance);
    const criticalMultiplier = critical && attackerState ? attackerState.critical.multiplier + attackerState.charges.power * 0.1 : 1;
    const attackBoost = attackerState ? getAilmentModifiers(attackerState).damageDealtMultiplier * chargeBonuses(attackerState).damageMultiplier : 1;
    const victimMods = getAilmentModifiers(state), endurance = chargeBonuses(state).damageTakenMultiplier;
    const blockRoll = clamp(finite(rolls.block, 1), 0, 1);
    const blocked = opts.blocked === true || (opts.blocked !== false && blockRoll < defense.blockChance);
    const blockFactor = blocked ? 1 - defense.blockEffect : 1;
    const byType = {};
    for (const el of ELEMENTS) {
      let value = nonNegative(hit[el], 0) * criticalMultiplier * attackBoost * victimMods.damageTakenMultiplier * endurance;
      if (el === 'physical' && value > 0 && opts.damageOverTime !== true) value *= 1 - Math.min(0.9, defense.armor / (defense.armor + 10 * value));
      if (['fire', 'cold', 'lightning', 'chaos'].includes(el)) value *= 1 - defense.resistances[el];
      byType[el] = value * blockFactor;
    }
    const total = ELEMENTS.reduce((sum, el) => sum + byType[el], 0);
    const es = state.resources.energyShield, life = state.resources.life;
    const bypass = byType.chaos;
    const shieldLoss = Math.min(es.current, total - bypass);
    const lifeLoss = Math.min(life.current, bypass + Math.max(0, total - bypass - shieldLoss));
    const next = withResources(state, {
      energyShield: { current: es.current - shieldLoss, max: es.max },
      life: { current: life.current - lifeLoss, max: life.max }
    });
    return { state: next, outcome: { evaded: false, blocked, critical, input: ELEMENTS.reduce((sum, el) => sum + nonNegative(hit[el], 0), 0), lifeLost: lifeLoss, energyShieldLost: shieldLoss, dealt: lifeLoss + shieldLoss, byType } };
  }

  function resolveHit(defender, hit, options) {
    const state = createCombatant(defender), opts = record(options);
    return incomingDamage(state, hit, opts.attacker, opts);
  }

  function tickCombatant(combatant, seconds) {
    const dt = nonNegative(seconds, 0);
    let state = createCombatant(combatant);
    if (dt === 0) return state;
    const nextAilments = [];
    for (const ailment of state.ailments) {
      const active = Math.min(dt, ailment.duration), element = DOT_ELEMENT[ailment.type];
      if (element && ailment.magnitude > 0 && active > 0) {
        state = incomingDamage(state, { [element]: ailment.magnitude * active }, null, { evaded: false, blocked: false, damageOverTime: true }).state;
      }
      const remaining = ailment.duration - dt;
      if (remaining > 0) nextAilments.push({ ...ailment, duration: remaining });
    }
    const resources = {};
    for (const key of ['life', 'mana', 'energyShield']) {
      const pool = state.resources[key], rate = state.regeneration[key];
      resources[key] = { max: pool.max, current: clamp(pool.current + rate * dt, 0, pool.max) };
    }
    return { ...state, resources, ailments: nextAilments };
  }

  return Object.freeze({
    ELEMENTS, AILMENTS, CHARGE_TYPES,
    createCombatant, getAilmentModifiers, chargeBonuses, calculateDamage,
    applyAilment, removeAilment, addCharge, consumeCharge, resolveHit, tickCombatant
  });
});
