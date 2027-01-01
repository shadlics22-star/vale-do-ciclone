(function (root, factory) {
  'use strict';
  const gems = (() => {
    if (typeof module === 'object' && module.exports) {
      try { return require('./gem-items.js'); } catch (e) { /* fall through */ }
    }
    return root ? root.ValeGemItems : null;
  })();
  const equip = (() => {
    if (typeof module === 'object' && module.exports) {
      try { return require('./equipment-bases.js'); } catch (e) { /* fall through */ }
    }
    return root ? root.ValeEquipmentBases : null;
  })();
  const api = factory(gems, equip);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) {
    root.ValeSocketSystems = api;
    // Ready-to-use singleton for the interface (Caio's screens); Fase 6B
    // may swap it for an api bound to the game's save state via
    // ValeSocketSystems.createGemApi(state).
    if (api.createGemApi) root.valeGemAPI = api.createGemApi();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (GemItems, Equip) {
  'use strict';

  // Socket colors + links, Fase 6A: the CLASSIC Path of Exile 1 model
  // (Vini's decision, 27/12/2026 — mandatory color match, NOT the 3.29
  // white-by-default model):
  //
  // - Every socket of an item has a COLOR rolled at item generation:
  //   red / green / blue, weighted by the attribute affinity of the item's
  //   base; a WHITE socket (accepts any gem color) is rare: 1% per socket.
  // - Sockets are partitioned into LINKED GROUPS at generation. A support
  //   gem only affects an active gem socketed in the SAME group of the
  //   SAME item (rules in the second half of this module).
  //
  // COLOR WEIGHT MODEL (documented approximation): GGG never published the
  // exact formula; community calculators (Siveran/Vorici) model the weight
  // of a color as proportional to the item's attribute REQUIREMENT for
  // that attribute, with a floor so off-colors stay possible. We use:
  //   weight(color) = requirement(color) + 20
  // Requirements are derived from the base class affinity table below:
  // affinity 2 (primary) -> requirement 20 + 10*(tier-1)  (20/30/40)
  // affinity 1 (secondary) -> half of that                (10/15/20)
  // affinity 0 -> 0 (weight = the 20 floor)
  // Example (tier-1 one-hand sword, FOR primary / DES secondary):
  //   weights R 40 / G 30 / B 20 -> 44.4% / 33.3% / 22.2% (before the 1%
  //   white roll, which is checked first).
  //
  // LINK MODEL (documented approximation): sockets are generated in a row;
  // each next socket joins the current group with a chance that falls as
  // the group grows: 55% / 45% / 35% / 25% / 15% (extending a group of
  // 1/2/3/4/5). A full 6-link therefore lands at 0.55*0.45*0.35*0.25*0.15
  // ~= 0.32% of 6-socket items — rare, like PoE's, without copying its
  // orb economy.
  //
  // PERSISTED SHAPE (written onto the item by attachSocketLayout; the game
  // wiring in Fase 6B saves/loads these fields):
  //   item.socketColors : ['red'|'green'|'blue'|'white', ...]  (length = socketCount)
  //   item.socketGroups : [[0,1],[2], ...]  (partition of socket indexes)
  //   item.socketedGems : [gemUid | null, ...]                 (length = socketCount)
  //
  // LEGACY ITEMS (pre-6A saves have socketCount but no layout): the layout
  // is rolled ONCE on load by ensureSocketLayout/attachSocketLayout and
  // then persisted — saves never break: any item valid today stays valid,
  // 0-socket items get empty arrays, and an already-valid persisted layout
  // is returned untouched (idempotent). A CORRUPT persisted layout is
  // regenerated and its socketed gems are detached (returned to the
  // caller), never silently deleted.

  const WHITE_SOCKET_CHANCE = 0.01;
  const COLOR_WEIGHT_FLOOR = 20;
  const LINK_CHANCES = Object.freeze([0.55, 0.45, 0.35, 0.25, 0.15]);
  const SOCKET_COLORS = Object.freeze(['red', 'green', 'blue', 'white']);

  // Mirrors SOCKET_RANGES/defaultSocketCount in index.html (the minimum of
  // the slot range; the Ciclone sword base-0 is the fixed 6 exception).
  const SLOT_SOCKET_MIN = Object.freeze({
    sword: 1, offhand: 1, head: 1, body: 1, legs: 1, hands: 1, feet: 1,
    waist: 0, neck: 0, ring: 0
  });

  // Attribute affinity per equipment base class (equipment-bases classId):
  // 2 = primary, 1 = secondary, 0 = none. Mirrors the classic PoE base
  // families (axes/maces pure FOR, wands pure INT, sceptres FOR/INT,
  // daggers DES/INT, swords FOR/DES, armour pieces mixed/neutral).
  const CLASS_AFFINITY = Object.freeze({
    'espadas-1h': Object.freeze({ red: 2, green: 1, blue: 0 }),
    'estocadas': Object.freeze({ red: 0, green: 2, blue: 0 }),
    'machados-1h': Object.freeze({ red: 2, green: 0, blue: 0 }),
    'macas-1h': Object.freeze({ red: 2, green: 0, blue: 0 }),
    'cetros': Object.freeze({ red: 1, green: 0, blue: 2 }),
    'adagas': Object.freeze({ red: 0, green: 2, blue: 1 }),
    'adagas-runicas': Object.freeze({ red: 0, green: 1, blue: 2 }),
    'garras': Object.freeze({ red: 0, green: 2, blue: 1 }),
    'varinhas': Object.freeze({ red: 0, green: 0, blue: 2 }),
    'espadas-2h': Object.freeze({ red: 2, green: 1, blue: 0 }),
    'machados-2h': Object.freeze({ red: 2, green: 0, blue: 0 }),
    'macas-2h': Object.freeze({ red: 2, green: 0, blue: 0 }),
    'cajados': Object.freeze({ red: 1, green: 0, blue: 2 }),
    'cajados-guerra': Object.freeze({ red: 2, green: 1, blue: 0 }),
    'arcos': Object.freeze({ red: 0, green: 2, blue: 0 }),
    'escudos': Object.freeze({ red: 2, green: 0, blue: 0 }),
    'aljavas': Object.freeze({ red: 0, green: 2, blue: 0 }),
    'elmos': Object.freeze({ red: 1, green: 1, blue: 1 }),
    'armaduras': Object.freeze({ red: 2, green: 0, blue: 0 }),
    'luvas': Object.freeze({ red: 1, green: 1, blue: 1 }),
    'botas': Object.freeze({ red: 0, green: 2, blue: 0 }),
    'calcas': Object.freeze({ red: 1, green: 1, blue: 1 }),
    'cintos': Object.freeze({ red: 0, green: 0, blue: 0 }),
    'aneis': Object.freeze({ red: 0, green: 0, blue: 0 }),
    'amuletos': Object.freeze({ red: 0, green: 0, blue: 0 })
  });

  // Fallback when neither base class nor base def is known (slot-level).
  const SLOT_AFFINITY = Object.freeze({
    sword: Object.freeze({ red: 2, green: 1, blue: 0 }),
    offhand: Object.freeze({ red: 2, green: 0, blue: 0 }),
    head: Object.freeze({ red: 1, green: 1, blue: 1 }),
    body: Object.freeze({ red: 2, green: 0, blue: 0 }),
    legs: Object.freeze({ red: 1, green: 1, blue: 1 }),
    hands: Object.freeze({ red: 1, green: 1, blue: 1 }),
    feet: Object.freeze({ red: 0, green: 2, blue: 0 }),
    waist: Object.freeze({ red: 0, green: 0, blue: 0 }),
    neck: Object.freeze({ red: 0, green: 0, blue: 0 }),
    ring: Object.freeze({ red: 0, green: 0, blue: 0 })
  });

  const deepFreeze = value => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      for (const key of Object.keys(value)) deepFreeze(value[key]);
      Object.freeze(value);
    }
    return value;
  };

  const randOf = options => (options && typeof options.random === 'function' ? options.random : Math.random);

  function affinityForClass(classId) {
    return CLASS_AFFINITY[classId] || null;
  }

  // Affinity resolution order: explicit base def -> item baseId (via the
  // equipment-bases catalog) -> item baseClass -> item slot.
  function affinityForItem(item, baseDef) {
    if (baseDef && baseDef.classId && CLASS_AFFINITY[baseDef.classId]) return CLASS_AFFINITY[baseDef.classId];
    if (item && typeof item === 'object') {
      if (item.baseClass && CLASS_AFFINITY[item.baseClass]) return CLASS_AFFINITY[item.baseClass];
      if (item.baseId && Equip && typeof Equip.getBaseDef === 'function') {
        const def = Equip.getBaseDef(item.baseId);
        if (def && CLASS_AFFINITY[def.classId]) return CLASS_AFFINITY[def.classId];
      }
      if (item.slot && SLOT_AFFINITY[item.slot]) return SLOT_AFFINITY[item.slot];
    }
    return SLOT_AFFINITY.sword;
  }

  function tierOf(item, baseDef) {
    if (baseDef && Number.isInteger(baseDef.tier)) return Math.max(1, baseDef.tier);
    if (item && typeof item.baseId === 'string') {
      const m = /-(\d+)$/.exec(item.baseId);
      if (m) return Math.max(1, parseInt(m[1], 10));
    }
    return 1;
  }

  // { red, green, blue } attribute requirements from affinity + tier.
  function requirementsFor(affinity, tier) {
    const full = 20 + 10 * (Math.max(1, tier || 1) - 1);
    const req = a => (a >= 2 ? full : a === 1 ? full / 2 : 0);
    return Object.freeze({ red: req(affinity.red), green: req(affinity.green), blue: req(affinity.blue) });
  }

  function requirementsForItem(item, baseDef) {
    return requirementsFor(affinityForItem(item, baseDef), tierOf(item, baseDef));
  }

  // weight(color) = requirement(color) + COLOR_WEIGHT_FLOOR.
  function colorWeights(requirements) {
    return Object.freeze({
      red: requirements.red + COLOR_WEIGHT_FLOOR,
      green: requirements.green + COLOR_WEIGHT_FLOOR,
      blue: requirements.blue + COLOR_WEIGHT_FLOOR
    });
  }

  // One socket color: white is rolled FIRST (1%), then the weighted color.
  function rollSocketColor(weights, random) {
    const rand = typeof random === 'function' ? random : Math.random;
    if (rand() < WHITE_SOCKET_CHANCE) return 'white';
    const total = weights.red + weights.green + weights.blue;
    const roll = rand() * total;
    if (roll < weights.red) return 'red';
    if (roll < weights.red + weights.green) return 'green';
    return 'blue';
  }

  // Partition socket indexes into linked groups (see LINK MODEL above).
  function rollLinkGroups(socketCount, random) {
    if (!Number.isInteger(socketCount) || socketCount < 0) {
      throw new RangeError('Socket count must be an integer >= 0: ' + String(socketCount));
    }
    const rand = typeof random === 'function' ? random : Math.random;
    if (socketCount === 0) return Object.freeze([]);
    const groups = [];
    let current = [0];
    for (let i = 1; i < socketCount; i++) {
      const chance = LINK_CHANCES[Math.min(current.length - 1, LINK_CHANCES.length - 1)];
      if (rand() < chance) current.push(i);
      else { groups.push(current); current = [i]; }
    }
    groups.push(current);
    return deepFreeze(groups);
  }

  function groupIdsFor(groups, socketCount) {
    const out = new Array(socketCount).fill(-1);
    groups.forEach((group, gi) => { for (const idx of group) out[idx] = gi; });
    return Object.freeze(out);
  }

  // Full layout roll for an item: colors (weighted) + link groups.
  // Returns frozen { socketCount, colors, groups, groupOf }.
  function rollSocketLayout(item, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const socketCount = socketCountOf(item, opts);
    const weights = colorWeights(requirementsForItem(item, opts.baseDef));
    const rand = randOf(opts);
    const colors = [];
    for (let i = 0; i < socketCount; i++) colors.push(rollSocketColor(weights, rand));
    const groups = rollLinkGroups(socketCount, rand);
    return deepFreeze({ socketCount, colors, groups, groupOf: groupIdsFor(groups, socketCount) });
  }

  // The item's socket count: persisted socketCount wins; otherwise mirror
  // index.html's defaultSocketCount (base-0 = 6; base def minimum; slot
  // minimum).
  function socketCountOf(item, options) {
    if (!item || typeof item !== 'object') throw new TypeError('Item required');
    if (Number.isInteger(item.socketCount) && item.socketCount >= 0 && item.socketCount <= 6) return item.socketCount;
    if (item.id === 'base-0') return 6;
    const opts = options && typeof options === 'object' ? options : {};
    const def = opts.baseDef || (item.baseId && Equip ? Equip.getBaseDef(item.baseId) : null);
    if (def && Array.isArray(def.sockets)) return def.sockets[0];
    return SLOT_SOCKET_MIN[item.slot] !== undefined ? SLOT_SOCKET_MIN[item.slot] : 0;
  }

  function isValidLayout(item) {
    const n = item && Number.isInteger(item.socketCount) ? item.socketCount : null;
    if (n === null || n < 0 || n > 6) return false;
    if (!Array.isArray(item.socketColors) || item.socketColors.length !== n) return false;
    if (!item.socketColors.every(c => SOCKET_COLORS.includes(c))) return false;
    if (!Array.isArray(item.socketGroups)) return false;
    const seen = new Set();
    for (const group of item.socketGroups) {
      if (!Array.isArray(group) || !group.length) return false;
      for (const idx of group) {
        if (!Number.isInteger(idx) || idx < 0 || idx >= n || seen.has(idx)) return false;
        seen.add(idx);
      }
    }
    if (seen.size !== n) return false;
    if (!Array.isArray(item.socketedGems) || item.socketedGems.length !== n) return false;
    if (!item.socketedGems.every(g => g === null || (typeof g === 'string' && g.length > 0))) return false;
    return true;
  }

  // Read an item's layout, generating (NOT persisting) when missing or
  // corrupt. Returns { layout, generated, detached } — `detached` lists gem
  // uids that a corrupt layout had socketed (caller returns them to the
  // bag); it is empty whenever the persisted layout was valid.
  function ensureSocketLayout(item, options) {
    if (!item || typeof item !== 'object') throw new TypeError('Item required');
    const count = socketCountOf(item, options);
    const probe = { ...item, socketCount: count };
    if (isValidLayout(probe)) {
      const groups = deepFreeze(probe.socketGroups.map(g => g.slice()));
      return deepFreeze({
        layout: { socketCount: count, colors: probe.socketColors.slice(), groups, groupOf: groupIdsFor(groups, count), socketedGems: probe.socketedGems.slice() },
        generated: false,
        detached: []
      });
    }
    const hadGems = Array.isArray(item.socketedGems) ? item.socketedGems.filter(g => typeof g === 'string' && g) : [];
    const rolled = rollSocketLayout({ ...item, socketCount: count }, options);
    return deepFreeze({
      layout: { socketCount: count, colors: rolled.colors, groups: rolled.groups, groupOf: rolled.groupOf, socketedGems: new Array(count).fill(null) },
      generated: true,
      detached: hadGems
    });
  }

  // Persist the ensured layout onto the item (mutates and returns the item).
  // Idempotent: a valid persisted layout is left exactly as it was.
  function attachSocketLayout(item, options) {
    const { layout, generated, detached } = ensureSocketLayout(item, options);
    item.socketCount = layout.socketCount;
    item.socketColors = layout.colors.slice();
    item.socketGroups = layout.groups.map(g => g.slice());
    item.socketedGems = layout.socketedGems.slice();
    return { item, generated, detached };
  }

  // ---------------------------------------------------------------------
  // Socketing RULES (classic model): a gem only enters a socket of its own
  // color or a white socket; socketing/unsocketing is free and unlimited
  // (PoE rule); a support only affects actives in the SAME linked group of
  // the SAME item; duplicated supports in a group count once — the highest
  // level copy. An active with no linked support resolves at its base.
  // All rule functions are pure: they return new arrays/objects and throw
  // stable errors, they never mutate the layout they receive.
  // ---------------------------------------------------------------------

  function requireGems() {
    if (!GemItems) throw new Error('ValeGemItems module is required for gem socketing rules');
    return GemItems;
  }

  function canSocketGem(socketColor, gemDef) {
    if (!SOCKET_COLORS.includes(socketColor)) throw new TypeError('Unknown socket color: ' + String(socketColor));
    if (!gemDef || typeof gemDef.color !== 'string') throw new TypeError('Gem def required');
    return socketColor === 'white' || socketColor === gemDef.color;
  }

  function checkSocketIndex(layout, socketIdx) {
    const n = layout && Array.isArray(layout.socketedGems) ? layout.socketedGems.length : 0;
    if (!Number.isInteger(socketIdx) || socketIdx < 0 || socketIdx >= n) {
      throw new RangeError('Socket index out of range: ' + String(socketIdx));
    }
  }

  // Returns a NEW socketedGems array with the gem placed, or throws.
  function socketGem(layout, socketIdx, gemInstance) {
    const G = requireGems();
    checkSocketIndex(layout, socketIdx);
    if (!gemInstance || typeof gemInstance.uid !== 'string') throw new TypeError('Gem instance required');
    const def = G.getGemDef(gemInstance.defId);
    if (layout.socketedGems[socketIdx] !== null) throw new TypeError('Socket already occupied: ' + String(socketIdx));
    if (layout.socketedGems.includes(gemInstance.uid)) throw new TypeError('Gem already socketed in this item: ' + gemInstance.uid);
    const color = layout.colors[socketIdx];
    if (!canSocketGem(color, def)) {
      throw new TypeError('Gem color ' + def.color + ' does not fit ' + color + ' socket');
    }
    const next = layout.socketedGems.slice();
    next[socketIdx] = gemInstance.uid;
    return Object.freeze(next);
  }

  // Returns a NEW socketedGems array with the socket emptied, or throws.
  function unsocketGem(layout, socketIdx) {
    checkSocketIndex(layout, socketIdx);
    if (layout.socketedGems[socketIdx] === null) throw new TypeError('Socket is empty: ' + String(socketIdx));
    const next = layout.socketedGems.slice();
    next[socketIdx] = null;
    return Object.freeze(next);
  }

  // The supports of one group that ACTUALLY apply to an active: same group,
  // tag restrictions satisfied, duplicates collapsed to the highest level.
  function linkedSupportsFor(activeInstance, groupInstances) {
    const G = requireGems();
    const activeDef = G.getGemDef(activeInstance && activeInstance.defId);
    if (activeDef.kind !== 'active') throw new TypeError('Not an active gem: ' + String(activeInstance && activeInstance.defId));
    const best = new Map();
    for (const inst of groupInstances || []) {
      if (!inst || inst.uid === activeInstance.uid) continue;
      const def = G.getGemDef(inst.defId);
      if (def.kind !== 'support') continue;
      if (!G.supportAppliesTo(def, activeDef)) continue;
      const current = best.get(def.id);
      if (!current || inst.level > current.level) best.set(def.id, inst);
    }
    return Object.freeze([...best.values()]);
  }

  // Resolve one active gem against the instances of its linked group.
  // Aggregation mirrors gem-systems (increased summed, more multiplied,
  // hits = max, onKillHeal summed) over gem-items' level/quality-scaled
  // modifiers; with the five legacy supports at level 1 / quality 0 the
  // numbers equal gem-systems.resolveSkill with the sword equipped (the
  // legacy sword gating does not apply here — the item IS the carrier).
  function resolveActiveSkill(activeInstance, groupInstances) {
    const G = requireGems();
    const activeDef = G.getGemDef(activeInstance && activeInstance.defId);
    if (activeDef.kind !== 'active') throw new TypeError('Not an active gem: ' + String(activeInstance && activeInstance.defId));
    const supports = linkedSupportsFor(activeInstance, groupInstances);
    let areaIncreased = 0, rateIncreased = 0, damageIncreased = 0, onKillHeal = 0;
    let hits = activeDef.base.hits;
    let manaMultiplier = 1;
    const moreFactors = [];
    // Catalogo v1: acumuladores das chaves novas de suporte (ver
    // mergeGemEffect). durationIncreased fica fora do effect porque o
    // consumidor e o fator de duracao da RESOLUCAO, nao um mapa de golpe.
    let durationIncreased = 0;
    const extra = { conversion: null, gainAsExtra: null, ailmentBonus: null, critChance: 0, critMultiplier: 0, leechLife: 0, leechMana: 0, projectiles: 0 };
    for (const inst of supports) {
      const def = G.getGemDef(inst.defId);
      manaMultiplier *= def.manaMultiplier;
      const m = G.effectiveModifiers(inst);
      if (m.areaIncreased) areaIncreased += m.areaIncreased;
      if (m.rateIncreased) rateIncreased += m.rateIncreased;
      if (m.damageIncreased) damageIncreased += m.damageIncreased;
      if (m.onKillHeal) onKillHeal += m.onKillHeal;
      if (m.hits) hits = Math.max(hits, m.hits);
      if (m.perHitMore !== undefined) moreFactors.push(m.perHitMore);
      if (m.projectiles) extra.projectiles += m.projectiles;
      if (m.criticalChance) extra.critChance += m.criticalChance;
      if (m.criticalMultiplier) extra.critMultiplier += m.criticalMultiplier;
      if (m.leechLife) extra.leechLife += m.leechLife;
      if (m.leechMana) extra.leechMana += m.leechMana;
      if (m.durationIncreased) durationIncreased += m.durationIncreased;
      if (m.conversion) extra.conversion = mergeElementMaps(extra.conversion, m.conversion);
      if (m.gainAsExtra) extra.gainAsExtra = mergeElementMaps(extra.gainAsExtra, m.gainAsExtra);
      if (m.ailmentChance) {
        extra.ailmentBonus = extra.ailmentBonus || {};
        for (const type of Object.keys(m.ailmentChance)) extra.ailmentBonus[type] = (extra.ailmentBonus[type] || 0) + m.ailmentChance[type];
      }
    }
    let perHitFactor = activeDef.base.perHitFactor;
    for (const factor of moreFactors) perHitFactor *= factor;
    const base = activeDef.base;
    const resolved = {
      gemUid: activeInstance.uid,
      defId: activeDef.id,
      level: activeInstance.level,
      area: base.area * (1 + areaIncreased),
      rate: base.rate * (1 + rateIncreased),
      damage: base.damage * (1 + damageIncreased),
      hits,
      perHitFactor,
      onKillHeal: base.onKillHeal + onKillHeal,
      manaCost: activeDef.manaCost * manaMultiplier,
      manaMultiplier,
      supports: Object.freeze(supports.map(inst => inst.uid)),
      supportDefs: Object.freeze(supports.map(inst => inst.defId))
    };
    // Catalogo de Gemas v1: o `effect` resolvido da skill. Comeca como a
    // copia do effect DECLARADO da ativa (gem-items) e absorve as chaves
    // novas dos suportes linkados: conversion/gainAsExtra somam por
    // destino, ailmentChance soma por tipo de ailment, crit/leech/
    // projectiles somam, durationIncreased vira durationFactor. Skills
    // legadas (sem effect e sem essas chaves) NAO ganham o campo — a
    // forma resolvida delas segue byte a byte a de antes.
    const effect = mergeGemEffect(activeDef.effect, extra);
    if (effect) resolved.effect = effect;
    if (extra.projectiles > 0) resolved.projectiles = ((activeDef.effect && activeDef.effect.projectiles) || 0) + extra.projectiles;
    if (durationIncreased) resolved.durationFactor = 1 + durationIncreased;
    return deepFreeze(resolved);
  }

  // Soma dois mapas elemento->{elemento: fracao} (conversao/ganho-extra):
  // fracoes do mesmo destino somam; o teto de 100% por origem continua
  // sendo do convertComponents do combat-systems, na composicao do golpe.
  function mergeElementMaps(a, b) {
    const out = {};
    for (const map of [a, b]) {
      if (!map || typeof map !== 'object') continue;
      for (const from of Object.keys(map)) {
        const dests = map[from];
        if (!dests || typeof dests !== 'object') continue;
        out[from] = out[from] || {};
        for (const to of Object.keys(dests)) {
          const f = dests[to];
          if (typeof f === 'number' && Number.isFinite(f)) out[from][to] = (out[from][to] || 0) + f;
        }
      }
    }
    return out;
  }

  // Monta o effect resolvido (ver resolveActiveSkill). Retorna null
  // quando nem a ativa nem os suportes declaram nada — o caso legado.
  function mergeGemEffect(defEffect, extra) {
    const src = defEffect && typeof defEffect === 'object' ? defEffect : null;
    const hasExtra = extra.conversion || extra.gainAsExtra || extra.ailmentBonus ||
      extra.critChance || extra.critMultiplier || extra.leechLife || extra.leechMana;
    if (!src && !hasExtra) return null;
    const out = src ? JSON.parse(JSON.stringify(src)) : {};
    if (extra.conversion) out.conversion = mergeElementMaps(out.conversion, extra.conversion);
    if (extra.gainAsExtra) out.gainAsExtra = mergeElementMaps(out.gainAsExtra, extra.gainAsExtra);
    if (extra.ailmentBonus) {
      out.ailmentBonus = out.ailmentBonus || {};
      for (const type of Object.keys(extra.ailmentBonus)) out.ailmentBonus[type] = (out.ailmentBonus[type] || 0) + extra.ailmentBonus[type];
    }
    if (extra.critChance || extra.critMultiplier) {
      const crit = out.crit || { chance: 0, multiplier: 0 };
      out.crit = { chance: crit.chance + extra.critChance, multiplier: crit.multiplier + extra.critMultiplier };
    }
    if (extra.leechLife || extra.leechMana) {
      const leech = out.leech || { life: 0, mana: 0 };
      out.leech = { life: (leech.life || 0) + extra.leechLife, mana: (leech.mana || 0) + extra.leechMana };
    }
    return out;
  }

  // Resolve every active in a layout (from ensureSocketLayout) against a
  // uid -> instance map (Map or plain object).
  function resolveSocketedSkills(layout, gemsByUid) {
    const G = requireGems();
    if (!layout || !Array.isArray(layout.groups) || !Array.isArray(layout.socketedGems)) {
      throw new TypeError('Socket layout required');
    }
    const byUid = gemsByUid instanceof Map ? gemsByUid : new Map(Object.entries(gemsByUid || {}));
    const results = [];
    for (const group of layout.groups) {
      const instances = [];
      for (const idx of group) {
        const uid = layout.socketedGems[idx];
        if (uid === null || uid === undefined) continue;
        const inst = byUid.get(uid);
        if (!inst) throw new TypeError('Unknown gem instance id: ' + String(uid));
        instances.push(inst);
      }
      for (const inst of instances) {
        if (G.getGemDef(inst.defId).kind === 'active') results.push(resolveActiveSkill(inst, instances));
      }
    }
    return deepFreeze(results);
  }

  // ---------------------------------------------------------------------
  // valeGemAPI: the stateful facade the interface (Caio) consumes. It owns
  // a MINIMAL state (registered items + gem instances + the unsocketed
  // inventory) so the screens can be built and tested now; Fase 6B plugs
  // the same facade onto the game's real state/save (createGemApi(state)
  // with state = { items: Map, gems: Map, inventory: [], nextGemSeq }).
  // Signatures match the contract: socketGem(itemId, socketIdx, gemId),
  // unsocketGem(itemId, socketIdx), getItemSockets(itemId),
  // getGemInventory(). Every error is a stable TypeError/RangeError.
  // ---------------------------------------------------------------------

  function createGemState() {
    return { items: new Map(), gems: new Map(), inventory: [], nextGemSeq: 1 };
  }

  function createGemApi(state) {
    const G = requireGems();
    const st = state || createGemState();

    function getItem(itemId) {
      const item = st.items.get(itemId);
      if (!item) throw new TypeError('Unknown item id: ' + String(itemId));
      return item;
    }

    function getGem(gemUid) {
      const gem = st.gems.get(gemUid);
      if (!gem) throw new TypeError('Unknown gem instance id: ' + String(gemUid));
      return gem;
    }

    function describeGem(inst) {
      const def = G.getGemDef(inst.defId);
      return Object.freeze({
        uid: inst.uid, defId: inst.defId, name: def.name, kind: inst.kind, color: inst.color,
        level: inst.level, xp: inst.xp, quality: inst.quality
      });
    }

    function layoutOf(item) {
      return {
        colors: item.socketColors,
        groups: item.socketGroups,
        groupOf: groupIdsFor(item.socketGroups, item.socketCount),
        socketedGems: item.socketedGems
      };
    }

    function snapshot(item) {
      const groupOf = groupIdsFor(item.socketGroups, item.socketCount);
      return deepFreeze({
        itemId: item.id,
        socketCount: item.socketCount,
        sockets: item.socketColors.map((color, i) => {
          const uid = item.socketedGems[i];
          return { index: i, color, group: groupOf[i], gem: uid ? describeGem(getGem(uid)) : null };
        })
      });
    }

    function findSocketedAt(gemUid) {
      for (const item of st.items.values()) {
        const idx = item.socketedGems.indexOf(gemUid);
        if (idx !== -1) return { item, socketIdx: idx };
      }
      return null;
    }

    const api = {
      state: st,

      // Register an item (ensures its socket layout; detached gems from a
      // corrupt layout return to the inventory). `options.random` is the
      // injectable RNG used when a layout has to be rolled.
      registerItem(item, options) {
        if (!item || typeof item.id !== 'string' || !item.id) throw new TypeError('Item with an id required');
        if (st.items.has(item.id)) throw new TypeError('Item already registered: ' + item.id);
        const { detached } = attachSocketLayout(item, options);
        st.items.set(item.id, item);
        for (const uid of detached) if (st.gems.has(uid) && !st.inventory.includes(uid)) st.inventory.push(uid);
        return snapshot(item);
      },

      // Create a gem instance straight into the unsocketed inventory
      // (drops/rewards call this in Fase 6B; tests and the UI use it now).
      addGem(defId, options) {
        const opts = options && typeof options === 'object' ? options : {};
        let uid = opts.uid;
        if (uid === undefined) {
          do { uid = 'gem-' + (st.nextGemSeq++); } while (st.gems.has(uid));
        } else if (st.gems.has(uid)) {
          throw new TypeError('Duplicate gem instance id: ' + String(uid));
        }
        const inst = G.createGemInstance(defId, { ...opts, uid });
        st.gems.set(uid, inst);
        st.inventory.push(uid);
        return describeGem(inst);
      },

      socketGem(itemId, socketIdx, gemUid) {
        const item = getItem(itemId);
        const gem = getGem(gemUid);
        if (findSocketedAt(gemUid)) throw new TypeError('Gem already socketed: ' + String(gemUid));
        const invIdx = st.inventory.indexOf(gemUid);
        if (invIdx === -1) throw new TypeError('Gem not in inventory: ' + String(gemUid));
        item.socketedGems = socketGem(layoutOf(item), socketIdx, gem).slice();
        st.inventory.splice(invIdx, 1);
        return snapshot(item);
      },

      unsocketGem(itemId, socketIdx) {
        const item = getItem(itemId);
        const uid = Number.isInteger(socketIdx) ? item.socketedGems[socketIdx] : undefined;
        item.socketedGems = unsocketGem(layoutOf(item), socketIdx).slice();
        st.inventory.push(uid);
        return snapshot(item);
      },

      getItemSockets(itemId) {
        return snapshot(getItem(itemId));
      },

      getGemInventory() {
        return deepFreeze(st.inventory.map(uid => describeGem(getGem(uid))));
      },

      resolveItem(itemId) {
        const item = getItem(itemId);
        return resolveSocketedSkills(layoutOf(item), st.gems);
      },

      // Character xp hook (Fase 6B calls this from the xp pipeline): every
      // SOCKETED gem gains 10% of the gain; unsocketed gems gain nothing.
      // Returns the level-ups that happened.
      grantCharacterXp(characterXpGain) {
        const share = G.socketedXpShare(characterXpGain);
        const levelUps = [];
        if (share > 0) {
          for (const item of st.items.values()) {
            for (const uid of item.socketedGems) {
              if (!uid) continue;
              const result = G.gainGemXp(getGem(uid), share);
              if (result.gem !== st.gems.get(uid)) st.gems.set(uid, result.gem);
              if (result.toLevel > result.fromLevel) {
                levelUps.push(Object.freeze({ gemUid: uid, itemId: item.id, fromLevel: result.fromLevel, toLevel: result.toLevel }));
              }
            }
          }
        }
        return deepFreeze(levelUps);
      }
    };
    return Object.freeze(api);
  }

  return Object.freeze({
    WHITE_SOCKET_CHANCE,
    COLOR_WEIGHT_FLOOR,
    LINK_CHANCES,
    SOCKET_COLORS,
    CLASS_AFFINITY,
    SLOT_AFFINITY,
    affinityForClass,
    affinityForItem,
    requirementsFor,
    requirementsForItem,
    colorWeights,
    rollSocketColor,
    rollLinkGroups,
    groupIdsFor,
    rollSocketLayout,
    socketCountOf,
    isValidLayout,
    ensureSocketLayout,
    attachSocketLayout,
    canSocketGem,
    socketGem,
    unsocketGem,
    linkedSupportsFor,
    resolveActiveSkill,
    resolveSocketedSkills,
    createGemState,
    createGemApi
  });
});
