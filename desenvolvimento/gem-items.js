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
    }),
    // ------------------------------------------------------------------
    // Catálogo de Gemas v1 (APROVADO pelo dono em 31/12/2026): 21 ativas
    // novas, 7 por cor. Cada ativa carrega numeros proprios em `base`
    // (mesma forma do BASE_STATS) e, quando a mecanica nao cabe nos
    // numeros, um `effect` declarativo que socket-systems resolve e o
    // loop executa SOMENTE com os sistemas ja provados:
    //   conversion / gainAsExtra  mapas elemento->elemento (combat-systems)
    //   ailment {type, chance, dotScale, effectScale}  chance EXTRA alem
    //     da base do elemento, com escala do DoT/efeito (combat-systems)
    //   impale {chance, effect}   pilhas de empalar do loop (10% do fisico)
    //   crit {chance, multiplier} bonus somados ao critico do personagem
    //   projectiles               voleios extras (dobram nos `hits` do swing)
    //   accuracyDamageScale       dano cresce com a precisao (Tiro Certeiro)
    //   family {warcries|brands|retaliation|rage}  a gema ALIMENTA a
    //     familia das passivas com os numeros-base dela (mesmas chaves do
    //     aggregateEffects); sem a gema e sem passiva, a familia nao existe
    //   onShout {rageGain, healPerEnemy}  efeito no disparo do grito
    //   onKill 'onslaught'        abate concede o Impeto da pocao (mesmo buff)
    //   brand true                o golpe do swing aplica a marca da familia
    //   curse {id, duration, effects}  definicao no formato do aura-systems
    //   summon {type, ...}        spec no formato do summon-systems; o
    //     botao da familia conjura com ESTES numeros quando a gema esta
    //     encaixada (senao vale a config legada do botao)
    // ------------------------------------------------------------------
    // 🔴 Vermelhas (Forca)
    Object.freeze({
      id: 'terremoto-da-cratera', kind: 'active', name: 'Terremoto da Cratera', color: 'red',
      tags: Object.freeze(['corpo-a-corpo', 'area']),
      manaCost: 12,
      base: Object.freeze({ area: 1.7, rate: 0.55, damage: 1.9, hits: 1, perHitFactor: 1, onKillHeal: 0 })
    }),
    Object.freeze({
      id: 'rugido-do-vale', kind: 'active', name: 'Rugido do Vale', color: 'red',
      tags: Object.freeze(['grito-de-guerra', 'area']),
      manaCost: 10,
      base: Object.freeze({ area: 1.4, rate: 0.8, damage: 0.8, hits: 1, perHitFactor: 1, onKillHeal: 0 }),
      effect: Object.freeze({ family: Object.freeze({ warcries: Object.freeze({ effect: 0.30, duration: 0, cooldownRecovery: 0 }) }) })
    }),
    Object.freeze({
      id: 'chamado-de-sangue', kind: 'active', name: 'Chamado de Sangue', color: 'red',
      tags: Object.freeze(['grito-de-guerra', 'area']),
      manaCost: 10,
      base: Object.freeze({ area: 1.4, rate: 0.8, damage: 0.7, hits: 1, perHitFactor: 1, onKillHeal: 0 }),
      effect: Object.freeze({
        // A familia rage entra ZERADA de proposito: ela so existe pra as
        // pilhas que o GRITO concede viverem (dano por pilha e degeneracao
        // sao os da familia); gainPerHit 0 = a gema nao gera Furia em
        // acertos, so no disparo do grito (onShout).
        family: Object.freeze({
          warcries: Object.freeze({ effect: 0.15, duration: 0, cooldownRecovery: 0 }),
          rage: Object.freeze({ maxStacks: 0, gainPerHit: 0, effect: 0, lossSlower: 0 })
        }),
        onShout: Object.freeze({ rageGain: 6, healPerEnemy: 4 })
      })
    }),
    Object.freeze({
      id: 'sede-de-sangue', kind: 'active', name: 'Sede de Sangue', color: 'red',
      tags: Object.freeze(['furia']),
      manaCost: 6,
      base: Object.freeze({ area: 1, rate: 1.1, damage: 1, hits: 1, perHitFactor: 1, onKillHeal: 0 }),
      effect: Object.freeze({ family: Object.freeze({ rage: Object.freeze({ maxStacks: 10, gainPerHit: 1, effect: 0.5, lossSlower: 0 }) }) })
    }),
    Object.freeze({
      id: 'lamina-hemorragica', kind: 'active', name: 'Lâmina Hemorrágica', color: 'red',
      tags: Object.freeze(['corpo-a-corpo', 'sangramento']),
      manaCost: 7,
      base: Object.freeze({ area: 1, rate: 1, damage: 1.1, hits: 1, perHitFactor: 1, onKillHeal: 0 }),
      effect: Object.freeze({ ailment: Object.freeze({ type: 'bleeding', chance: 0.85, dotScale: 1.6 }) })
    }),
    Object.freeze({
      id: 'postura-da-trincheira', kind: 'active', name: 'Postura da Trincheira', color: 'red',
      tags: Object.freeze(['postura']),
      manaCost: 6,
      base: BASE_STATS,
      effect: Object.freeze({ family: Object.freeze({ retaliation: Object.freeze({ damage: 0.5, cooldownRecovery: 0 }) }) })
    }),
    Object.freeze({
      id: 'cravos-de-ferro', kind: 'active', name: 'Cravos de Ferro', color: 'red',
      tags: Object.freeze(['corpo-a-corpo']),
      manaCost: 7,
      base: Object.freeze({ area: 1, rate: 1.05, damage: 1.05, hits: 1, perHitFactor: 1, onKillHeal: 0 }),
      effect: Object.freeze({ impale: Object.freeze({ chance: 0.6, effect: 0.5 }) })
    }),
    // 🟢 Verdes (Destreza)
    Object.freeze({
      id: 'chuva-de-flechas', kind: 'active', name: 'Chuva de Flechas', color: 'green',
      tags: Object.freeze(['projetil', 'ataque', 'area']),
      manaCost: 11,
      base: Object.freeze({ area: 1.5, rate: 0.9, damage: 0.8, hits: 1, perHitFactor: 1, onKillHeal: 0 }),
      effect: Object.freeze({ projectiles: 2 })
    }),
    Object.freeze({
      id: 'flecha-envenenada', kind: 'active', name: 'Flecha Envenenada', color: 'green',
      tags: Object.freeze(['projetil', 'ataque', 'caos']),
      manaCost: 7,
      base: Object.freeze({ area: 1, rate: 1.05, damage: 0.9, hits: 1, perHitFactor: 1, onKillHeal: 0 }),
      effect: Object.freeze({
        conversion: Object.freeze({ physical: Object.freeze({ chaos: 0.4 }) }),
        ailment: Object.freeze({ type: 'poisoned', chance: 0.6, dotScale: 1.3 })
      })
    }),
    Object.freeze({
      id: 'armadilha-de-laco', kind: 'active', name: 'Armadilha de Laço', color: 'green',
      tags: Object.freeze(['armadilha']),
      manaCost: 6,
      base: BASE_STATS,
      effect: Object.freeze({ summon: Object.freeze({ type: 'trap', life: 1, dmg: 30, interval: 0.5, duration: 30, radius: 46, element: 'physical' }) })
    }),
    Object.freeze({
      id: 'mina-de-cinzas', kind: 'active', name: 'Mina de Cinzas', color: 'green',
      tags: Object.freeze(['mina', 'fogo']),
      manaCost: 8,
      base: BASE_STATS,
      effect: Object.freeze({ summon: Object.freeze({ type: 'mine', life: 1, dmg: 34, interval: 0.5, duration: 25, radius: 48, blast: 70, element: 'fire' }) })
    }),
    Object.freeze({
      id: 'passo-do-vendaval', kind: 'active', name: 'Passo do Vendaval', color: 'green',
      tags: Object.freeze(['ataque']),
      manaCost: 5,
      base: Object.freeze({ area: 1, rate: 1.35, damage: 0.85, hits: 1, perHitFactor: 1, onKillHeal: 0 }),
      effect: Object.freeze({ onKill: 'onslaught', onslaught: Object.freeze({ mult: 0.20, duration: 4 }) })
    }),
    Object.freeze({
      id: 'danca-das-laminas', kind: 'active', name: 'Dança das Lâminas', color: 'green',
      tags: Object.freeze(['corpo-a-corpo']),
      manaCost: 9,
      base: Object.freeze({ area: 1, rate: 1.15, damage: 1, hits: 3, perHitFactor: 0.55, onKillHeal: 0 })
    }),
    Object.freeze({
      id: 'tiro-certeiro', kind: 'active', name: 'Tiro Certeiro', color: 'green',
      tags: Object.freeze(['projetil', 'ataque']),
      manaCost: 9,
      base: Object.freeze({ area: 1, rate: 0.8, damage: 1.6, hits: 1, perHitFactor: 1, onKillHeal: 0 }),
      effect: Object.freeze({ crit: Object.freeze({ chance: 0.25, multiplier: 0.5 }), accuracyDamageScale: 0.0015 })
    }),
    // 🔵 Azuis (Inteligencia)
    Object.freeze({
      id: 'raio-do-oraculo', kind: 'active', name: 'Raio do Oráculo', color: 'blue',
      tags: Object.freeze(['feitico', 'raio']),
      manaCost: 9,
      base: Object.freeze({ area: 1, rate: 1, damage: 1.15, hits: 1, perHitFactor: 1, onKillHeal: 0 }),
      effect: Object.freeze({
        conversion: Object.freeze({ physical: Object.freeze({ lightning: 1 }) }),
        ailment: Object.freeze({ type: 'shocked', chance: 0.4, effectScale: 1.3 })
      })
    }),
    Object.freeze({
      id: 'geada-do-vale', kind: 'active', name: 'Geada do Vale', color: 'blue',
      tags: Object.freeze(['feitico', 'frio', 'area']),
      manaCost: 10,
      base: Object.freeze({ area: 1.3, rate: 0.95, damage: 1, hits: 1, perHitFactor: 1, onKillHeal: 0 }),
      effect: Object.freeze({
        conversion: Object.freeze({ physical: Object.freeze({ cold: 1 }) }),
        ailment: Object.freeze({ type: 'chilled', chance: 0.65, effectScale: 1.5 })
      })
    }),
    Object.freeze({
      id: 'marca-do-julgamento', kind: 'active', name: 'Marca do Julgamento', color: 'blue',
      tags: Object.freeze(['feitico', 'marca']),
      manaCost: 8,
      base: Object.freeze({ area: 1.1, rate: 0.9, damage: 0.7, hits: 1, perHitFactor: 1, onKillHeal: 0 }),
      effect: Object.freeze({
        brand: true,
        family: Object.freeze({ brands: Object.freeze({ damage: 0.3, duration: 0, attachmentRange: 0 }) })
      })
    }),
    Object.freeze({
      id: 'maldicao-pele-fragil', kind: 'active', name: 'Maldição: Pele Frágil', color: 'blue',
      tags: Object.freeze(['feitico', 'maldicao']),
      manaCost: 8,
      base: BASE_STATS,
      effect: Object.freeze({ curse: Object.freeze({ id: 'pele-fragil', duration: 8, effects: Object.freeze({ damageTakenMultiplier: 1.3, damageDealtMultiplier: 1, actionSpeedMultiplier: 1, armorFlat: -6, evasionFlat: 0, resistances: Object.freeze({}) }) }) })
    }),
    Object.freeze({
      id: 'maldicao-passos-lentos', kind: 'active', name: 'Maldição: Passos Lentos', color: 'blue',
      tags: Object.freeze(['feitico', 'maldicao']),
      manaCost: 8,
      base: BASE_STATS,
      effect: Object.freeze({ curse: Object.freeze({ id: 'passos-lentos', duration: 8, effects: Object.freeze({ damageTakenMultiplier: 1, damageDealtMultiplier: 0.75, actionSpeedMultiplier: 0.7, armorFlat: 0, evasionFlat: 0, resistances: Object.freeze({}) }) }) })
    }),
    Object.freeze({
      id: 'levantar-servo', kind: 'active', name: 'Levantar Servo', color: 'blue',
      tags: Object.freeze(['feitico', 'servo']),
      manaCost: 12,
      base: BASE_STATS,
      effect: Object.freeze({ summon: Object.freeze({ type: 'minion', life: 85, dmg: 9, interval: 1, duration: 40, radius: 120, element: 'physical' }) })
    }),
    Object.freeze({
      id: 'totem-arcano', kind: 'active', name: 'Totem Arcano', color: 'blue',
      tags: Object.freeze(['feitico', 'totem']),
      manaCost: 12,
      base: BASE_STATS,
      effect: Object.freeze({ summon: Object.freeze({ type: 'totem', life: 60, dmg: 11, interval: 1.1, duration: 25, radius: 140, element: 'lightning' }) })
    })
  ]);

  // Gemas de AURA (kind 'aura'): nao sao ativas de swing nem suportes —
  // encaixam pela mesma regra de cor e, enquanto estiverem num item
  // EQUIPADO, entram na lista de auras do auraSnapshot com reserva real
  // (aura-systems). reservation e a fracao da mana maxima; modifiers usam
  // EXATAMENTE a forma que o aura-systems normaliza. `manaRegen` e o unico
  // eixo fora dessa forma (o aura-systems nao tem regeneracao): o loop o
  // soma na regeneracao de mana enquanto a aura esta ativa (Clareza).
  const AURA_DEFS = Object.freeze([
    Object.freeze({
      id: 'ira-da-cratera', kind: 'aura', name: 'Ira da Cratera', color: 'red',
      tags: Object.freeze(['aura', 'fogo']),
      reservation: 0.25, activationCost: 3,
      modifiers: Object.freeze({ damage: Object.freeze({ increased: Object.freeze({ fire: 0.25 }), flat: Object.freeze({}) }), defense: Object.freeze({}) })
    }),
    Object.freeze({
      id: 'guarda-de-pedra', kind: 'aura', name: 'Guarda de Pedra', color: 'red',
      tags: Object.freeze(['aura']),
      reservation: 0.35, activationCost: 3,
      modifiers: Object.freeze({ damage: Object.freeze({}), defense: Object.freeze({ armorFlat: 10, armorIncreased: 0.25 }) })
    }),
    Object.freeze({
      id: 'clareza', kind: 'aura', name: 'Clareza', color: 'blue',
      tags: Object.freeze(['aura']),
      reservation: 0.20, activationCost: 3, manaRegen: 1.5,
      modifiers: Object.freeze({ damage: Object.freeze({}), defense: Object.freeze({}) })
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
    Object.freeze({ id: 'brasa-da-cratera', kind: 'support', name: 'Brasa da Cratera', color: 'red', manaMultiplier: 1.25, perLevel: 0.02, restrictions: null, modifiers: Object.freeze({ damageIncreased: 0.35 }) }),
    // Catalogo v1 (+12, total 20): chaves novas de modifiers, resolvidas
    // por socket-systems no `effect` da skill — projectiles (voleios
    // extras), criticalChance/criticalMultiplier (pontos/fracao somados ao
    // critico), leechLife/leechMana (fracoes do dano causado),
    // conversion/gainAsExtra (mapas de elemento), ailmentChance (chance
    // extra por tipo de ailment) e durationIncreased (fator de duracao de
    // invocacoes/marcas/maldicoes). Como hits/perHitMore/onKillHeal, essas
    // chaves NAO escalam com nivel/qualidade (so as *Increased escalam).
    Object.freeze({ id: 'projeteis-multiplos', kind: 'support', name: 'Projéteis Múltiplos', color: 'green', manaMultiplier: 1.25, perLevel: 0, restrictions: Object.freeze({ requiresTags: Object.freeze(['projetil']) }), modifiers: Object.freeze({ projectiles: 2, damageIncreased: -0.10 }) }),
    Object.freeze({ id: 'critico-ampliado', kind: 'support', name: 'Crítico Ampliado', color: 'green', manaMultiplier: 1.20, perLevel: 0, restrictions: null, modifiers: Object.freeze({ criticalChance: 0.12, criticalMultiplier: 0.35 }) }),
    Object.freeze({ id: 'vida-roubada', kind: 'support', name: 'Vida Roubada', color: 'red', manaMultiplier: 1.10, perLevel: 0, restrictions: null, modifiers: Object.freeze({ leechLife: 0.02 }) }),
    Object.freeze({ id: 'mana-roubada', kind: 'support', name: 'Mana Roubada', color: 'blue', manaMultiplier: 1.10, perLevel: 0, restrictions: null, modifiers: Object.freeze({ leechMana: 0.015 }) }),
    Object.freeze({ id: 'dano-de-caos', kind: 'support', name: 'Dano de Caos', color: 'blue', manaMultiplier: 1.25, perLevel: 0, restrictions: null, modifiers: Object.freeze({ gainAsExtra: Object.freeze({ physical: Object.freeze({ chaos: 0.25 }) }) }) }),
    Object.freeze({ id: 'conversao-de-fogo', kind: 'support', name: 'Conversão de Fogo', color: 'red', manaMultiplier: 1.20, perLevel: 0, restrictions: null, modifiers: Object.freeze({ conversion: Object.freeze({ physical: Object.freeze({ fire: 0.4 }) }) }) }),
    Object.freeze({ id: 'afiamento-cruel', kind: 'support', name: 'Afiamento Cruel', color: 'red', manaMultiplier: 1.15, perLevel: 0, restrictions: null, modifiers: Object.freeze({ ailmentChance: Object.freeze({ bleeding: 0.35 }) }) }),
    Object.freeze({ id: 'toque-venenoso', kind: 'support', name: 'Toque Venenoso', color: 'green', manaMultiplier: 1.20, perLevel: 0, restrictions: null, modifiers: Object.freeze({ ailmentChance: Object.freeze({ poisoned: 0.30 }), conversion: Object.freeze({ physical: Object.freeze({ chaos: 0.2 }) }) }) }),
    Object.freeze({ id: 'elementos-despertos', kind: 'support', name: 'Elementos Despertos', color: 'blue', manaMultiplier: 1.20, perLevel: 0, restrictions: null, modifiers: Object.freeze({ ailmentChance: Object.freeze({ burning: 0.12, poisoned: 0.12, bleeding: 0.12, chilled: 0.12, shocked: 0.12 }) }) }),
    Object.freeze({ id: 'duracao-ampliada', kind: 'support', name: 'Duração Ampliada', color: 'blue', manaMultiplier: 1.15, perLevel: 0.02, restrictions: null, modifiers: Object.freeze({ durationIncreased: 0.45 }) }),
    Object.freeze({ id: 'servo-feroz', kind: 'support', name: 'Servo Feroz', color: 'blue', manaMultiplier: 1.20, perLevel: 0.02, restrictions: Object.freeze({ requiresTags: Object.freeze(['servo']) }), modifiers: Object.freeze({ damageIncreased: 0.45 }) }),
    Object.freeze({ id: 'concentracao', kind: 'support', name: 'Concentração', color: 'blue', manaMultiplier: 1.20, perLevel: 0.02, restrictions: null, modifiers: Object.freeze({ damageIncreased: 0.50, areaIncreased: -0.20 }) })
  ]);

  const defsById = new Map();
  for (const def of ACTIVE_DEFS) defsById.set(def.id, def);
  for (const def of SUPPORT_DEFS) defsById.set(def.id, def);
  for (const def of AURA_DEFS) defsById.set(def.id, def);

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
  function listAuras() { return AURA_DEFS; }
  function listGems() { return Object.freeze([...ACTIVE_DEFS, ...SUPPORT_DEFS, ...AURA_DEFS]); }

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
    AURA_DEFS,
    getGemDef,
    listActives,
    listSupports,
    listAuras,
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
