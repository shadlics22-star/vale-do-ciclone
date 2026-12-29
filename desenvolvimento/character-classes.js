(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ValeCharacterClasses = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Character class registry for Vale do Ciclone. Pure data + factory helpers:
  // the seven authored classes share one passive tree; each class only differs by
  // its base attributes (a closed budget of 30, the current 10/10/10 baseline),
  // its start node on the shared tree and its sector. Derived stats are never
  // recomputed here: they come from ValeCombatSystems.createCombatant, the same
  // formulas the game already uses for player and monsters alike.
  //
  // primaryAttribute convention: a slash-joined list of attribute keys
  // ('strength', 'strength/intelligence' for hybrids). The one consumer that
  // parses it — the class-selection screen's label helper — splits on '/'
  // and maps each key to a display label, so the value must always be a
  // string of valid keys. The balanced Errante is the triple hybrid:
  // 'strength/dexterity/intelligence' renders as all three labels.
  const ATTRIBUTE_BUDGET = 30;

  const CLASS_DEFS = [
    {
      id: 'barbaro',
      displayName: 'Bárbaro',
      title: 'Força bruta do Vale: vida alta, dano físico pesado e aguenta a pancada.',
      primaryAttribute: 'strength',
      baseAttributes: { strength: 16, dexterity: 8, intelligence: 6 },
      startNodeId: 'start-barbaro',
      startSector: 'oeste'
    },
    {
      id: 'feiticeira',
      displayName: 'Feiticeira',
      title: 'Dano elemental e escudo de energia: frágil no corpo, enorme na mana.',
      primaryAttribute: 'intelligence',
      baseAttributes: { strength: 6, dexterity: 8, intelligence: 16 },
      startNodeId: 'start-feiticeira',
      startSector: 'norte'
    },
    {
      id: 'paladino',
      displayName: 'Paladino',
      title: 'Guerreiro sagrado híbrido: defesa, bloqueio e auras de suporte.',
      primaryAttribute: 'strength/intelligence',
      baseAttributes: { strength: 13, dexterity: 7, intelligence: 10 },
      startNodeId: 'start-paladino',
      startSector: 'noroeste'
    },
    {
      id: 'espadachim',
      displayName: 'Espadachim',
      title: 'Duelista técnico: crítico, precisão e dano físico rápido.',
      primaryAttribute: 'strength/dexterity',
      baseAttributes: { strength: 12, dexterity: 13, intelligence: 5 },
      startNodeId: 'start-espadachim',
      startSector: 'sul'
    },
    {
      id: 'andarilho',
      displayName: 'Andarilho',
      title: 'O errante do Vale: velocidade e evasão; nunca está onde o golpe cai.',
      primaryAttribute: 'dexterity',
      baseAttributes: { strength: 8, dexterity: 16, intelligence: 6 },
      startNodeId: 'start-andarilho',
      startSector: 'leste'
    },
    {
      id: 'necromante',
      displayName: 'Necromante',
      title: 'Exército de servos, maldições e dano de caos: joga pelos outros.',
      primaryAttribute: 'intelligence',
      baseAttributes: { strength: 7, dexterity: 9, intelligence: 14 },
      startNodeId: 'start-necromante',
      startSector: 'nordeste'
    },
    {
      id: 'errante',
      displayName: 'Errante',
      title: 'Sem pátria nem rumo fixo: parte do centro da árvore e pode tomar qualquer caminho.',
      primaryAttribute: 'strength/dexterity/intelligence',
      baseAttributes: { strength: 10, dexterity: 10, intelligence: 10 },
      startNodeId: 'start-errante',
      startSector: 'centro'
    }
  ];

  const deepFreeze = value => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      for (const key of Object.keys(value)) deepFreeze(value[key]);
      Object.freeze(value);
    }
    return value;
  };

  const byId = new Map(CLASS_DEFS.map(def => [def.id, deepFreeze({ ...def, baseAttributes: { ...def.baseAttributes } })]));

  function listClasses() {
    return Object.freeze(CLASS_DEFS.map(def => byId.get(def.id)));
  }

  function getClassDef(classId) {
    const def = byId.get(classId);
    if (!def) throw new TypeError('Unknown class id: ' + String(classId));
    return def;
  }

  function resolveCombatSystems(combatSystems) {
    const combat = combatSystems ||
      (typeof globalThis !== 'undefined' ? globalThis.ValeCombatSystems : null);
    if (!combat || typeof combat.createCombatant !== 'function') {
      throw new TypeError('ValeCombatSystems is required to create a character');
    }
    return combat;
  }

  // Derived level-1 stats for the creation screen, computed by the existing
  // combat formulas (life 50+2*STR, mana 30+2*INT, ES INT*0.5, evasion 2*DEX).
  function getDerivedStats(classId, combatSystems) {
    const def = getClassDef(classId);
    const combatant = resolveCombatSystems(combatSystems).createCombatant({ attributes: { ...def.baseAttributes } });
    return deepFreeze({
      classId: def.id,
      attributes: { ...combatant.attributes },
      life: { ...combatant.resources.life },
      mana: { ...combatant.resources.mana },
      energyShield: { ...combatant.resources.energyShield },
      evasion: combatant.defense.evasion
    });
  }

  function createCharacter(classId, combatSystems) {
    const def = getClassDef(classId);
    const combatant = resolveCombatSystems(combatSystems).createCombatant({ attributes: { ...def.baseAttributes } });
    return deepFreeze({
      classId: def.id,
      level: 1,
      xp: 0,
      startNodeId: def.startNodeId,
      combatant
    });
  }

  return Object.freeze({
    ATTRIBUTE_BUDGET,
    listClasses,
    getClassDef,
    getDerivedStats,
    createCharacter
  });
});
