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
  // Etapa 2, Fase 4 — vocabulário de contexto do golpe. Um golpe carrega
  // `sources` (attack/spell/projectile/melee/area/minion/totem), um `weapon`
  // (tipo da arma, ou null) e `contexts` (oneHanded/twoHanded/dualWielding/
  // shield). Os buckets qualified das passivas só compõem quando o
  // qualificador está ativo — fail-closed. Compostos exigem todas as partes.
  // (A mesma lista vive em passive-systems.js, que valida a autoria dos
  // nós; os dois módulos são independentes por desenho.)
  const SOURCE_QUALIFIERS = Object.freeze(['attack', 'spell', 'projectile', 'melee', 'area', 'minion', 'totem']);
  const WEAPON_QUALIFIERS = Object.freeze(['sword', 'axe', 'mace', 'staff', 'wand', 'bow', 'dagger', 'claw', 'sceptre', 'unarmed']);
  const CONTEXT_QUALIFIERS = Object.freeze(['oneHanded', 'twoHanded', 'dualWielding', 'shield']);
  const COMPOUND_QUALIFIERS = Object.freeze(['twoHandedMelee', 'oneHandedMelee', 'attackProjectile']);

  function hitQualifiers(context) {
    const ctx = record(context), active = new Set();
    const sources = Array.isArray(ctx.sources) ? ctx.sources : [];
    for (const s of sources) if (SOURCE_QUALIFIERS.includes(s)) active.add(s);
    if (WEAPON_QUALIFIERS.includes(ctx.weapon)) active.add(ctx.weapon);
    const contexts = Array.isArray(ctx.contexts) ? ctx.contexts : [];
    for (const c of contexts) if (CONTEXT_QUALIFIERS.includes(c)) active.add(c);
    if (active.has('melee') && active.has('twoHanded')) active.add('twoHandedMelee');
    if (active.has('melee') && active.has('oneHanded')) active.add('oneHandedMelee');
    if (active.has('attack') && active.has('projectile')) active.add('attackProjectile');
    return active;
  }

  // Soma os buckets qualified (forma do aggregateEffects: damage plano,
  // damageIncreased, damageMoreFactor já composto, critical, velocidades,
  // block, accuracy {flat, increased}, ailments por tipo) de todos os
  // qualificadores ativos no contexto. Sem contexto ou sem buckets, tudo
  // zero — as tags são neutras.
  function matchQualified(qualified, context) {
    const out = { damageFlat: {}, damageIncreased: {}, damageMoreFactor: {},
      criticalChance: 0, criticalMultiplier: 0, attackSpeed: 0, castSpeed: 0,
      block: 0, accuracyFlat: 0, accuracyIncreased: 0, costEfficiency: 0,
      ailments: { chance: {}, damage: {}, duration: {}, effect: {} }, qualifiers: [] };
    for (const el of ELEMENTS) { out.damageFlat[el] = 0; out.damageIncreased[el] = 0; out.damageMoreFactor[el] = 1; }
    for (const kind of ['chance', 'damage', 'duration', 'effect']) for (const t of AILMENTS) out.ailments[kind][t] = 0;
    if (!isRecord(qualified) || !isRecord(context)) return out;
    const active = hitQualifiers(context);
    out.qualifiers = Array.from(active).sort();
    for (const qualifier of active) {
      const b = record(qualified[qualifier]);
      if (!Object.keys(b).length) continue;
      const flat = record(b.damage), inc = record(b.damageIncreased), moreF = record(b.damageMoreFactor);
      for (const el of ELEMENTS) {
        out.damageFlat[el] += finite(flat[el], 0);
        out.damageIncreased[el] += finite(inc[el], 0);
        out.damageMoreFactor[el] *= Math.max(0, finite(moreF[el], 1));
      }
      const crit = record(b.critical);
      out.criticalChance += finite(crit.chance, 0);
      out.criticalMultiplier += finite(crit.multiplier, 0);
      out.attackSpeed += finite(b.attackSpeed, 0);
      out.castSpeed += finite(b.castSpeed, 0);
      out.block += finite(b.block, 0);
      // Fase 6: eficiencia de custo qualificada (lida pelo skillManaCost do loop).
      out.costEfficiency += finite(b.costEfficiency, 0);
      const acc = record(b.accuracy);
      out.accuracyFlat += finite(acc.flat, 0);
      out.accuracyIncreased += finite(acc.increased, 0);
      const ailments = record(b.ailments);
      for (const kind of ['chance', 'damage', 'duration', 'effect']) {
        const bucket = record(ailments[kind]);
        for (const t of AILMENTS) out.ailments[kind][t] += finite(bucket[t], 0);
      }
    }
    return out;
  }

  // Conversão + ganho-como-extra sobre as componentes-base (um passo só,
  // sem encadear destino→origem, como documentado no DEVLOG). Conversão:
  // cada origem distribui suas frações; se a soma passa de 100%, escala
  // proporcional (regra do PoE) — nunca converte mais do que existe. Ganho:
  // soma fração do valor ORIGINAL da origem, sem remover nada dela.
  function convertComponents(raw, conversion, gainAsExtra) {
    const out = {};
    for (const el of ELEMENTS) out[el] = raw[el];
    const conv = record(conversion);
    for (const from of ELEMENTS) {
      const dests = record(conv[from]);
      let total = 0;
      const fracs = {};
      for (const to of ELEMENTS) {
        const f = nonNegative(dests[to], 0);
        if (f > 0 && to !== from) { fracs[to] = f; total += f; }
      }
      if (total <= 0) continue;
      const scale = total > 1 ? 1 / total : 1;
      let moved = 0;
      for (const to of Object.keys(fracs)) { const part = raw[from] * fracs[to] * scale; out[to] += part; moved += part; }
      out[from] -= moved;
    }
    const gain = record(gainAsExtra);
    for (const from of ELEMENTS) {
      const dests = record(gain[from]);
      for (const to of ELEMENTS) {
        const f = nonNegative(dests[to], 0);
        if (f > 0 && to !== from) out[to] += raw[from] * f;
      }
    }
    for (const el of ELEMENTS) out[el] = Math.max(0, out[el]);
    return out;
  }
  const CHARGE_TYPES = Object.freeze(['power', 'frenzy', 'endurance']);
  // Fase 6: eixos de efeito por carga (espelham o vocabulario do
  // passive-systems; os modulos seguem independentes).
  const CHARGE_EFFECT_AXES = Object.freeze(['criticalChance', 'criticalMultiplier', 'damage', 'attackSpeed', 'physicalReduction', 'elementalReduction']);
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
      // Optional non-DoT effect scale (Fase 3): preserved ONLY when a finite
      // number !== 1, clamped to [0, 5]; absent/1 keeps the exact legacy
      // {type, duration, magnitude} shape.
      if (typeof a.effect === 'number' && Number.isFinite(a.effect) && a.effect !== 1) entry.effect = clamp(a.effect, 0, 5);
      const old = ailmentByType.get(a.type);
      if (!old) ailmentByType.set(a.type, entry);
      else {
        old.duration = Math.max(old.duration, entry.duration);
        old.magnitude = Math.max(old.magnitude, entry.magnitude);
        const eff = Math.max(typeof old.effect === 'number' ? old.effect : 1, typeof entry.effect === 'number' ? entry.effect : 1);
        if (eff !== 1) old.effect = eff; else delete old.effect;
      }
    }
    const ailments = Array.from(ailmentByType.values());
    const rawCharges = record(src.charges), chargeLimits = record(src.chargeLimits);
    const charges = {}, limits = {};
    for (const type of CHARGE_TYPES) {
      limits[type] = Math.floor(nonNegative(chargeLimits[type], 3));
      charges[type] = Math.floor(clamp(nonNegative(rawCharges[type], 0), 0, limits[type]));
    }
    // Fase 6: efeitos por carga vindos das passivas (charges.effects do
    // agregado). Sanitizados aqui e preservados SO quando algum eixo e
    // nao-zero — sem mods, o combatente mantem a forma legada exata
    // (mesmo precedente do campo effect dos ailments da Fase 3).
    const rawChargeMods = record(src.chargeEffectMods), chargeEffectMods = {};
    let hasChargeMods = false;
    for (const type of CHARGE_TYPES) {
      const axes = record(rawChargeMods[type]); const clean = {};
      for (const axis of CHARGE_EFFECT_AXES) { const v = finite(axes[axis], 0); clean[axis] = v; if (v) hasChargeMods = true; }
      chargeEffectMods[type] = clean;
    }
    const r = {}, capsOut = {};
    const caps = record(defense.resistanceCaps);
    for (const el of ['fire', 'cold', 'lightning', 'chaos']) {
      // Per-element resistance cap (Etapa 2, Fase 1): passives that raise the
      // maximum resistance supply defense.resistanceCaps; absent caps keep
      // the historical 0.75 ceiling exactly.
      const cap = clamp(finite(caps[el], 0.75), -1, 1);
      capsOut[el] = cap;
      r[el] = clamp(finite(resist[el], 0), -1, cap);
    }
    const combatant = {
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
        resistanceCaps: capsOut,
        blockChance: clamp(finite(defense.blockChance, 0), 0, 1),
        blockEffect: clamp(finite(defense.blockEffect, 0.5), 0, 1),
        // Etapa 2, Fase 6 — supressao de magia: chance de a magia que
        // acertaria virar suprimida e fracao adicional de dano prevenido
        // alem da metade base. Zero nos dois = comportamento legado exato.
        spellSuppression: clamp(finite(defense.spellSuppression, 0), 0, 1),
        suppressionPrevented: clamp(finite(defense.suppressionPrevented, 0), 0, 1)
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
    if (hasChargeMods) combatant.chargeEffectMods = chargeEffectMods;
    return combatant;
  }

  function withResources(combatant, updates) {
    const next = { ...combatant, resources: { ...combatant.resources } };
    for (const key of ['life', 'mana', 'energyShield']) {
      if (updates[key]) next.resources[key] = { ...updates[key] };
    }
    return next;
  }

  function hitChance(accuracy, evasion) {
    if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy <= 0) return 0.05;
    if (typeof evasion !== 'number' || Number.isNaN(evasion) || evasion <= 0) return 0.95;
    return clamp(accuracy / (accuracy + Math.pow(Math.max(0, evasion) / 4, 0.8)), 0.05, 0.95);
  }

  function getAilmentModifiers(combatant) {
    const list = combatant.ailments || [];
    const effOf = type => {
      const rec = list.find(a => a.type === type);
      if (!rec) return null;
      return typeof rec.effect === 'number' && Number.isFinite(rec.effect) ? clamp(rec.effect, 0, 5) : 1;
    };
    const chilled = effOf('chilled'), shocked = effOf('shocked'), weakened = effOf('weakened');
    return {
      actionSpeedMultiplier: chilled === null ? 1 : clamp(1 - 0.3 * chilled, 0.1, 1),
      damageTakenMultiplier: shocked === null ? 1 : clamp(1 + 0.2 * shocked, 1, 3),
      damageDealtMultiplier: weakened === null ? 1 : clamp(1 - 0.2 * weakened, 0.1, 1)
    };
  }

  function chargeBonuses(combatant) {
    const c = combatant.charges || {};
    const bonuses = {
      criticalChance: Math.min(1, nonNegative(combatant.critical && combatant.critical.chance, 0.05) + nonNegative(c.power, 0) * 0.05),
      damageMultiplier: 1 + nonNegative(c.frenzy, 0) * 0.04,
      damageTakenMultiplier: Math.max(0.2, 1 - nonNegative(c.endurance, 0) * 0.04)
    };
    // Fase 6: com mods de passiva (chargeEffectMods, presentes so quando
    // algum eixo e nao-zero), os bonus ganham chance/multiplicador de
    // critico por carga de poder, dano por carga de qualquer tipo e as
    // reducoes de dano sofrido fisico/elemental por carga. Sem mods, o
    // retorno mantem EXATAMENTE as tres chaves legadas.
    const mods = combatant.chargeEffectMods;
    if (mods) {
      const per = (type, axis) => nonNegative(c[type], 0) * finite(record(mods[type])[axis], 0);
      bonuses.criticalChance = Math.min(1, bonuses.criticalChance + per('power', 'criticalChance'));
      bonuses.criticalMultiplierBonus = per('power', 'criticalMultiplier');
      bonuses.damageMultiplier += per('power', 'damage') + per('frenzy', 'damage') + per('endurance', 'damage');
      let phys = 1, ele = 1;
      for (const type of CHARGE_TYPES) { phys *= Math.max(0, 1 - per(type, 'physicalReduction')); ele *= Math.max(0, 1 - per(type, 'elementalReduction')); }
      bonuses.physicalDamageTakenMultiplier = phys;
      bonuses.elementalDamageTakenMultiplier = ele;
    }
    return bonuses;
  }

  function calculateDamage(attacker, baseDamage, options) {
    const a = createCombatant(attacker), opts = record(options);
    const base = baseDamage === undefined ? a.damage : typeof baseDamage === 'number' ? { physical: baseDamage } : record(baseDamage);
    // Fase 4: contexto + buckets qualificados + conversão/ganho. Sem as
    // opções novas, o caminho é EXATAMENTE o legado (fatores neutros).
    // Ordem: plano qualificado entra na base → conversão (teto 100%/origem)
    // → ganho a partir do valor original → camada qualified (1 + increased)
    // × moreFactor → multiplicador do golpe (crítico/cargas/ailment), que é
    // uniforme e portanto não interage com a ordem das camadas anteriores.
    // A camada qualified compõe SOBRE o valor já composto pelo increased
    // global (simplificação documentada vs. a soma única do PoE: difere
    // pelo termo-produto global×qualificado, zero quando um dos dois é 0).
    const q = opts.qualified && opts.context ? matchQualified(opts.qualified, opts.context) : null;
    let critAttacker = a;
    if (q && (q.criticalChance || q.criticalMultiplier)) {
      critAttacker = { ...a, critical: {
        chance: clamp(a.critical.chance * Math.max(0, 1 + q.criticalChance), 0, 1),
        multiplier: Math.max(1, a.critical.multiplier + q.criticalMultiplier) } };
    }
    const rolls = record(opts.rolls), modifiers = getAilmentModifiers(a), charges = chargeBonuses(critAttacker);
    const chance = charges.criticalChance;
    const isCritical = typeof opts.critical === 'boolean' ? opts.critical : clamp(finite(rolls.critical, 1), 0, 1) < chance;
    const multiplier = nonNegative(opts.damageMultiplier, 1) * modifiers.damageDealtMultiplier * charges.damageMultiplier * (isCritical ? critAttacker.critical.multiplier + critAttacker.charges.power * 0.1 + (charges.criticalMultiplierBonus || 0) : 1);
    const raw = {};
    for (const el of ELEMENTS) raw[el] = Math.max(0, finite(base[el], 0) + (q ? q.damageFlat[el] : 0));
    const converted = (opts.conversion || opts.gainAsExtra) ? convertComponents(raw, opts.conversion, opts.gainAsExtra) : raw;
    const components = {};
    for (const el of ELEMENTS) components[el] = converted[el] * (q ? Math.max(0, 1 + q.damageIncreased[el]) * q.damageMoreFactor[el] : 1) * multiplier;
    return { components, total: ELEMENTS.reduce((sum, el) => sum + components[el], 0), critical: isCritical, criticalChance: chance, multiplier };
  }

  function applyAilment(combatant, type, duration, magnitude, effect) {
    if (!AILMENTS.includes(type)) throw new TypeError('Unknown ailment: ' + type);
    const state = createCombatant(combatant), d = nonNegative(duration, 0), m = nonNegative(magnitude, 0);
    if (d === 0) return state;
    const ailments = state.ailments.filter(a => a.type !== type);
    const old = state.ailments.find(a => a.type === type);
    const entry = { type, duration: Math.max(d, old ? old.duration : 0), magnitude: Math.max(m, old ? old.magnitude : 0) };
    const newEff = typeof effect === 'number' && Number.isFinite(effect) ? clamp(effect, 0, 5) : 1;
    const eff = Math.max(newEff, old && typeof old.effect === 'number' ? old.effect : 1);
    if (eff !== 1) entry.effect = eff;
    ailments.push(entry);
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

    const attackerBonuses = attackerState ? chargeBonuses(attackerState) : null;
    const critical = opts.critical === true || (opts.critical !== false && attackerState && clamp(finite(rolls.critical, 1), 0, 1) < attackerBonuses.criticalChance);
    const criticalMultiplier = critical && attackerState ? attackerState.critical.multiplier + attackerState.charges.power * 0.1 + (attackerBonuses.criticalMultiplierBonus || 0) : 1;
    const attackBoost = attackerState ? getAilmentModifiers(attackerState).damageDealtMultiplier * attackerBonuses.damageMultiplier : 1;
    const victimMods = getAilmentModifiers(state), victimCharges = chargeBonuses(state), endurance = victimCharges.damageTakenMultiplier;
    const blockRoll = clamp(finite(rolls.block, 1), 0, 1);
    const blocked = opts.blocked === true || (opts.blocked !== false && blockRoll < defense.blockChance);
    const blockFactor = blocked ? 1 - defense.blockEffect : 1;
    // Supressao (Fase 6): so magias (opts.spell), nunca dano ao longo do
    // tempo; a rolagem vem de rolls.suppression (ausente = 1, nao suprime).
    // O dano suprimido cai para (1 - (0.5 + prevented)) do pos-mitigacao,
    // com prevented limitado a [0, 1] — como no PoE, onde a prevencao base
    // e 50% e o teto pratico e 100%. Sem chance de supressao, o fator e 1
    // e o caminho e identico ao legado.
    const suppressed = opts.spell === true && opts.damageOverTime !== true && defense.spellSuppression > 0 && clamp(finite(rolls.suppression, 1), 0, 1) < defense.spellSuppression;
    const suppressionFactor = suppressed ? 1 - clamp(0.5 + defense.suppressionPrevented, 0, 1) : 1;
    const byType = {};
    for (const el of ELEMENTS) {
      let value = nonNegative(hit[el], 0) * criticalMultiplier * attackBoost * victimMods.damageTakenMultiplier * endurance;
      if (el === 'physical' && value > 0 && opts.damageOverTime !== true) value *= 1 - Math.min(0.9, defense.armor / (defense.armor + 10 * value));
      if (['fire', 'cold', 'lightning', 'chaos'].includes(el)) value *= 1 - defense.resistances[el];
      // Reducoes de dano sofrido por carga (Fase 6): multiplicadores 1 sem mods.
      if (el === 'physical') value *= victimCharges.physicalDamageTakenMultiplier || 1;
      if (['fire', 'cold', 'lightning'].includes(el)) value *= victimCharges.elementalDamageTakenMultiplier || 1;
      byType[el] = value * blockFactor * suppressionFactor;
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
    const outcome = { evaded: false, blocked, critical, input: ELEMENTS.reduce((sum, el) => sum + nonNegative(hit[el], 0), 0), lifeLost: lifeLoss, energyShieldLost: shieldLoss, dealt: lifeLoss + shieldLoss, byType };
    // Campo presente SO quando a supressao acontece (precedente do effect
    // condicional dos ailments): outcomes legados nao ganham chave nova.
    if (suppressed) outcome.suppressed = true;
    return { state: next, outcome };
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
    SOURCE_QUALIFIERS, WEAPON_QUALIFIERS, CONTEXT_QUALIFIERS, COMPOUND_QUALIFIERS,
    createCombatant, getAilmentModifiers, hitChance, chargeBonuses, calculateDamage,
    hitQualifiers, matchQualified, convertComponents,
    applyAilment, removeAilment, addCharge, consumeCharge, resolveHit, tickCombatant
  });
});
