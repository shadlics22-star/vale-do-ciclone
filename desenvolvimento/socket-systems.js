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
  if (root) root.ValeSocketSystems = api;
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
    attachSocketLayout
  });
});
