(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ValeEquipmentBases = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Equipment base catalog, Fase 3: the CLASS STRUCTURE follows the Path of
  // Exile 1 classification (one-hand / two-hand weapons, off-hand, armour,
  // jewellery), but every base NAME is original to Vale do Ciclone — no GGG
  // base names are reused. Socket ranges are exactly Vini's table
  // (26/12/2026): 1H 1-3, 2H 1-6, off-hand 1-3, helmet/pants/gloves/boots
  // 1-4, body armour 1-6, belt/ring/amulet 0.
  //
  // Slot mapping onto the game's existing slots: every weapon (1H or 2H)
  // equips into the main-hand slot 'sword' and is distinguished by `hands`;
  // shields/quivers use the new 'offhand' slot; 'legs' (calça) is our own
  // slot — PoE has no pants — and is kept.
  //
  // Numbers are calibrated against the drops the game generates today
  // (common sword drop = 3 dmg, body = 9 hp, head/belt = 6 hp, others = 4):
  // tier-1 bases match today's common drops, higher tiers scale past them.

  const CLASS_DEFS = Object.freeze([
    // One-hand weapons (slot 'sword', hands 1, sockets 1-3)
    { id: 'espadas-1h', label: 'Espadas de uma mão', kind: 'weapon1h', slot: 'sword', hands: 1, sockets: [1, 3] },
    { id: 'estocadas', label: 'Espadas de estocada', kind: 'weapon1h', slot: 'sword', hands: 1, sockets: [1, 3] },
    { id: 'machados-1h', label: 'Machados de uma mão', kind: 'weapon1h', slot: 'sword', hands: 1, sockets: [1, 3] },
    { id: 'macas-1h', label: 'Maças de uma mão', kind: 'weapon1h', slot: 'sword', hands: 1, sockets: [1, 3] },
    { id: 'cetros', label: 'Cetros', kind: 'weapon1h', slot: 'sword', hands: 1, sockets: [1, 3] },
    { id: 'adagas', label: 'Adagas', kind: 'weapon1h', slot: 'sword', hands: 1, sockets: [1, 3] },
    { id: 'adagas-runicas', label: 'Adagas rúnicas', kind: 'weapon1h', slot: 'sword', hands: 1, sockets: [1, 3] },
    { id: 'garras', label: 'Garras', kind: 'weapon1h', slot: 'sword', hands: 1, sockets: [1, 3] },
    { id: 'varinhas', label: 'Varinhas', kind: 'weapon1h', slot: 'sword', hands: 1, sockets: [1, 3] },
    // Two-hand weapons (slot 'sword', hands 2, sockets 1-6)
    { id: 'espadas-2h', label: 'Espadas de duas mãos', kind: 'weapon2h', slot: 'sword', hands: 2, sockets: [1, 6] },
    { id: 'machados-2h', label: 'Machados de duas mãos', kind: 'weapon2h', slot: 'sword', hands: 2, sockets: [1, 6] },
    { id: 'macas-2h', label: 'Maças de duas mãos', kind: 'weapon2h', slot: 'sword', hands: 2, sockets: [1, 6] },
    { id: 'cajados', label: 'Cajados', kind: 'weapon2h', slot: 'sword', hands: 2, sockets: [1, 6] },
    { id: 'cajados-guerra', label: 'Cajados de guerra', kind: 'weapon2h', slot: 'sword', hands: 2, sockets: [1, 6] },
    { id: 'arcos', label: 'Arcos', kind: 'weapon2h', slot: 'sword', hands: 2, sockets: [1, 6] },
    // Off-hand (slot 'offhand', hands 'offhand', sockets 1-3)
    { id: 'escudos', label: 'Escudos', kind: 'offhand', slot: 'offhand', hands: 'offhand', sockets: [1, 3] },
    { id: 'aljavas', label: 'Aljavas', kind: 'offhand', slot: 'offhand', hands: 'offhand', sockets: [1, 3], requiresBow: true },
    // Armour (helmet/body/gloves/boots + our own pants slot)
    { id: 'elmos', label: 'Elmos', kind: 'armor', slot: 'head', hands: null, sockets: [1, 4] },
    { id: 'armaduras', label: 'Armaduras de corpo', kind: 'armor', slot: 'body', hands: null, sockets: [1, 6] },
    { id: 'luvas', label: 'Luvas', kind: 'armor', slot: 'hands', hands: null, sockets: [1, 4] },
    { id: 'botas', label: 'Botas', kind: 'armor', slot: 'feet', hands: null, sockets: [1, 4] },
    { id: 'calcas', label: 'Calças', kind: 'armor', slot: 'legs', hands: null, sockets: [1, 4] },
    // Jewellery (no sockets, per Vini's table)
    { id: 'cintos', label: 'Cintos', kind: 'jewelry', slot: 'waist', hands: null, sockets: [0, 0] },
    { id: 'aneis', label: 'Anéis', kind: 'jewelry', slot: 'ring', hands: null, sockets: [0, 0] },
    { id: 'amuletos', label: 'Amuletos', kind: 'jewelry', slot: 'neck', hands: null, sockets: [0, 0] }
  ].map(def => Object.freeze({ ...def, sockets: Object.freeze(def.sockets.slice()) })));

  const classById = new Map(CLASS_DEFS.map(def => [def.id, def]));

  // Base rows per class: [name, short, stats] in tier order 1, 2, 3.
  // Weapon stats: { dmg: [min, max], speed } — quivers: { dmg: [min, max] }.
  // Armour stats: { defense } (+ dmg for gloves, + move for boots);
  // shields: { armor, block }; jewellery: { life, dmg }.
  // Base ids are derived: '<classId>-<tier>'.
  const BASE_ROWS = {
    'espadas-1h': [
      ['Lâmina do Riacho', 'Lâm. Riacho', { dmg: [2, 4], speed: 1.3 }],
      ['Sabre da Serra', 'Sabre Serra', { dmg: [4, 7], speed: 1.3 }],
      ['Espada do Vendaval', 'Esp. Vendaval', { dmg: [7, 12], speed: 1.3 }]
    ],
    'estocadas': [
      ['Estoque da Bruma', 'Est. Bruma', { dmg: [2, 4], speed: 1.5 }],
      ['Agulha do Rio', 'Agulha Rio', { dmg: [3, 6], speed: 1.5 }],
      ['Furador do Ciclone', 'Fur. Ciclone', { dmg: [6, 10], speed: 1.5 }]
    ],
    'machados-1h': [
      ['Machadinha de Lenha', 'Mach. Lenha', { dmg: [3, 5], speed: 1.2 }],
      ['Cutelo da Pedreira', 'Cut. Pedreira', { dmg: [5, 8], speed: 1.2 }],
      ['Machado do Trovão Baixo', 'Mach. Trovão', { dmg: [8, 13], speed: 1.2 }]
    ],
    'macas-1h': [
      ['Clava de Carvalho', 'Clava Carv.', { dmg: [3, 6], speed: 1.1 }],
      ['Maça da Encosta', 'Maça Encosta', { dmg: [5, 9], speed: 1.1 }],
      ['Maça do Alvorecer', 'Maça Alvor.', { dmg: [9, 15], speed: 1.1 }]
    ],
    'cetros': [
      ['Cetro de Osso', 'Cetro Osso', { dmg: [2, 5], speed: 1.2 }],
      ['Cetro da Maré', 'Cetro Maré', { dmg: [4, 8], speed: 1.2 }],
      ['Cetro do Olho Sereno', 'Cetro Olho', { dmg: [7, 13], speed: 1.2 }]
    ],
    'adagas': [
      ['Faca de Sílex', 'Faca Sílex', { dmg: [1, 4], speed: 1.5 }],
      ['Adaga da Névoa', 'Adaga Névoa', { dmg: [3, 6], speed: 1.5 }],
      ['Punhal do Vento Cortante', 'Punhal Vento', { dmg: [5, 10], speed: 1.5 }]
    ],
    'adagas-runicas': [
      ['Adaga de Runas Gastas', 'Adaga Runas', { dmg: [2, 4], speed: 1.4 }],
      ['Lâmina Inscrita do Rio', 'Lâm. Inscrita', { dmg: [3, 7], speed: 1.4 }],
      ['Adaga do Pacto Antigo', 'Adaga Pacto', { dmg: [6, 11], speed: 1.4 }]
    ],
    'garras': [
      ['Garra de Couro', 'Garra Couro', { dmg: [2, 4], speed: 1.45 }],
      ['Garras do Lince', 'Garras Lince', { dmg: [4, 6], speed: 1.45 }],
      ['Garras da Fera do Bosque', 'Garras Fera', { dmg: [6, 11], speed: 1.45 }]
    ],
    'varinhas': [
      ['Varinha de Salgueiro', 'Var. Salgueiro', { dmg: [2, 5], speed: 1.3 }],
      ['Varinha de Cinza Viva', 'Var. Cinza', { dmg: [4, 8], speed: 1.3 }],
      ['Varinha do Ciclone Preso', 'Var. Ciclone', { dmg: [7, 12], speed: 1.3 }]
    ],
    'espadas-2h': [
      ['Espadão do Vale', 'Espadão Vale', { dmg: [4, 7], speed: 1.15 }],
      ['Montante da Cratera', 'Mont. Cratera', { dmg: [7, 12], speed: 1.15 }],
      ['Lâmina Longa do Vendaval', 'Lâm. Longa', { dmg: [12, 20], speed: 1.15 }]
    ],
    'machados-2h': [
      ['Machado de Guerra da Serra', 'Mach. Guerra', { dmg: [5, 9], speed: 1.05 }],
      ['Machadão da Pedreira', 'Machadão', { dmg: [9, 15], speed: 1.05 }],
      ['Destruidor de Troncos', 'Destr. Troncos', { dmg: [15, 24], speed: 1.05 }]
    ],
    'macas-2h': [
      ['Marreta de Pedra', 'Marreta Pedra', { dmg: [5, 10], speed: 1 }],
      ['Maça Longa da Encosta', 'Maça Longa', { dmg: [9, 16], speed: 1 }],
      ['Esmagador do Bosque Rubro', 'Esmag. Rubro', { dmg: [16, 26], speed: 1 }]
    ],
    'cajados': [
      ['Cajado do Peregrino', 'Caj. Peregrino', { dmg: [4, 8], speed: 1.1 }],
      ['Cajado de Raiz Antiga', 'Caj. Raiz', { dmg: [7, 13], speed: 1.1 }],
      ['Cajado do Rio Profundo', 'Caj. Rio', { dmg: [12, 21], speed: 1.1 }]
    ],
    'cajados-guerra': [
      ['Cajado de Guerra Cinzento', 'Caj. Guerra', { dmg: [4, 8], speed: 1.1 }],
      ['Bordão do Ciclone', 'Bordão Cicl.', { dmg: [8, 14], speed: 1.1 }],
      ['Cajado Marcial da Cratera', 'Caj. Marcial', { dmg: [13, 22], speed: 1.1 }]
    ],
    'arcos': [
      ['Arco Curto de Freixo', 'Arco Curto', { dmg: [3, 7], speed: 1.25 }],
      ['Arco do Caçador do Vale', 'Arco Caçador', { dmg: [6, 12], speed: 1.25 }],
      ['Arco Longo do Vento Alto', 'Arco Longo', { dmg: [10, 19], speed: 1.25 }]
    ],
    'escudos': [
      ['Escudo de Vime', 'Esc. Vime', { armor: 6, block: 0.05 }],
      ['Broquel da Encosta', 'Broquel Enc.', { armor: 10, block: 0.07 }],
      ['Escudo Torre da Cratera', 'Esc. Torre', { armor: 16, block: 0.09 }]
    ],
    'aljavas': [
      ['Aljava de Couro Cru', 'Aljava Couro', { dmg: [1, 2] }],
      ['Aljava do Caçador', 'Aljava Caç.', { dmg: [2, 4] }],
      ['Aljava das Cinzas', 'Aljava Cinzas', { dmg: [4, 6] }]
    ],
    'elmos': [
      ['Capuz de Couro', 'Capuz Couro', { defense: 6 }],
      ['Elmo da Vigia', 'Elmo Vigia', { defense: 9 }],
      ['Elmo do Vendaval', 'Elmo Vendaval', { defense: 15 }]
    ],
    'armaduras': [
      ['Gibão do Vale', 'Gibão Vale', { defense: 9 }],
      ['Couraça da Serra', 'Couraça Serra', { defense: 14 }],
      ['Armadura do Ciclone', 'Armad. Ciclone', { defense: 22 }]
    ],
    'luvas': [
      ['Luvas de Couro Gasto', 'Luvas Couro', { defense: 3, dmg: 1 }],
      ['Manoplas da Pedreira', 'Manop. Pedreira', { defense: 5, dmg: 2 }],
      ['Luvas do Bosque Rubro', 'Luvas Rubro', { defense: 8, dmg: 3 }]
    ],
    'botas': [
      ['Botas da Trilha', 'Botas Trilha', { defense: 3, move: 0.05 }],
      ['Botas de Travessia', 'Botas Trav.', { defense: 5, move: 0.08 }],
      ['Botas do Vento Alto', 'Botas Vento', { defense: 8, move: 0.12 }]
    ],
    'calcas': [
      ['Calça de Couro', 'Calça Couro', { defense: 5 }],
      ['Grevas da Encosta', 'Grevas Enc.', { defense: 8 }],
      ['Calça Reforçada da Cratera', 'Calça Cratera', { defense: 13 }]
    ],
    'cintos': [
      ['Cinto de Corda', 'Cinto Corda', { life: 6 }],
      ['Cinto da Serra', 'Cinto Serra', { life: 10 }],
      ['Cinturão de Couro Grosso', 'Cinturão', { life: 16 }]
    ],
    'aneis': [
      ['Anel de Ferro', 'Anel Ferro', { dmg: 1, life: 4 }],
      ['Anel do Rio', 'Anel Rio', { dmg: 2, life: 7 }],
      ['Anel do Ciclone', 'Anel Ciclone', { dmg: 3, life: 11 }]
    ],
    'amuletos': [
      ['Amuleto de Pedra Lisa', 'Amul. Pedra', { dmg: 1, life: 4 }],
      ['Colar da Maré', 'Colar Maré', { dmg: 2, life: 7 }],
      ['Amuleto do Olho do Vale', 'Amul. Olho', { dmg: 3, life: 11 }]
    ]
  };

  const TIER_MIN_LEVEL = Object.freeze({ 1: 1, 2: 4, 3: 8 });

  function expandBase(classDef, row, tier) {
    const [name, short, stats] = row;
    const base = {
      id: classDef.id + '-' + tier,
      name,
      short,
      classId: classDef.id,
      classLabel: classDef.label,
      kind: classDef.kind,
      slot: classDef.slot,
      hands: classDef.hands,
      sockets: classDef.sockets.slice(),
      tier,
      minLevel: TIER_MIN_LEVEL[tier],
      droppable: true
    };
    if (classDef.requiresBow) base.requiresBow = true;
    if (Array.isArray(stats.dmg)) base.damage = Object.freeze({ min: stats.dmg[0], max: stats.dmg[1] });
    else if (typeof stats.dmg === 'number') base.dmg = stats.dmg;
    if (stats.speed) base.speed = stats.speed;
    if (stats.defense !== undefined) base.defense = stats.defense;
    if (stats.armor !== undefined) base.armor = stats.armor;
    if (stats.block !== undefined) base.block = stats.block;
    if (stats.move !== undefined) base.move = stats.move;
    if (stats.life !== undefined) base.life = stats.life;
    return Object.freeze(base);
  }

  const BASE_DEFS = [];
  for (const classDef of CLASS_DEFS) {
    const rows = BASE_ROWS[classDef.id] || [];
    rows.forEach((row, i) => BASE_DEFS.push(expandBase(classDef, row, i + 1)));
  }

  // The Ciclone sword: unique special base, never drops (Vini's exception —
  // fixed 6 sockets, decided 26/12/2026). The starting item base-0 uses it.
  const SPECIAL_BASE = Object.freeze({
    id: 'espada-ciclone',
    name: 'Espada do Ciclone',
    short: 'Espada',
    classId: 'espadas-1h',
    classLabel: 'Espadas de uma mão',
    kind: 'weapon1h',
    slot: 'sword',
    hands: 1,
    sockets: Object.freeze([6, 6]),
    tier: 0,
    minLevel: 1,
    droppable: false,
    special: true,
    damage: Object.freeze({ min: 4, max: 4 }),
    speed: 1.3
  });
  BASE_DEFS.push(SPECIAL_BASE);
  Object.freeze(BASE_DEFS);

  const baseById = new Map(BASE_DEFS.map(def => [def.id, def]));

  function listClasses() {
    return CLASS_DEFS;
  }

  function getClassDef(classId) {
    return classById.get(classId) || null;
  }

  function listBases() {
    return BASE_DEFS;
  }

  function getBaseDef(baseId) {
    return baseById.get(baseId) || null;
  }

  function listDroppableBases() {
    return BASE_DEFS.filter(def => def.droppable);
  }

  function basesForSlot(slot) {
    return BASE_DEFS.filter(def => def.droppable && def.slot === slot);
  }

  function rollBaseForSlot(slot, random) {
    const pool = basesForSlot(slot);
    if (!pool.length) return null;
    const rand = typeof random === 'function' ? random : Math.random;
    return pool[Math.floor(rand() * pool.length)];
  }

  function rollSocketCount(base, random) {
    if (!base || !Array.isArray(base.sockets)) return 0;
    const [min, max] = base.sockets;
    const rand = typeof random === 'function' ? random : Math.random;
    return min + Math.floor(rand() * (max - min + 1));
  }

  function isBow(baseOrId) {
    const def = typeof baseOrId === 'string' ? baseById.get(baseOrId) : baseOrId;
    return !!def && def.classId === 'arcos';
  }

  return Object.freeze({
    SPECIAL_BASE_ID: SPECIAL_BASE.id,
    listClasses,
    getClassDef,
    listBases,
    getBaseDef,
    listDroppableBases,
    basesForSlot,
    rollBaseForSlot,
    rollSocketCount,
    isBow
  });
});
