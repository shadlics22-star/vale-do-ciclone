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
  // Fase 8: soma dois mapas de conversao (origem -> destino -> fracao),
  // canal pelo qual o Avatar of Fire injeta a conversao dele sobre a das
  // passivas — o teto de 100% por origem continua sendo do
  // convertComponents, na composicao.
  function mergeConversionMaps(base, extra) {
    const out = {};
    for (const map of [record(base), record(extra)]) {
      for (const from of ELEMENTS) {
        const dests = record(map[from]);
        for (const to of ELEMENTS) {
          const f = finite(dests[to], 0);
          if (f) { out[from] = out[from] || {}; out[from][to] = (out[from][to] || 0) + f; }
        }
      }
    }
    return out;
  }
  const CHARGE_TYPES = Object.freeze(['power', 'frenzy', 'endurance']);
  // Fase 6: eixos de efeito por carga (espelham o vocabulario do
  // passive-systems; os modulos seguem independentes).
  const CHARGE_EFFECT_AXES = Object.freeze(['criticalChance', 'criticalMultiplier', 'damage', 'attackSpeed', 'physicalReduction', 'elementalReduction']);
  // Etapa 2, Fase 8 — keystones: o mesmo registro fechado de ids do
  // passive-systems (os dois modulos seguem independentes; os nomes sao o
  // contrato compartilhado). O combatente carrega `keystones` (array
  // ordenado) SO quando ha alguma alocada — sem keystone, a forma e o
  // comportamento sao exatamente os legados.
  const KEYSTONE_IDS = Object.freeze([
    'bloodMagic', 'eldritchBattery', 'mindOverMatter', 'chaosInoculation',
    'theAgnostic', 'zealotsOath', 'eternalYouth', 'ghostReaver', 'ghostDance',
    'divineShield',
    'avatarOfFire', 'bitterFrost', 'voraciousFlame', 'elementalEquilibrium',
    'elementalOverload', 'perfectAgony', 'crimsonDance',
    'resoluteTechnique', 'preciseTechnique',
    'glancingBlows', 'imbalancedGuard', 'unwaveringStance', 'ironReflexes',
    'windDancer', 'magebane', 'letheShade',
    'ancestralBond', 'runebinder',
    'hexMaster', 'supremeEgo', 'theImpaler', 'solipsism',
    'arsenalOfVengeance', 'painAttunement', 'acrobatics', 'pointBlank',
    'vaalPact'
  ]);
  const hasKeystone = (combatant, id) => Array.isArray(combatant && combatant.keystones) && combatant.keystones.includes(id);
  function sanitizeKeystones(raw) {
    const out = [];
    if (Array.isArray(raw)) for (const id of raw) if (KEYSTONE_IDS.includes(id) && !out.includes(id)) out.push(id);
    else if (isRecord(raw)) for (const id of Object.keys(raw)) if (KEYSTONE_IDS.includes(id) && raw[id]) out.push(id);
    return out.sort();
  }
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
    // Fase 8: keystones sanitizadas cedo — a normalizacao de ailments
    // (idade do Lethe Shade) e o combatente (bloqueio do Glancing Blows,
    // Chaos Inoculation) leem o conjunto.
    const keystones = sanitizeKeystones(src.keystones);
    const letheShade = keystones.includes('letheShade');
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
      // Fase 8 (Lethe Shade): a idade do ailment (segundos desde que foi
      // aplicado) so e preservada em combatentes COM a keystone — e o
      // relogio da graca de 1 s contra dano ao longo do tempo. Sem a
      // keystone, a forma do ailment segue a legada exata.
      if (letheShade && typeof a.age === 'number' && Number.isFinite(a.age) && a.age >= 0) entry.age = clamp(a.age, 0, 1e6);
      const old = ailmentByType.get(a.type);
      if (!old) ailmentByType.set(a.type, entry);
      else {
        old.duration = Math.max(old.duration, entry.duration);
        old.magnitude = Math.max(old.magnitude, entry.magnitude);
        const eff = Math.max(typeof old.effect === 'number' ? old.effect : 1, typeof entry.effect === 'number' ? entry.effect : 1);
        if (eff !== 1) old.effect = eff; else delete old.effect;
        // Na fusao de dois registros do mesmo ailment, a idade que vale e
        // a MAIOR (o episodio de DoT comecou com o mais antigo).
        if (letheShade && (typeof old.age === 'number' || typeof entry.age === 'number')) old.age = Math.max(old.age || 0, entry.age || 0);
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
        // Fase 8 (Glancing Blows): a chance de bloqueio DOBRA na entrada
        // do combatente (o teto segue o clamp do motor, [0, 1] — o Vale
        // nao tem um teto de bloqueio separado como os 75% do PoE); o
        // custo (tomar 65% dos golpes bloqueados) entra no incomingDamage.
        blockChance: clamp(finite(defense.blockChance, 0) * (keystones.includes('glancingBlows') ? 2 : 1), 0, 1),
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
    // Fase 8: o conjunto de keystones viaja no combatente (array ordenado,
    // congelado) SO quando nao-vazio — precedente do chargeEffectMods.
    if (keystones.length) combatant.keystones = Object.freeze(keystones);
    // Fase 8 (Chaos Inoculation): vida maxima vira 1 e o dano de caos nao
    // encosta — resistencia de caos travada em 100% (teto incluido). O
    // loop compoe o mesmo teto no stats() (hpmax 1, caos 1) pra HUD e
    // derivados concordarem com o motor.
    if (keystones.includes('chaosInoculation')) {
      combatant.resources.life = { current: Math.min(combatant.resources.life.current, 1), max: 1 };
      combatant.defense.resistances.chaos = 1;
      combatant.defense.resistanceCaps.chaos = 1;
    }
    // Etapa 2, Fase 7 — dano sofrido avancado: os tres campos sao
    // sanitizados aqui e preservados SO quando algum valor e nao-zero
    // (mesmo precedente do chargeEffectMods): sem passiva da familia, o
    // combatente mantem a forma legada exata. damageTakenAs escala
    // proporcionalmente por origem quando a soma passa de 100% (regra do
    // PoE, a mesma da conversao ofensiva).
    const rawTakenAs = record(src.damageTakenAs), takenAsClean = {};
    let hasTakenAs = false;
    for (const from of ELEMENTS) {
      const dests = record(rawTakenAs[from]);
      let total = 0; const fracs = {};
      for (const to of ELEMENTS) { const f = clamp(finite(dests[to], 0), 0, 1); if (f > 0 && to !== from) { fracs[to] = f; total += f; } }
      if (!total) continue;
      const scale = total > 1 ? 1 / total : 1;
      takenAsClean[from] = {};
      for (const to of Object.keys(fracs)) { takenAsClean[from][to] = fracs[to] * scale; hasTakenAs = true; }
    }
    if (hasTakenAs) combatant.damageTakenAs = takenAsClean;
    const rawTaken = record(src.damageTaken), takenClean = {};
    let hasTaken = false;
    for (const el of ELEMENTS) { const v = clamp(finite(rawTaken[el], 0), -0.9, 5); takenClean[el] = v; if (v) hasTaken = true; }
    if (hasTaken) combatant.damageTaken = takenClean;
    const rawTakenFlat = record(src.damageTakenFlat), takenFlatClean = {};
    let hasTakenFlat = false;
    for (const el of ELEMENTS) { const v = nonNegative(rawTakenFlat[el], 0); takenFlatClean[el] = v; if (v) hasTakenFlat = true; }
    if (hasTakenFlat) combatant.damageTakenFlat = takenFlatClean;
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
    // Fase 8: Resolute Technique e Precise Technique nunca acertam
    // critico (nem com o critico forcado por opcao); Elemental Overload e
    // Perfect Agony continuam critando (o critico existe pros gatilhos),
    // mas o golpe critico nao ganha o multiplicador.
    const aKs = Array.isArray(a.keystones) ? a.keystones : [];
    const neverCrit = aKs.includes('resoluteTechnique') || aKs.includes('preciseTechnique');
    const isCritical = !neverCrit && (typeof opts.critical === 'boolean' ? opts.critical : clamp(finite(rolls.critical, 1), 0, 1) < chance);
    const critBonus = isCritical && !aKs.includes('elementalOverload') && !aKs.includes('perfectAgony')
      ? critAttacker.critical.multiplier + critAttacker.charges.power * 0.1 + (charges.criticalMultiplierBonus || 0) : 1;
    const multiplier = nonNegative(opts.damageMultiplier, 1) * modifiers.damageDealtMultiplier * charges.damageMultiplier * critBonus;
    const raw = {};
    for (const el of ELEMENTS) raw[el] = Math.max(0, finite(base[el], 0) + (q ? q.damageFlat[el] : 0));
    // Fase 8 (Avatar of Fire): 50% de fisico/frio/raio viram fogo,
    // somados a conversao das passivas antes do teto por origem.
    const conversion = aKs.includes('avatarOfFire')
      ? mergeConversionMaps(opts.conversion, { physical: { fire: 0.5 }, cold: { fire: 0.5 }, lightning: { fire: 0.5 } })
      : opts.conversion;
    const converted = (conversion || opts.gainAsExtra) ? convertComponents(raw, conversion, opts.gainAsExtra) : raw;
    const components = {};
    for (const el of ELEMENTS) components[el] = converted[el] * (q ? Math.max(0, 1 + q.damageIncreased[el]) * q.damageMoreFactor[el] : 1) * multiplier;
    // Fase 8 (Elemental Overload): com um critico nos ultimos 8 s (o loop
    // mede a janela e passa opts.elementalMore), os elementos ganham o
    // more — fisico e caos ficam de fora, como no texto da keystone.
    if (aKs.includes('elementalOverload') && opts.elementalMore) {
      const f = Math.max(0, 1 + finite(opts.elementalMore, 0));
      for (const el of ['fire', 'cold', 'lightning']) components[el] *= f;
    }
    // Fase 8: "nao causa dano fora do elemento" — Avatar of Fire e
    // Voracious Flame zeram tudo que nao e fogo; Bitter Frost, tudo que
    // nao e frio. A zeragem e a ultima camada, depois de conversao, ganho
    // e multiplicadores (o dano fora do elemento simplesmente nao existe).
    if (aKs.includes('avatarOfFire') || aKs.includes('voraciousFlame')) for (const el of ELEMENTS) if (el !== 'fire') components[el] = 0;
    if (aKs.includes('bitterFrost')) for (const el of ELEMENTS) if (el !== 'cold') components[el] = 0;
    return { components, total: ELEMENTS.reduce((sum, el) => sum + components[el], 0), critical: isCritical, criticalChance: chance, multiplier };
  }

  function applyAilment(combatant, type, duration, magnitude, effect, options) {
    if (!AILMENTS.includes(type)) throw new TypeError('Unknown ailment: ' + type);
    const state = createCombatant(combatant), d = nonNegative(duration, 0), m = nonNegative(magnitude, 0);
    if (d === 0) return state;
    const ailments = state.ailments.filter(a => a.type !== type);
    const old = state.ailments.find(a => a.type === type);
    // Fase 8 (Crimson Dance / Voracious Flame): ailments que empilham.
    // O motor guarda UM registro por tipo, entao o empilhamento vira soma
    // de magnitude com teto de `stackLimit` instancias da aplicacao atual
    // (aproximacao documentada: no PoE cada instancia tem magnitude e
    // duracao proprias; aqui a duracao segue a fusao legada, pelo maximo).
    const stackLimit = options && Number.isFinite(options.stackLimit) ? Math.max(1, Math.floor(options.stackLimit)) : 1;
    const mergedMagnitude = old && stackLimit > 1
      ? Math.min(old.magnitude + m, stackLimit * m)
      : Math.max(m, old ? old.magnitude : 0);
    const entry = { type, duration: Math.max(d, old ? old.duration : 0), magnitude: mergedMagnitude };
    const newEff = typeof effect === 'number' && Number.isFinite(effect) ? clamp(effect, 0, 5) : 1;
    const eff = Math.max(newEff, old && typeof old.effect === 'number' ? old.effect : 1);
    if (eff !== 1) entry.effect = eff;
    // Fase 8 (Lethe Shade): um ailment NOVO num combatente com a keystone
    // nasce com idade 0 (a graca contra DoT mede daqui); reaplicar sobre
    // um ailment existente PRESERVA a idade dele (o episodio nao recomeca
    // so porque o ailment renovou).
    if (hasKeystone(state, 'letheShade')) entry.age = old && typeof old.age === 'number' ? old.age : 0;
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
    let wasEvaded = opts.evaded === true || (opts.evaded !== false && clamp(finite(rolls.evasion, 1), 0, 1) < defense.evasion / (defense.evasion + 100));
    // Fase 8: Unwavering Stance (defensor) nunca evade; Resolute
    // Technique (atacante) nunca e evadido. As duas desligam a evasao do
    // golpe mesmo com a rolagem disponivel.
    if (hasKeystone(state, 'unwaveringStance') || (attackerState && hasKeystone(attackerState, 'resoluteTechnique'))) wasEvaded = false;
    if (wasEvaded) return { state, outcome: { evaded: true, blocked: false, critical: false, input: 0, lifeLost: 0, energyShieldLost: 0, dealt: 0, byType: Object.fromEntries(ELEMENTS.map(el => [el, 0])) } };

    // Fase 7: conversao do dano sofrido (damageTakenAs do defensor) — roda
    // ANTES de qualquer mitigacao e so em golpes (dano ao longo do tempo
    // nao converte, como no PoE). Sem o campo no combatente, `incoming` e
    // o proprio `hit` e o caminho segue identico ao legado.
    let incoming = hit;
    if (state.damageTakenAs && opts.damageOverTime !== true) {
      incoming = {};
      for (const el of ELEMENTS) incoming[el] = nonNegative(hit[el], 0);
      for (const from of ELEMENTS) {
        const dests = record(state.damageTakenAs[from]);
        let moved = 0;
        for (const to of ELEMENTS) { const f = nonNegative(dests[to], 0); if (f > 0 && to !== from) { const part = nonNegative(hit[from], 0) * f; incoming[to] += part; moved += part; } }
        incoming[from] = Math.max(0, incoming[from] - moved);
      }
    }
    const attackerBonuses = attackerState ? chargeBonuses(attackerState) : null;
    // Fase 8: atacante com Resolute Technique ou Precise Technique nunca
    // critica, nem com o critico forcado por opcao.
    const attackerNeverCrit = attackerState && (hasKeystone(attackerState, 'resoluteTechnique') || hasKeystone(attackerState, 'preciseTechnique'));
    const critical = !attackerNeverCrit && (opts.critical === true || (opts.critical !== false && attackerState && clamp(finite(rolls.critical, 1), 0, 1) < attackerBonuses.criticalChance));
    const criticalMultiplier = critical && attackerState ? attackerState.critical.multiplier + attackerState.charges.power * 0.1 + (attackerBonuses.criticalMultiplierBonus || 0) : 1;
    const attackBoost = attackerState ? getAilmentModifiers(attackerState).damageDealtMultiplier * attackerBonuses.damageMultiplier : 1;
    const victimMods = getAilmentModifiers(state), victimCharges = chargeBonuses(state), endurance = victimCharges.damageTakenMultiplier;
    const blockRoll = clamp(finite(rolls.block, 1), 0, 1);
    const blocked = opts.blocked === true || (opts.blocked !== false && blockRoll < defense.blockChance);
    // Fase 8 (Glancing Blows): golpe bloqueado com a keystone faz o
    // defensor tomar 65% do dano (em vez da reducao do blockEffect).
    const blockFactor = blocked ? (hasKeystone(state, 'glancingBlows') ? 0.65 : 1 - defense.blockEffect) : 1;
    // Supressao (Fase 6): so magias (opts.spell), nunca dano ao longo do
    // tempo; a rolagem vem de rolls.suppression (ausente = 1, nao suprime).
    // O dano suprimido cai para (1 - (0.5 + prevented)) do pos-mitigacao,
    // com prevented limitado a [0, 1] — como no PoE, onde a prevencao base
    // e 50% e o teto pratico e 100%. Sem chance de supressao, o fator e 1
    // e o caminho e identico ao legado.
    const suppressed = opts.spell === true && opts.damageOverTime !== true && defense.spellSuppression > 0 && clamp(finite(rolls.suppression, 1), 0, 1) < defense.spellSuppression;
    const suppressionFactor = suppressed ? 1 - clamp(0.5 + defense.suppressionPrevented, 0, 1) : 1;
    const byType = {};
    // Fase 8 (Imbalanced Guard): defende com 200% da armadura e NENHUMA
    // reducao de dano (armadura ou resistencia) passa de 50% por tipo.
    const imbalancedGuard = hasKeystone(state, 'imbalancedGuard');
    for (const el of ELEMENTS) {
      let value = nonNegative(incoming[el], 0) * criticalMultiplier * attackBoost * victimMods.damageTakenMultiplier * endurance;
      if (el === 'physical' && value > 0 && opts.damageOverTime !== true) {
        value *= imbalancedGuard
          ? 1 - Math.min(0.5, (defense.armor * 2) / (defense.armor * 2 + 10 * value))
          : 1 - Math.min(0.9, defense.armor / (defense.armor + 10 * value));
      }
      if (['fire', 'cold', 'lightning', 'chaos'].includes(el)) value *= 1 - (imbalancedGuard ? Math.min(defense.resistances[el], 0.5) : defense.resistances[el]);
      // Reducoes de dano sofrido por carga (Fase 6): multiplicadores 1 sem mods.
      if (el === 'physical') value *= victimCharges.physicalDamageTakenMultiplier || 1;
      if (['fire', 'cold', 'lightning'].includes(el)) value *= victimCharges.elementalDamageTakenMultiplier || 1;
      // Fase 7: reducao plana por golpe (apos as mitigacoes percentuais,
      // nunca em DoT) e o multiplicador de dano sofrido por tipo do
      // defensor. Sem os campos, os dois fatores sao neutros.
      if (opts.damageOverTime !== true && state.damageTakenFlat) value = Math.max(0, value - nonNegative(state.damageTakenFlat[el], 0));
      if (state.damageTaken) value *= 1 + clamp(finite(state.damageTaken[el], 0), -0.9, 5);
      byType[el] = value * blockFactor * suppressionFactor;
    }
    // Fase 8: fatores de golpe inteiro vindos do loop. takenFactor e o
    // Wind Dancer (0.8/1.2 conforme o "recentemente" que so o loop mede);
    // dotFactor e a graca do Lethe Shade, que o tickCombatant calcula por
    // ailment. Sem as opcoes, os dois sao neutros e o caminho e o legado.
    if (opts.damageOverTime !== true && typeof opts.takenFactor === 'number' && Number.isFinite(opts.takenFactor)) {
      for (const el of ELEMENTS) byType[el] *= Math.max(0, opts.takenFactor);
    }
    if (opts.damageOverTime === true && typeof opts.dotFactor === 'number' && Number.isFinite(opts.dotFactor)) {
      for (const el of ELEMENTS) byType[el] *= clamp(opts.dotFactor, 0, 1);
    }
    const total = ELEMENTS.reduce((sum, el) => sum + byType[el], 0);
    const es = state.resources.energyShield, life = state.resources.life, manaPool = state.resources.mana;
    const bypass = byType.chaos;
    // Fase 8 (Eldritch Battery): o escudo NAO protege a vida — a perda de
    // escudo por dano a vida e zero (ele passa a proteger a MANA, abaixo).
    // Sem a keystone, a linha e exatamente a legada.
    let shieldLoss = hasKeystone(state, 'eldritchBattery') ? 0 : Math.min(es.current, total - bypass);
    // Fase 8 (Mind Over Matter): 40% do dano que chegaria a vida sai da
    // mana antes. Com Eldritch Battery junto, o escudo absorve essa
    // fracao primeiro (o escudo protege a mana) e so o resto cobra mana.
    let rest = total - shieldLoss, manaLoss = 0;
    if (hasKeystone(state, 'mindOverMatter') && rest > 0) {
      let momShare = rest * 0.4;
      if (hasKeystone(state, 'eldritchBattery')) {
        const absorbed = Math.min(Math.max(0, es.current - shieldLoss), momShare);
        shieldLoss += absorbed;
        momShare -= absorbed;
        rest -= absorbed;
      }
      manaLoss = Math.min(manaPool.current, momShare);
      rest -= manaLoss;
    }
    const lifeLoss = Math.min(life.current, rest);
    const resourceUpdates = {
      energyShield: { current: es.current - shieldLoss, max: es.max },
      life: { current: life.current - lifeLoss, max: life.max }
    };
    if (manaLoss > 0) resourceUpdates.mana = { current: manaPool.current - manaLoss, max: manaPool.max };
    const next = withResources(state, resourceUpdates);
    const outcome = { evaded: false, blocked, critical, input: ELEMENTS.reduce((sum, el) => sum + nonNegative(hit[el], 0), 0), lifeLost: lifeLoss, energyShieldLost: shieldLoss, dealt: lifeLoss + shieldLoss + manaLoss, byType };
    // Campo presente SO quando a supressao acontece (precedente do effect
    // condicional dos ailments): outcomes legados nao ganham chave nova.
    if (suppressed) outcome.suppressed = true;
    // Idem: manaLost so existe quando o Mind Over Matter cobrou mana.
    if (manaLoss > 0) outcome.manaLost = manaLoss;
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
        // Fase 8 (Lethe Shade): nos primeiros 1 s de um episodio de dano
        // ao longo do tempo (idade do ailment < 1), o DoT sofrido cai pela
        // metade — a graca e por ailment, medida pela idade que o
        // createCombatant/applyAilment mantem so com a keystone.
        const dotOpts = { evaded: false, blocked: false, damageOverTime: true };
        if (hasKeystone(state, 'letheShade') && typeof ailment.age === 'number' && ailment.age < 1) dotOpts.dotFactor = 0.5;
        state = incomingDamage(state, { [element]: ailment.magnitude * active }, null, dotOpts).state;
      }
      const remaining = ailment.duration - dt;
      if (remaining > 0) {
        const kept = { ...ailment, duration: remaining };
        if (hasKeystone(state, 'letheShade') && typeof ailment.age === 'number') kept.age = ailment.age + dt;
        nextAilments.push(kept);
      }
    }
    const resources = {};
    for (const key of ['life', 'mana', 'energyShield']) {
      const pool = state.resources[key], rate = state.regeneration[key];
      resources[key] = { max: pool.max, current: clamp(pool.current + rate * dt, 0, pool.max) };
    }
    return { ...state, resources, ailments: nextAilments };
  }

  return Object.freeze({
    ELEMENTS, AILMENTS, CHARGE_TYPES, KEYSTONE_IDS,
    SOURCE_QUALIFIERS, WEAPON_QUALIFIERS, CONTEXT_QUALIFIERS, COMPOUND_QUALIFIERS,
    createCombatant, getAilmentModifiers, hitChance, chargeBonuses, calculateDamage,
    hitQualifiers, matchQualified, convertComponents, mergeConversionMaps,
    applyAilment, removeAilment, addCharge, consumeCharge, resolveHit, tickCombatant
  });
});
