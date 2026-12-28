(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ValePassiveSystems = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Isolated passive-tree infrastructure, plus the authored shared class tree
  // (createClassTree): a neutral hub and one start node per Vale class.
  // The class tree dataset (passive-tree-data.js) is resolved once: Node
  // requires it directly; the browser reads the global the data script sets
  // (index.html loads it before this module). Missing data is a hard error
  // at createClassTree time, never a silent fallback tree.
  let classTreeData = null;
  if (typeof module === 'object' && typeof require === 'function') {
    try { classTreeData = require('./passive-tree-data.js'); } catch (error) { classTreeData = null; }
  }
  if (!classTreeData && typeof globalThis !== 'undefined' && globalThis.ValePassiveTreeData) {
    classTreeData = globalThis.ValePassiveTreeData;
  }
  const MAX_NODES = 5000;
  const MAX_CONNECTIONS = 20000;
  const MAX_POINTS = 1000000;
  const MAX_MODIFIER = 1000000;
  const MAX_EFFECT = 1000000000;
  const DAMAGE_TYPES = Object.freeze(['physical', 'fire', 'cold', 'lightning', 'chaos']);
  const ATTRIBUTE_TYPES = Object.freeze(['strength', 'dexterity', 'intelligence']);
  const RESOURCES = Object.freeze(['life', 'mana']);
  const RESISTANCE_TYPES = Object.freeze(['fire', 'cold', 'lightning', 'chaos']);
  const RESISTANCE_MODIFIER_TYPES = Object.freeze(['fire', 'cold', 'lightning', 'chaos', 'all']);
  const REGEN_POOLS = Object.freeze(['life', 'mana', 'energyShield']);
  const REGEN_KINDS = Object.freeze(['flat', 'percent', 'rate']);
  const MINION_TYPES = Object.freeze(['minions', 'totems']);
  // Etapa 2, Fase 5: os limites ganham armadilhas e minas — o loop já
  // criava estado de summons com os quatro limites (DEFAULT_LIMITS do
  // summon-systems) mas só lacaios/totens vinham das passivas.
  const LIMIT_TYPES = Object.freeze(['minions', 'totems', 'traps', 'mines']);
  // Etapa 2, Fase 5 — atributos das entidades. Cada tipo de entidade que o
  // jogo conjura (lacaio, totem, armadilha, mina) ganha um balde próprio de
  // atributos que o castSummon compõe sobre a spec base. Os eixos por tipo
  // são só os que têm consumidor real no loop/summon-systems (fail-closed
  // na autoria): velocidades de posicionamento/arremesso/detonação NÃO
  // entram — posicionar, arremessar e detonar são instantâneos na
  // simulação do Vale, então essas velocidades não têm o que escalar;
  // armadura/resistências de entidade também não — nada causa dano a
  // entidades em jogo hoje (o loop nunca chama damageEntity).
  const ENTITY_KINDS = Object.freeze(['minion', 'totem', 'trap', 'mine']);
  const ENTITY_AXES = Object.freeze({
    minion: Object.freeze(['damage', 'life', 'lifeMore', 'attackSpeed', 'castSpeed', 'duration', 'area', 'critical', 'regeneration', 'conversion', 'gainAsExtra']),
    totem: Object.freeze(['damage', 'life', 'lifeMore', 'attackSpeed', 'castSpeed', 'duration', 'area', 'critical', 'regeneration']),
    trap: Object.freeze(['damage', 'duration', 'area', 'triggerArea', 'critical']),
    mine: Object.freeze(['damage', 'duration', 'area', 'critical'])
  });
  const FLAG_TYPES = Object.freeze(['cannotBeFrozen', 'cannotBeStunned', 'lifeLeech']);
  const AILMENT_TYPES = Object.freeze(['burning', 'poisoned', 'bleeding', 'chilled', 'shocked', 'weakened']);
  const AILMENT_MODIFIER_TYPES = Object.freeze(['burning', 'poisoned', 'bleeding', 'chilled', 'shocked', 'weakened', 'all']);
  const AILMENT_KINDS = Object.freeze(['chance', 'damage', 'duration', 'effect']);
  const PENETRATION_MODIFIER_TYPES = Object.freeze(['fire', 'cold', 'lightning', 'chaos', 'all']);
  // Etapa 2, Fase 4 — qualificadores de fonte. Todo golpe carrega um
  // contexto (fontes + tipo de arma + contextos de empunhadura) e os buckets
  // `qualified.<qualificador>` só compõem quando o qualificador está ativo
  // no contexto — fail-closed: sem a tag, o bucket não aplica. Os compostos
  // ativam quando TODAS as partes estão presentes no contexto.
  const SOURCE_QUALIFIERS = Object.freeze(['attack', 'spell', 'projectile', 'melee', 'area', 'minion', 'totem']);
  const WEAPON_QUALIFIERS = Object.freeze(['sword', 'axe', 'mace', 'staff', 'wand', 'bow', 'dagger', 'claw', 'sceptre', 'unarmed']);
  const CONTEXT_QUALIFIERS = Object.freeze(['oneHanded', 'twoHanded', 'dualWielding', 'shield']);
  const COMPOUND_QUALIFIERS = Object.freeze(['twoHandedMelee', 'oneHandedMelee', 'attackProjectile']);
  const QUALIFIERS = Object.freeze([...SOURCE_QUALIFIERS, ...WEAPON_QUALIFIERS, ...CONTEXT_QUALIFIERS, ...COMPOUND_QUALIFIERS]);
  const IMPALE_KEYS = Object.freeze(['chance', 'effect']);
  const LEECH_KEYS = Object.freeze(['life', 'mana', 'energyShield', 'rate']);
  // Etapa 2, Fase 6: eixos medios. O vocabulario de cargas espelha o
  // combat-systems (os dois modulos seguem independentes; os nomes sao o
  // contrato compartilhado).
  const CHARGE_TYPES = Object.freeze(['power', 'frenzy', 'endurance']);
  const CHARGE_EFFECT_AXES = Object.freeze(['criticalChance', 'criticalMultiplier', 'damage', 'attackSpeed', 'physicalReduction', 'elementalReduction']);
  const CHARGE_GAIN_TRIGGERS = Object.freeze(['block', 'critical', 'kill']);
  const MANA_COST_KEYS = Object.freeze(['flat', 'increased', 'efficiency', 'curseEfficiency']);
  const DURATION_KEYS = Object.freeze(['skill', 'curse']);
  const GAINS_KEYS = Object.freeze(['lifeOnHit', 'manaOnHit', 'lifeOnKill', 'manaOnKill', 'energyShieldOnKill', 'lifeOnKillPercent', 'manaOnKillPercent']);
  // Etapa 2, Fase 7 — sistemas proprios: cada familia entra com os eixos
  // que tem consumidor real no loop (fail-closed na autoria, como nas fases
  // anteriores). Warcries: o grito do Vale concede dano aumentado aos
  // proximos ataques exercidos; effect/duration/cooldownRecovery escalam o
  // buff, a janela e a recarga. Brands: a marca da Rajada arcana causa dano
  // de raio periodico no monstro marcado, dura `duration` e salta ao morrer
  // o alvo se houver outro dentro de `attachmentRange`. Retaliacao: dano
  // aumentado e recarga do contra-ataque ao bloquear. Rage: teto, ganho por
  // acerto, efeito por pilha e perda mais lenta. Frascos: efeito/duracao/
  // recuperacao das pocoes do console (desenho do dono: consumivel sem
  // cargas — linhas de "charges gained" do PoE NAO tem consumidor e seguem
  // fora). Dano sofrido avancado: damageTaken (fracao por tipo, sinal
  // livre), damageTakenAs (conversao antes da mitigacao, so em golpes) e
  // damageTakenFlat (reducao plana por golpe), mais recoup (fracao do dano
  // sofrido que volta como vida/mana ao longo de 4 s). Buffs: por ora so o
  // efeito do Onslaught sobre voce (a pocao Impeto o concede). Projeteis:
  // so a contagem — velocidade de projetil nao tem consumidor (os projeteis
  // do Vale sao golpes instantaneos) e pierce/chain/fork nao tem entidades
  // de projetil; seguem fora, contados no relatorio da fase. Banners,
  // cadaveres/oferendas e tinturas ficam FORA nesta fase: nao existe skill
  // de banner, skill que consuma cadaveres nem item de tintura no loop —
  // sem consumidor honesto, sem vocabulario.
  const WARCRY_KEYS = Object.freeze(['effect', 'duration', 'cooldownRecovery']);
  const BRAND_KEYS = Object.freeze(['damage', 'duration', 'attachmentRange']);
  const RETALIATION_KEYS = Object.freeze(['damage', 'cooldownRecovery']);
  const RAGE_KEYS = Object.freeze(['maxStacks', 'gainPerHit', 'effect', 'lossSlower']);
  const FLASK_KEYS = Object.freeze(['effect', 'duration', 'lifeRecovery', 'manaRecovery']);
  const RECOUP_KEYS = Object.freeze(['life', 'mana']);
  // Etapa 2, Fase 8 — keystones do PoE 1. Cada keystone é uma MECÂNICA
  // nomeada com custo-benefício, não um stat: o vocabulário é um registro
  // fechado de ids e a autoria é `keystones: { <id>: true }`. Só entram os
  // ids com consumidor real no motor (combat-systems) ou no loop — os
  // outros 20 dos 57 do export ficam FORA do registro (a autoria rejeita,
  // fail-closed como em todas as fases) e estão listados um a um com o
  // motivo no DEVLOG da fase: sistemas que o jogo não tem (heralds,
  // skills de guarda, cadáveres, tinturas, terrenos consagrados, vines,
  // multiplayer), metades sem consumidor (dano a entidades, ailments
  // alternativos, faixas mín/máx de dano, pierce/fork/chain, evasão
  // contra projéteis inimigos, bloqueio ataque/magia separado, recarga
  // de ES interrompível) e a piada da GGG (Pitfighter/pesca).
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
  const TREE_DATA = new WeakMap();
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const ownValue = (o, k) => {
    if (o === null || (typeof o !== 'object' && typeof o !== 'function')) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(o, k);
    return descriptor && own(descriptor, 'value') ? descriptor.value : undefined;
  };
  const record = v => isRecord(v) ? v : {};
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  function copyOwnData(input) {
    const out = {};
    if (!isRecord(input)) return out;
    for (const key of Object.keys(input)) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !own(descriptor, 'value')) continue; // Never execute getters from untrusted character data.
      Object.defineProperty(out, key, { value: descriptor.value, enumerable: true, configurable: true, writable: true });
    }
    return out;
  }
  function boundedAdd(a, b) { return clamp(a + b, -MAX_EFFECT, MAX_EFFECT); }
  function boundedFactor(product, more) { return clamp(product * Math.max(0, 1 + more), 0, MAX_EFFECT); }

  function fail(message) { throw new TypeError(message); }
  function finiteModifier(value, label) {
    if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > MAX_MODIFIER) {
      fail('Invalid numeric modifier: ' + label);
    }
    return value;
  }
  function validId(id) {
    return typeof id === 'string' && id.length > 0 && id.length <= 100 && id.trim() === id && !Array.from(id).some(ch => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127);
  }
  function deepFreeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    return value;
  }
  function normalizeModifiers(input, nodeId) {
    if (!isRecord(input)) fail('Modifiers must be an object for node: ' + nodeId);
    const allowed = new Set(['maxLife', 'maxMana', 'armor', 'evasion', 'damage', 'attributes', 'reservationEfficiency', 'reservedLife', 'reservedMana', 'minionLimits', 'flags', 'increased', 'resistances', 'maxResistances', 'critical', 'regeneration', 'block', 'movementSpeed', 'maxEnergyShield', 'energyShieldRechargeRate', 'accuracy', 'ailments', 'penetration', 'impale', 'leech', 'attackSpeed', 'castSpeed', 'area', 'conversion', 'gainAsExtra', 'qualified', 'entities', 'suppression', 'manaCost', 'duration', 'charges', 'curses', 'gains', 'attributePercent', 'warcries', 'brands', 'retaliation', 'rage', 'damageTaken', 'damageTakenAs', 'damageTakenFlat', 'flasks', 'recoup', 'buffs', 'projectiles', 'keystones']);
    for (const key of Object.keys(input)) if (!allowed.has(key)) fail('Unknown modifier type: ' + key);
    const out = {};
    for (const key of ['maxLife', 'maxMana', 'armor', 'evasion', 'reservedLife', 'reservedMana', 'maxEnergyShield', 'energyShieldRechargeRate', 'block', 'movementSpeed', 'accuracy', 'attackSpeed', 'castSpeed']) {
      if (own(input, key)) out[key] = finiteModifier(ownValue(input, key), key);
    }
    // Fase 4 helpers: a damage bucket ({flat|increased|more} per element,
    // with the legacy bare damage.<type> = flat shorthand) and an ailments
    // bucket (kind x type), validated exactly like the top-level ones. They
    // serve the `area` nest and every `qualified.<qualificador>` bucket.
    const damageBucket = (source, label) => {
      if (!isRecord(source)) fail(label + ' modifiers must be an object');
      const target = { flat: {}, increased: {}, more: {} };
      for (const subkey of Object.keys(source)) {
        if (DAMAGE_TYPES.includes(subkey)) {
          target.flat[subkey] = finiteModifier(ownValue(source, subkey), label + '.' + subkey);
          continue;
        }
        if (!['flat', 'increased', 'more'].includes(subkey)) fail('Unknown ' + label + ' modifier: ' + subkey);
        const values = ownValue(source, subkey);
        if (!isRecord(values)) fail(label + '.' + subkey + ' modifiers must be an object');
        for (const type of Object.keys(values)) {
          if (!DAMAGE_TYPES.includes(type)) fail('Unknown ' + label + ' modifier: ' + type);
          const value = finiteModifier(ownValue(values, type), label + '.' + subkey + '.' + type);
          if (subkey === 'more' && value < -1) fail(label + '.more modifiers cannot reduce damage below zero');
          target[subkey][type] = value;
        }
      }
      return target;
    };
    const ailmentsBucket = (source, label) => {
      if (!isRecord(source)) fail(label + ' modifiers must be an object');
      const target = {};
      for (const kind of Object.keys(source)) {
        if (!AILMENT_KINDS.includes(kind)) fail('Unknown ' + label + ' modifier: ' + kind);
        const values = ownValue(source, kind);
        if (!isRecord(values)) fail(label + '.' + kind + ' modifiers must be an object');
        const inner = {};
        for (const type of Object.keys(values)) {
          if (!AILMENT_MODIFIER_TYPES.includes(type)) fail('Unknown ' + label + ' type: ' + type);
          inner[type] = finiteModifier(ownValue(values, type), label + '.' + kind + '.' + type);
        }
        target[kind] = inner;
      }
      return target;
    };
    const nested = (key, supported) => {
      if (!own(input, key)) return;
      const source = ownValue(input, key);
      if (!isRecord(source)) fail(key + ' modifiers must be an object');
      const target = {};
      for (const subkey of Object.keys(source)) {
        if (!supported.includes(subkey)) fail('Unknown ' + key + ' modifier: ' + subkey);
        if (key === 'flags') {
          if (typeof source[subkey] !== 'boolean') fail('Flag modifier must be boolean: ' + subkey);
          target[subkey] = source[subkey];
        } else if (key === 'minionLimits') {
          const value = finiteModifier(source[subkey], key + '.' + subkey);
          if (!Number.isInteger(value)) fail('Minion limit modifier must be an integer: ' + subkey);
          target[subkey] = value;
        } else {
          target[subkey] = finiteModifier(source[subkey], key + '.' + subkey);
        }
      }
      out[key] = target;
    };
    if (own(input, 'damage')) {
      const source = ownValue(input, 'damage');
      if (!isRecord(source)) fail('damage modifiers must be an object');
      const target = { flat: {}, increased: {}, more: {} };
      for (const subkey of Object.keys(source)) {
        if (DAMAGE_TYPES.includes(subkey)) {
          target.flat[subkey] = finiteModifier(ownValue(source, subkey), 'damage.' + subkey);
          continue; // Legacy damage.<type> stays additive flat damage.
        }
        if (!['flat', 'increased', 'more'].includes(subkey)) fail('Unknown damage modifier: ' + subkey);
        const values = ownValue(source, subkey);
        if (!isRecord(values)) fail('damage.' + subkey + ' modifiers must be an object');
        for (const type of Object.keys(values)) {
          if (!DAMAGE_TYPES.includes(type)) fail('Unknown damage modifier: ' + type);
          const value = finiteModifier(ownValue(values, type), 'damage.' + subkey + '.' + type);
          if (subkey === 'more' && value < -1) fail('damage.more modifiers cannot reduce damage below zero');
          target[subkey][type] = value;
        }
      }
      out.damage = target;
    }
    nested('attributes', ATTRIBUTE_TYPES);
    nested('reservationEfficiency', RESOURCES);
    nested('minionLimits', LIMIT_TYPES);
    nested('flags', FLAG_TYPES);
    // Etapa 2 (Fases 1+2): resistances/maxResistances accept the four damage
    // types plus 'all' (elemental: fire/cold/lightning — chaos is separate,
    // as in PoE's "all Elemental Resistances"). critical.chance is the summed
    // INCREASED fraction over the base chance; critical.multiplier is the
    // summed additive fraction on the multiplier (PoE's "+X% to Critical
    // Strike Multiplier"). regeneration nests flat/percent/rate per pool.
    nested('resistances', RESISTANCE_MODIFIER_TYPES);
    nested('maxResistances', RESISTANCE_MODIFIER_TYPES);
    nested('critical', ['chance', 'multiplier']);
    // Fase 3: penetration (with 'all'), impale and leech are single-level
    // nests; ailments nests two levels (kind x type, type may be 'all').
    nested('penetration', PENETRATION_MODIFIER_TYPES);
    nested('impale', IMPALE_KEYS);
    nested('leech', LEECH_KEYS);
    // Etapa 2, Fase 6 — eixos medios: supressao de magia, custo de mana,
    // duracao de skill, ganhos (on hit/on kill) e percentuais de atributo
    // sao ninhos simples; cargas e maldicoes tem blocos proprios abaixo.
    nested('suppression', ['chance', 'prevented']);
    nested('manaCost', MANA_COST_KEYS);
    nested('duration', DURATION_KEYS);
    nested('gains', GAINS_KEYS);
    nested('attributePercent', ATTRIBUTE_TYPES);
    // Etapa 2, Fase 7: ninhos simples dos sistemas proprios.
    nested('warcries', WARCRY_KEYS);
    nested('brands', BRAND_KEYS);
    nested('retaliation', RETALIATION_KEYS);
    nested('flasks', FLASK_KEYS);
    nested('recoup', RECOUP_KEYS);
    nested('damageTaken', DAMAGE_TYPES);
    nested('damageTakenFlat', DAMAGE_TYPES);
    nested('buffs', ['onslaughtEffect']);
    if (own(input, 'rage')) {
      const source = ownValue(input, 'rage');
      if (!isRecord(source)) fail('rage modifiers must be an object');
      const target = {};
      for (const key of Object.keys(source)) {
        if (!RAGE_KEYS.includes(key)) fail('Unknown rage modifier: ' + key);
        const value = finiteModifier(ownValue(source, key), 'rage.' + key);
        if ((key === 'maxStacks' || key === 'gainPerHit') && (!Number.isInteger(value) || value < 0)) fail('rage.' + key + ' modifier must be a non-negative integer');
        target[key] = value;
      }
      out.rage = target;
    }
    if (own(input, 'projectiles')) {
      const source = ownValue(input, 'projectiles');
      if (!isRecord(source)) fail('projectiles modifiers must be an object');
      const target = {};
      for (const key of Object.keys(source)) {
        if (key !== 'count') fail('Unknown projectiles modifier: ' + key);
        const value = finiteModifier(ownValue(source, key), 'projectiles.' + key);
        if (!Number.isInteger(value) || value < 0) fail('projectiles.count modifier must be a non-negative integer');
        target[key] = value;
      }
      out.projectiles = target;
    }
    // Fase 8: keystones são flags nomeadas do registro fechado — qualquer
    // id fora de KEYSTONE_IDS ou valor diferente de `true` é rejeitado.
    if (own(input, 'keystones')) {
      const source = ownValue(input, 'keystones');
      if (!isRecord(source)) fail('keystones modifiers must be an object');
      const target = {};
      for (const id of Object.keys(source)) {
        if (!KEYSTONE_IDS.includes(id)) fail('Unknown keystone: ' + id);
        if (ownValue(source, id) !== true) fail('Keystone modifier must be true: ' + id);
        target[id] = true;
      }
      out.keystones = target;
    }
    if (own(input, 'curses')) {
      const source = ownValue(input, 'curses');
      if (!isRecord(source)) fail('curses modifiers must be an object');
      const target = {};
      for (const key of Object.keys(source)) {
        if (!['effect', 'limit'].includes(key)) fail('Unknown curses modifier: ' + key);
        const value = finiteModifier(ownValue(source, key), 'curses.' + key);
        if (key === 'limit' && (!Number.isInteger(value) || value < 0)) fail('curses.limit modifier must be a non-negative integer');
        target[key] = value;
      }
      out.curses = target;
    }
    if (own(input, 'charges')) {
      const source = ownValue(input, 'charges');
      if (!isRecord(source)) fail('charges modifiers must be an object');
      const target = {};
      for (const key of Object.keys(source)) {
        if (!['max', 'min', 'duration', 'effects', 'gainOn'].includes(key)) fail('Unknown charges modifier: ' + key);
        const values = ownValue(source, key);
        if (!isRecord(values)) fail('charges.' + key + ' modifiers must be an object');
        const inner = {};
        if (key === 'max' || key === 'min' || key === 'duration') {
          for (const type of Object.keys(values)) {
            if (!CHARGE_TYPES.includes(type)) fail('Unknown charges.' + key + ' type: ' + type);
            const value = finiteModifier(ownValue(values, type), 'charges.' + key + '.' + type);
            if ((key === 'max' || key === 'min') && !Number.isInteger(value)) fail('charges.' + key + ' modifier must be an integer: ' + type);
            inner[type] = value;
          }
        } else if (key === 'effects') {
          for (const type of Object.keys(values)) {
            if (!CHARGE_TYPES.includes(type)) fail('Unknown charges.effects type: ' + type);
            const axes = ownValue(values, type);
            if (!isRecord(axes)) fail('charges.effects.' + type + ' modifiers must be an object');
            const axisOut = {};
            for (const axis of Object.keys(axes)) {
              if (!CHARGE_EFFECT_AXES.includes(axis)) fail('Unknown charges.effects.' + type + ' modifier: ' + axis);
              axisOut[axis] = finiteModifier(ownValue(axes, axis), 'charges.effects.' + type + '.' + axis);
            }
            inner[type] = axisOut;
          }
        } else {
          for (const trigger of Object.keys(values)) {
            if (!CHARGE_GAIN_TRIGGERS.includes(trigger)) fail('Unknown charges.gainOn trigger: ' + trigger);
            const byType = ownValue(values, trigger);
            if (!isRecord(byType)) fail('charges.gainOn.' + trigger + ' modifiers must be an object');
            const typeOut = {};
            for (const type of Object.keys(byType)) {
              if (!CHARGE_TYPES.includes(type)) fail('Unknown charges.gainOn.' + trigger + ' type: ' + type);
              typeOut[type] = finiteModifier(ownValue(byType, type), 'charges.gainOn.' + trigger + '.' + type);
            }
            inner[trigger] = typeOut;
          }
        }
        target[key] = inner;
      }
      out.charges = target;
    }
    if (own(input, 'ailments')) {
      const source = ownValue(input, 'ailments');
      if (!isRecord(source)) fail('ailments modifiers must be an object');
      const target = {};
      for (const kind of Object.keys(source)) {
        if (!AILMENT_KINDS.includes(kind)) fail('Unknown ailments modifier: ' + kind);
        const values = ownValue(source, kind);
        if (!isRecord(values)) fail('ailments.' + kind + ' modifiers must be an object');
        const inner = {};
        for (const type of Object.keys(values)) {
          if (!AILMENT_MODIFIER_TYPES.includes(type)) fail('Unknown ailments type: ' + type);
          inner[type] = finiteModifier(ownValue(values, type), 'ailments.' + kind + '.' + type);
        }
        target[kind] = inner;
      }
      out.ailments = target;
    }
    if (own(input, 'regeneration')) {
      const source = ownValue(input, 'regeneration');
      if (!isRecord(source)) fail('regeneration modifiers must be an object');
      const target = {};
      for (const kind of Object.keys(source)) {
        if (!REGEN_KINDS.includes(kind)) fail('Unknown regeneration modifier: ' + kind);
        const values = ownValue(source, kind);
        if (!isRecord(values)) fail('regeneration.' + kind + ' modifiers must be an object');
        const inner = {};
        for (const pool of Object.keys(values)) {
          if (!REGEN_POOLS.includes(pool)) fail('Unknown regeneration pool: ' + pool);
          inner[pool] = finiteModifier(ownValue(values, pool), 'regeneration.' + kind + '.' + pool);
        }
        target[kind] = inner;
      }
      out.regeneration = target;
    }
    if (own(input, 'increased')) {
      const source = ownValue(input, 'increased');
      if (!isRecord(source)) fail('increased modifiers must be an object');
      const target = {};
      for (const subkey of Object.keys(source)) {
        if (!['maxLife', 'maxMana', 'armor', 'evasion', 'maxEnergyShield', 'accuracy'].includes(subkey)) fail('Unknown increased modifier: ' + subkey);
        target[subkey] = finiteModifier(source[subkey], 'increased.' + subkey);
      }
      out.increased = target;
    }
    // Etapa 2, Fase 4 — área de efeito: ofEffect escala os raios/áreas do
    // loop; damage é o increased de dano das skills em área e DOBRA no
    // bucket qualified.area.damage na agregação (um só caminho de consumo).
    if (own(input, 'area')) {
      const source = ownValue(input, 'area');
      if (!isRecord(source)) fail('area modifiers must be an object');
      const target = {};
      for (const subkey of Object.keys(source)) {
        if (!['ofEffect', 'damage'].includes(subkey)) fail('Unknown area modifier: ' + subkey);
        target[subkey] = finiteModifier(ownValue(source, subkey), 'area.' + subkey);
      }
      out.area = target;
    }
    // Conversão e ganho-como-extra: { <origem>: { <destino>: fração } }.
    // Frações podem passar de 1 na soma (a conversão escala proporcional no
    // consumo, como no PoE); origem igual ao destino é rejeitada. O helper
    // serve o topo e os baldes de entidade da Fase 5 (conversão de lacaios).
    const conversionMap = (source, label) => {
      if (!isRecord(source)) fail(label + ' modifiers must be an object');
      const target = {};
      for (const from of Object.keys(source)) {
        if (!DAMAGE_TYPES.includes(from)) fail('Unknown ' + label + ' origin: ' + from);
        const dests = ownValue(source, from);
        if (!isRecord(dests)) fail(label + '.' + from + ' modifiers must be an object');
        const inner = {};
        for (const to of Object.keys(dests)) {
          if (!DAMAGE_TYPES.includes(to)) fail('Unknown ' + label + ' destination: ' + to);
          if (to === from) fail(label + ' cannot map a type onto itself: ' + from);
          inner[to] = finiteModifier(ownValue(dests, to), label + '.' + from + '.' + to);
        }
        target[from] = inner;
      }
      return target;
    };
    for (const key of ['conversion', 'gainAsExtra']) {
      if (!own(input, key)) continue;
      out[key] = conversionMap(ownValue(input, key), key);
    }
    // Fase 7: damageTakenAs reusa o mesmo mapa origem->destino (a conversao
    // acontece do lado de quem SOFRE o golpe, antes da mitigacao).
    if (own(input, 'damageTakenAs')) out.damageTakenAs = conversionMap(ownValue(input, 'damageTakenAs'), 'damageTakenAs');
    // Buckets qualificados: um por qualificador conhecido, cada um com os
    // eixos que o contexto de golpe sabe honrar (dano, crítico, velocidades,
    // bloqueio, precisão, ailments). Qualquer outra chave é rejeitada —
    // fail-closed também na autoria.
    if (own(input, 'qualified')) {
      const source = ownValue(input, 'qualified');
      if (!isRecord(source)) fail('qualified modifiers must be an object');
      const target = {};
      for (const qualifier of Object.keys(source)) {
        if (!QUALIFIERS.includes(qualifier)) fail('Unknown qualifier: ' + qualifier);
        const bucketSrc = ownValue(source, qualifier);
        if (!isRecord(bucketSrc)) fail('qualified.' + qualifier + ' modifiers must be an object');
        const bucket = {};
        for (const axis of Object.keys(bucketSrc)) {
          if (!['damage', 'critical', 'attackSpeed', 'castSpeed', 'block', 'accuracy', 'ailments', 'costEfficiency'].includes(axis)) {
            fail('Unknown qualified.' + qualifier + ' modifier: ' + axis);
          }
          const value = ownValue(bucketSrc, axis);
          if (axis === 'damage') bucket.damage = damageBucket(value, 'qualified.' + qualifier + '.damage');
          else if (axis === 'ailments') bucket.ailments = ailmentsBucket(value, 'qualified.' + qualifier + '.ailments');
          else if (axis === 'critical') {
            if (!isRecord(value)) fail('qualified.' + qualifier + '.critical modifiers must be an object');
            const crit = {};
            for (const subkey of Object.keys(value)) {
              if (!['chance', 'multiplier'].includes(subkey)) fail('Unknown qualified.' + qualifier + '.critical modifier: ' + subkey);
              crit[subkey] = finiteModifier(ownValue(value, subkey), 'qualified.' + qualifier + '.critical.' + subkey);
            }
            bucket.critical = crit;
          } else if (axis === 'accuracy') {
            if (!isRecord(value)) fail('qualified.' + qualifier + '.accuracy modifiers must be an object');
            const acc = {};
            for (const subkey of Object.keys(value)) {
              if (!['flat', 'increased'].includes(subkey)) fail('Unknown qualified.' + qualifier + '.accuracy modifier: ' + subkey);
              acc[subkey] = finiteModifier(ownValue(value, subkey), 'qualified.' + qualifier + '.accuracy.' + subkey);
            }
            bucket.accuracy = acc;
          } else {
            bucket[axis] = finiteModifier(value, 'qualified.' + qualifier + '.' + axis);
          }
        }
        target[qualifier] = bucket;
      }
      out.qualified = target;
    }
    // Etapa 2, Fase 5 — baldes de entidade: um por tipo de entidade do
    // jogo, cada um restrito aos eixos que aquele tipo consome de verdade
    // (ENTITY_AXES). `damage` reusa o damageBucket, `conversion`/
    // `gainAsExtra` reusam o conversionMap e `critical` é o par
    // chance/multiplier — mesma gramática dos baldes do personagem.
    if (own(input, 'entities')) {
      const source = ownValue(input, 'entities');
      if (!isRecord(source)) fail('entities modifiers must be an object');
      const target = {};
      for (const kind of Object.keys(source)) {
        if (!ENTITY_KINDS.includes(kind)) fail('Unknown entity kind: ' + kind);
        const bucketSrc = ownValue(source, kind);
        if (!isRecord(bucketSrc)) fail('entities.' + kind + ' modifiers must be an object');
        const bucket = {};
        for (const axis of Object.keys(bucketSrc)) {
          if (!ENTITY_AXES[kind].includes(axis)) fail('Unknown entities.' + kind + ' modifier: ' + axis);
          const value = ownValue(bucketSrc, axis);
          if (axis === 'damage') bucket.damage = damageBucket(value, 'entities.' + kind + '.damage');
          else if (axis === 'conversion' || axis === 'gainAsExtra') bucket[axis] = conversionMap(value, 'entities.' + kind + '.' + axis);
          else if (axis === 'critical') {
            if (!isRecord(value)) fail('entities.' + kind + '.critical modifiers must be an object');
            const crit = {};
            for (const subkey of Object.keys(value)) {
              if (!['chance', 'multiplier'].includes(subkey)) fail('Unknown entities.' + kind + '.critical modifier: ' + subkey);
              crit[subkey] = finiteModifier(ownValue(value, subkey), 'entities.' + kind + '.critical.' + subkey);
            }
            bucket.critical = crit;
          } else {
            bucket[axis] = finiteModifier(value, 'entities.' + kind + '.' + axis);
          }
        }
        target[kind] = bucket;
      }
      out.entities = target;
    }
    return out;
  }
  function edgeKey(a, b) { return a < b ? JSON.stringify([a, b]) : JSON.stringify([b, a]); }

  function createTree(config) {
    if (!isRecord(config)) fail('Tree config must be an object');
    for (const key of Object.keys(config)) if (!['nodes', 'connections', 'rootId'].includes(key)) fail('Unknown tree field: ' + key);
    const rawNodes = ownValue(config, 'nodes'), rootId = ownValue(config, 'rootId');
    if (!Array.isArray(rawNodes) || rawNodes.length < 1 || rawNodes.length > MAX_NODES) fail('Tree nodes must be a non-empty bounded array');
    if (!validId(rootId)) fail('Invalid rootId');
    const nodes = [], byId = new Map(), classStarts = new Map();
    for (const raw of rawNodes) {
      if (!isRecord(raw) || !validId(ownValue(raw, 'id'))) fail('Invalid node or node id');
      for (const key of Object.keys(raw)) if (!['id', 'modifiers', 'startFor'].includes(key)) fail('Unknown node field: ' + key);
      const nodeId = ownValue(raw, 'id');
      if (byId.has(nodeId)) fail('Duplicate node id: ' + nodeId);
      const node = { id: nodeId, modifiers: normalizeModifiers(own(raw, 'modifiers') ? ownValue(raw, 'modifiers') : {}, nodeId) };
      if (own(raw, 'startFor')) {
        const startFor = ownValue(raw, 'startFor');
        if (!validId(startFor)) fail('Invalid class start id for node: ' + nodeId);
        if (nodeId === rootId) fail('The root node cannot be a class start node');
        if (classStarts.has(startFor)) fail('Duplicate class start for class: ' + startFor);
        classStarts.set(startFor, nodeId);
        node.startFor = startFor;
      }
      byId.set(node.id, node);
      nodes.push(node);
    }
    if (!byId.has(rootId)) fail('Root node does not exist');
    const rawEdges = own(config, 'connections') ? ownValue(config, 'connections') : [];
    if (!Array.isArray(rawEdges) || rawEdges.length > MAX_CONNECTIONS) fail('Connections must be a bounded array');
    const connections = [], neighbors = new Map(nodes.map(node => [node.id, new Set()])), seen = new Set();
    for (const edge of rawEdges) {
      if (!Array.isArray(edge) || edge.length !== 2 || !own(edge, '0') || !own(edge, '1') || !validId(ownValue(edge, '0')) || !validId(ownValue(edge, '1'))) fail('Each connection must contain two node ids');
      const a = ownValue(edge, '0'), b = ownValue(edge, '1');
      if (a === b) fail('Self-connections are not allowed: ' + a);
      if (!byId.has(a) || !byId.has(b)) fail('Connection references an unknown node');
      const key = edgeKey(a, b);
      if (seen.has(key)) fail('Duplicate connection');
      seen.add(key);
      neighbors.get(a).add(b);
      neighbors.get(b).add(a);
      connections.push([a, b]);
    }
    const tree = deepFreeze({ rootId, nodes, connections });
    TREE_DATA.set(tree, { byId, neighbors, classStarts });
    return tree;
  }

  function treeData(tree) {
    const data = tree && TREE_DATA.get(tree);
    if (!data) fail('Expected a tree created by createTree');
    return data;
  }
  function normalizeIdList(ids, data, label) {
    if (!Array.isArray(ids) || ids.length > MAX_NODES) fail(label + ' must be a bounded array');
    const unique = new Set();
    for (const id of ids) {
      if (!validId(id) || !data.byId.has(id)) fail(label + ' contains an unknown node id');
      if (unique.has(id)) fail(label + ' contains duplicate node ids');
      unique.add(id);
    }
    return unique;
  }
  function connectedSet(rootId, chosen, neighbors) {
    if (!chosen.has(rootId)) return false;
    const visited = new Set([rootId]), queue = [rootId];
    for (let i = 0; i < queue.length; i++) {
      for (const next of neighbors.get(queue[i])) {
        if (chosen.has(next) && !visited.has(next)) { visited.add(next); queue.push(next); }
      }
    }
    return visited.size === chosen.size;
  }
  function makeState(allocated, unspentPoints, totalPoints, classId) {
    const state = { allocatedIds: Array.from(allocated).sort(), unspentPoints, totalPoints };
    if (classId !== undefined) state.classId = classId;
    return deepFreeze(state);
  }
  function evolveState(state, allocated, unspentPoints, totalPoints) {
    return makeState(allocated, unspentPoints, totalPoints, own(state, 'classId') ? ownValue(state, 'classId') : undefined);
  }
  function validPointCount(n) { return Number.isSafeInteger(n) && n >= 0 && n <= MAX_POINTS; }
  // The anchor is the free node every allocated network must hang from: the
  // tree root for legacy states, or the class start node for class states.
  // Point accounting is identical in both cases (exactly one free node).
  function anchorFor(tree, data, state) {
    if (!own(state, 'classId')) return tree.rootId;
    const classId = ownValue(state, 'classId');
    if (!validId(classId)) fail('Invalid class id in state');
    const start = data.classStarts.get(classId);
    if (!start) fail('Tree has no start node for class: ' + classId);
    return start;
  }
  function assertState(tree, state) {
    const data = treeData(tree);
    if (!isRecord(state)) fail('State must be an object');
    for (const key of Object.keys(state)) if (!['allocatedIds', 'unspentPoints', 'totalPoints', 'classId'].includes(key)) fail('Unknown state field: ' + key);
    for (const key of ['allocatedIds', 'unspentPoints', 'totalPoints']) if (!own(state, key)) fail('Missing state field: ' + key);
    const allocatedIds = ownValue(state, 'allocatedIds');
    const unspentPoints = ownValue(state, 'unspentPoints');
    const totalPoints = ownValue(state, 'totalPoints');
    const allocated = normalizeIdList(allocatedIds, data, 'allocatedIds');
    const anchor = anchorFor(tree, data, state);
    if (!allocated.has(anchor)) fail(own(state, 'classId') ? 'The class start node must always be allocated' : 'The root node must always be allocated');
    if (!connectedSet(anchor, allocated, data.neighbors)) fail(own(state, 'classId') ? 'Allocated nodes must remain connected to the class start' : 'Allocated nodes must remain connected to the root');
    if (!validPointCount(unspentPoints) || !validPointCount(totalPoints)) fail('Point counts must be bounded non-negative integers');
    if (totalPoints !== unspentPoints + allocated.size - 1) fail('Point accounting does not match allocated nodes');
    return { data, allocated, anchor };
  }

  function createState(tree, options) {
    const data = treeData(tree);
    const opts = options === undefined ? {} : options;
    if (!isRecord(opts)) fail('State options must be an object');
    for (const key of Object.keys(opts)) if (!['startingPoints', 'classId'].includes(key)) fail('Unknown state option: ' + key);
    const points = own(opts, 'startingPoints') ? ownValue(opts, 'startingPoints') : 0;
    if (!validPointCount(points)) fail('startingPoints must be a bounded non-negative integer');
    if (own(opts, 'classId')) {
      const classId = ownValue(opts, 'classId');
      if (!validId(classId) || !data.classStarts.has(classId)) fail('Unknown class id: ' + String(classId));
      return makeState([data.classStarts.get(classId)], points, points, classId);
    }
    return makeState([tree.rootId], points, points);
  }
  function grantPoints(tree, state, amount) {
    const { allocated } = assertState(tree, state);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_POINTS || state.totalPoints + amount > MAX_POINTS) fail('Granted points must be a positive bounded integer');
    return evolveState(state, allocated, state.unspentPoints + amount, state.totalPoints + amount);
  }
  function allocateNode(tree, state, nodeId) {
    const { data, allocated } = assertState(tree, state);
    if (!validId(nodeId) || !data.byId.has(nodeId)) fail('Unknown node id: ' + nodeId);
    if (allocated.has(nodeId)) fail('Node is already allocated: ' + nodeId);
    if (state.unspentPoints < 1) fail('No unspent passive points');
    const adjacent = data.neighbors.get(nodeId);
    let touchesAllocated = false;
    for (const id of adjacent) if (allocated.has(id)) { touchesAllocated = true; break; }
    if (!touchesAllocated) fail('Node must connect to the allocated network');
    allocated.add(nodeId);
    return evolveState(state, allocated, state.unspentPoints - 1, state.totalPoints);
  }
  function removeNode(tree, state, nodeId) {
    const { data, allocated, anchor } = assertState(tree, state);
    if (!validId(nodeId) || !allocated.has(nodeId)) fail('Node is not allocated: ' + nodeId);
    if (nodeId === anchor) fail(own(state, 'classId') ? 'The class start node cannot be removed' : 'The root node cannot be removed');
    allocated.delete(nodeId);
    if (!connectedSet(anchor, allocated, data.neighbors)) fail('Removal would disconnect allocated nodes');
    return evolveState(state, allocated, state.unspentPoints + 1, state.totalPoints);
  }
  function serializeSave(tree, state) {
    assertState(tree, state);
    if (own(state, 'classId')) {
      return { version: 2, classId: ownValue(state, 'classId'), allocatedIds: state.allocatedIds.slice(), unspentPoints: state.unspentPoints, totalPoints: state.totalPoints };
    }
    return { version: 1, allocatedIds: state.allocatedIds.slice(), unspentPoints: state.unspentPoints, totalPoints: state.totalPoints };
  }
  function validateSave(tree, save, constraints) {
    try {
      treeData(tree);
      const limits = constraints === undefined ? {} : constraints;
      if (!isRecord(limits)) fail('Save constraints must be an object');
      for (const key of Object.keys(limits)) if (key !== 'maxTotalPoints') fail('Unknown save constraint: ' + key);
      const maxTotalPoints = ownValue(limits, 'maxTotalPoints');
      if (maxTotalPoints !== undefined && !validPointCount(maxTotalPoints)) fail('maxTotalPoints must be a bounded non-negative integer');
      const version = isRecord(save) ? ownValue(save, 'version') : undefined;
      if (version !== 1 && version !== 2) fail('Unsupported or malformed passive save');
      // v1: legacy state anchored at the tree root. v2: class state; it must
      // carry the classId and validates against that class's start node.
      const fields = version === 2
        ? ['version', 'classId', 'allocatedIds', 'unspentPoints', 'totalPoints']
        : ['version', 'allocatedIds', 'unspentPoints', 'totalPoints'];
      for (const key of Object.keys(save)) if (!fields.includes(key)) fail('Unknown save field: ' + key);
      for (const key of fields) if (!own(save, key)) fail('Missing save field: ' + key);
      const state = { allocatedIds: ownValue(save, 'allocatedIds'), unspentPoints: ownValue(save, 'unspentPoints'), totalPoints: ownValue(save, 'totalPoints') };
      if (version === 2) {
        if (typeof ownValue(save, 'classId') !== 'string') fail('Missing save field: classId');
        state.classId = ownValue(save, 'classId');
      }
      assertState(tree, state);
      if (maxTotalPoints !== undefined && state.totalPoints > maxTotalPoints) fail('Save exceeds trusted maxTotalPoints');
      return { valid: true, errors: [], state: makeState(state.allocatedIds, state.unspentPoints, state.totalPoints, state.classId) };
    } catch (error) {
      return { valid: false, errors: [error && error.message ? error.message : 'Invalid passive save'] };
    }
  }
  function aggregateEffects(tree, state) {
    const { data, allocated } = assertState(tree, state);
    const sums = { maxLife: 0, maxMana: 0, armor: 0, evasion: 0, reservedLife: 0, reservedMana: 0,
      maxEnergyShield: 0, energyShieldRechargeRate: 0, block: 0, movementSpeed: 0, accuracy: 0,
      damage: {}, damageIncreased: {}, damageMoreFactor: {}, attributes: {}, reservationEfficiency: {}, minionLimits: {}, flags: {},
      resistances: {}, maxResistances: {}, critical: { chance: 0, multiplier: 0 },
      regeneration: { flat: {}, percent: {}, rate: {} },
      ailments: { chance: {}, damage: {}, duration: {}, effect: {} },
      penetration: {}, impale: { chance: 0, effect: 0 },
      leech: { life: 0, mana: 0, energyShield: 0, rate: 0 },
      attackSpeed: 0, castSpeed: 0,
      area: { ofEffect: 0, damage: 0 },
      conversion: {}, gainAsExtra: {}, qualified: {}, entities: {},
      suppression: { chance: 0, prevented: 0 },
      manaCost: { flat: 0, increased: 0, efficiency: 0, curseEfficiency: 0 },
      duration: { skill: 0, curse: 0 },
      charges: { max: {}, min: {}, duration: {}, effects: {}, gainOn: {} },
      curses: { effect: 0, limit: 0 },
      gains: { lifeOnHit: 0, manaOnHit: 0, lifeOnKill: 0, manaOnKill: 0, energyShieldOnKill: 0, lifeOnKillPercent: 0, manaOnKillPercent: 0 },
      attributePercent: {},
      warcries: { effect: 0, duration: 0, cooldownRecovery: 0 },
      brands: { damage: 0, duration: 0, attachmentRange: 0 },
      retaliation: { damage: 0, cooldownRecovery: 0 },
      rage: { maxStacks: 0, gainPerHit: 0, effect: 0, lossSlower: 0 },
      damageTaken: {}, damageTakenAs: {}, damageTakenFlat: {},
      flasks: { effect: 0, duration: 0, lifeRecovery: 0, manaRecovery: 0 },
      recoup: { life: 0, mana: 0 },
      buffs: { onslaughtEffect: 0 },
      projectiles: { count: 0 },
      keystones: {},
      increased: { maxLife: 0, maxMana: 0, armor: 0, evasion: 0, maxEnergyShield: 0, accuracy: 0 } };
    // Fase 6: baldes de carga zerados por tipo/gatilho e percentuais de
    // atributo zerados, na forma que o loop e os sistemas consomem.
    for (const type of CHARGE_TYPES) {
      sums.charges.max[type] = 0; sums.charges.min[type] = 0; sums.charges.duration[type] = 0;
      sums.charges.effects[type] = {};
      for (const axis of CHARGE_EFFECT_AXES) sums.charges.effects[type][axis] = 0;
    }
    for (const trigger of CHARGE_GAIN_TRIGGERS) { sums.charges.gainOn[trigger] = {}; for (const type of CHARGE_TYPES) sums.charges.gainOn[trigger][type] = 0; }
    for (const type of ATTRIBUTE_TYPES) sums.attributePercent[type] = 0;
    // Fase 4: um bucket zerado por qualificador, na mesma forma do
    // vocabulário (dano por elemento, ailments por tipo já expandidos do
    // 'all' na soma, como nos buckets globais).
    const zeroQualifiedBucket = () => {
      const bucket = { damage: {}, damageIncreased: {}, damageMoreFactor: {}, critical: { chance: 0, multiplier: 0 },
        attackSpeed: 0, castSpeed: 0, block: 0, accuracy: { flat: 0, increased: 0 }, costEfficiency: 0,
        ailments: { chance: {}, damage: {}, duration: {}, effect: {} } };
      for (const type of DAMAGE_TYPES) { bucket.damage[type] = 0; bucket.damageIncreased[type] = 0; bucket.damageMoreFactor[type] = 1; }
      for (const kind of AILMENT_KINDS) for (const type of AILMENT_TYPES) bucket.ailments[kind][type] = 0;
      return bucket;
    };
    for (const qualifier of QUALIFIERS) sums.qualified[qualifier] = zeroQualifiedBucket();
    // Fase 5: um balde zerado por tipo de entidade, na forma dividida que
    // o applyEntityEffects consome (dano plano/increased/moreFactor por
    // elemento, matrizes de conversão/ganho completas).
    const zeroEntityBucket = () => {
      const bucket = { damage: {}, damageIncreased: {}, damageMoreFactor: {}, life: 0, lifeMore: 0,
        attackSpeed: 0, castSpeed: 0, duration: 0, area: 0, triggerArea: 0,
        critical: { chance: 0, multiplier: 0 }, regeneration: 0, conversion: {}, gainAsExtra: {} };
      for (const type of DAMAGE_TYPES) {
        bucket.damage[type] = 0; bucket.damageIncreased[type] = 0; bucket.damageMoreFactor[type] = 1;
        bucket.conversion[type] = {}; bucket.gainAsExtra[type] = {};
        for (const dest of DAMAGE_TYPES) { bucket.conversion[type][dest] = 0; bucket.gainAsExtra[type][dest] = 0; }
      }
      return bucket;
    };
    for (const kind of ENTITY_KINDS) sums.entities[kind] = zeroEntityBucket();
    for (const type of DAMAGE_TYPES) { sums.conversion[type] = {}; sums.gainAsExtra[type] = {}; sums.damageTakenAs[type] = {}; for (const dest of DAMAGE_TYPES) { sums.conversion[type][dest] = 0; sums.gainAsExtra[type][dest] = 0; sums.damageTakenAs[type][dest] = 0; } }
    for (const type of DAMAGE_TYPES) { sums.damageTaken[type] = 0; sums.damageTakenFlat[type] = 0; }
    for (const kind of AILMENT_KINDS) for (const type of AILMENT_TYPES) sums.ailments[kind][type] = 0;
    for (const type of RESISTANCE_TYPES) sums.penetration[type] = 0;
    for (const type of DAMAGE_TYPES) { sums.damage[type] = 0; sums.damageIncreased[type] = 0; sums.damageMoreFactor[type] = 1; }
    for (const type of ATTRIBUTE_TYPES) sums.attributes[type] = 0;
    for (const type of RESOURCES) sums.reservationEfficiency[type] = 0;
    for (const type of LIMIT_TYPES) sums.minionLimits[type] = 0;
    for (const type of FLAG_TYPES) sums.flags[type] = false;
    for (const type of RESISTANCE_TYPES) { sums.resistances[type] = 0; sums.maxResistances[type] = 0; }
    for (const kind of REGEN_KINDS) for (const pool of REGEN_POOLS) sums.regeneration[kind][pool] = 0;
    for (const id of Array.from(allocated).sort()) {
      const mods = data.byId.get(id).modifiers;
      for (const key of ['maxLife', 'maxMana', 'armor', 'evasion', 'reservedLife', 'reservedMana', 'maxEnergyShield', 'energyShieldRechargeRate', 'block', 'movementSpeed', 'accuracy', 'attackSpeed', 'castSpeed']) sums[key] = boundedAdd(sums[key], mods[key] || 0);
      // Fase 4: área, conversão/ganho e buckets qualificados. O `area.damage`
      // do nó dobra no bucket qualified.area (mesmo destino do consumo).
      sums.area.ofEffect = boundedAdd(sums.area.ofEffect, (mods.area && mods.area.ofEffect) || 0);
      sums.area.damage = boundedAdd(sums.area.damage, (mods.area && mods.area.damage) || 0);
      if (mods.area && mods.area.damage) {
        for (const type of DAMAGE_TYPES) sums.qualified.area.damageIncreased[type] = boundedAdd(sums.qualified.area.damageIncreased[type], mods.area.damage);
      }
      for (const mapKey of ['conversion', 'gainAsExtra']) {
        const map = mods[mapKey];
        if (!map) continue;
        for (const from of Object.keys(map)) for (const to of Object.keys(map[from])) sums[mapKey][from][to] = boundedAdd(sums[mapKey][from][to], map[from][to]);
      }
      if (mods.entities) {
        for (const kind of Object.keys(mods.entities)) {
          const src = mods.entities[kind], dst = sums.entities[kind];
          if (!dst) continue;
          for (const type of DAMAGE_TYPES) {
            const damage = src.damage || {};
            dst.damage[type] = boundedAdd(dst.damage[type], damage.flat && damage.flat[type] || 0);
            dst.damageIncreased[type] = boundedAdd(dst.damageIncreased[type], damage.increased && damage.increased[type] || 0);
            dst.damageMoreFactor[type] = boundedFactor(dst.damageMoreFactor[type], damage.more && damage.more[type] || 0);
          }
          for (const axis of ['life', 'lifeMore', 'attackSpeed', 'castSpeed', 'duration', 'area', 'triggerArea', 'regeneration']) dst[axis] = boundedAdd(dst[axis], src[axis] || 0);
          dst.critical.chance = boundedAdd(dst.critical.chance, (src.critical && src.critical.chance) || 0);
          dst.critical.multiplier = boundedAdd(dst.critical.multiplier, (src.critical && src.critical.multiplier) || 0);
          for (const mapKey of ['conversion', 'gainAsExtra']) {
            const map = src[mapKey];
            if (!map) continue;
            for (const from of Object.keys(map)) for (const to of Object.keys(map[from])) dst[mapKey][from][to] = boundedAdd(dst[mapKey][from][to], map[from][to]);
          }
        }
      }
      if (mods.qualified) {
        for (const qualifier of Object.keys(mods.qualified)) {
          const src = mods.qualified[qualifier], dst = sums.qualified[qualifier];
          if (!dst) continue;
          for (const type of DAMAGE_TYPES) {
            const damage = src.damage || {};
            dst.damage[type] = boundedAdd(dst.damage[type], damage.flat && damage.flat[type] || 0);
            dst.damageIncreased[type] = boundedAdd(dst.damageIncreased[type], damage.increased && damage.increased[type] || 0);
            dst.damageMoreFactor[type] = boundedFactor(dst.damageMoreFactor[type], damage.more && damage.more[type] || 0);
          }
          dst.critical.chance = boundedAdd(dst.critical.chance, (src.critical && src.critical.chance) || 0);
          dst.critical.multiplier = boundedAdd(dst.critical.multiplier, (src.critical && src.critical.multiplier) || 0);
          dst.attackSpeed = boundedAdd(dst.attackSpeed, src.attackSpeed || 0);
          dst.castSpeed = boundedAdd(dst.castSpeed, src.castSpeed || 0);
          dst.block = boundedAdd(dst.block, src.block || 0);
          dst.accuracy.flat = boundedAdd(dst.accuracy.flat, (src.accuracy && src.accuracy.flat) || 0);
          dst.accuracy.increased = boundedAdd(dst.accuracy.increased, (src.accuracy && src.accuracy.increased) || 0);
          dst.costEfficiency = boundedAdd(dst.costEfficiency, src.costEfficiency || 0);
          for (const kind of AILMENT_KINDS) {
            for (const type of AILMENT_TYPES) {
              dst.ailments[kind][type] = boundedAdd(dst.ailments[kind][type], (src.ailments && src.ailments[kind] && src.ailments[kind][type]) || 0);
              dst.ailments[kind][type] = boundedAdd(dst.ailments[kind][type], (src.ailments && src.ailments[kind] && src.ailments[kind].all) || 0);
            }
          }
        }
      }
      for (const key of ['maxLife', 'maxMana', 'armor', 'evasion', 'maxEnergyShield', 'accuracy']) sums.increased[key] = boundedAdd(sums.increased[key], (mods.increased && mods.increased[key]) || 0);
      for (const kind of AILMENT_KINDS) {
        for (const type of AILMENT_TYPES) {
          sums.ailments[kind][type] = boundedAdd(sums.ailments[kind][type], (mods.ailments && mods.ailments[kind] && mods.ailments[kind][type]) || 0);
          sums.ailments[kind][type] = boundedAdd(sums.ailments[kind][type], (mods.ailments && mods.ailments[kind] && mods.ailments[kind].all) || 0);
        }
      }
      for (const type of RESISTANCE_TYPES) {
        sums.penetration[type] = boundedAdd(sums.penetration[type], (mods.penetration && mods.penetration[type]) || 0);
        sums.penetration[type] = boundedAdd(sums.penetration[type], (mods.penetration && mods.penetration.all) || 0);
      }
      for (const key of IMPALE_KEYS) sums.impale[key] = boundedAdd(sums.impale[key], (mods.impale && mods.impale[key]) || 0);
      for (const key of LEECH_KEYS) sums.leech[key] = boundedAdd(sums.leech[key], (mods.leech && mods.leech[key]) || 0);
      // Fase 6: somas dos eixos medios (supressao, custo, duracao, ganhos,
      // percentuais de atributo, maldicoes e os baldes de carga).
      for (const key of ['chance', 'prevented']) sums.suppression[key] = boundedAdd(sums.suppression[key], (mods.suppression && mods.suppression[key]) || 0);
      for (const key of MANA_COST_KEYS) sums.manaCost[key] = boundedAdd(sums.manaCost[key], (mods.manaCost && mods.manaCost[key]) || 0);
      for (const key of DURATION_KEYS) sums.duration[key] = boundedAdd(sums.duration[key], (mods.duration && mods.duration[key]) || 0);
      for (const key of GAINS_KEYS) sums.gains[key] = boundedAdd(sums.gains[key], (mods.gains && mods.gains[key]) || 0);
      for (const type of ATTRIBUTE_TYPES) sums.attributePercent[type] = boundedAdd(sums.attributePercent[type], (mods.attributePercent && mods.attributePercent[type]) || 0);
      sums.curses.effect = boundedAdd(sums.curses.effect, (mods.curses && mods.curses.effect) || 0);
      sums.curses.limit = boundedAdd(sums.curses.limit, (mods.curses && mods.curses.limit) || 0);
      if (mods.charges) {
        for (const key of ['max', 'min', 'duration']) for (const type of CHARGE_TYPES) sums.charges[key][type] = boundedAdd(sums.charges[key][type], (mods.charges[key] && mods.charges[key][type]) || 0);
        for (const type of CHARGE_TYPES) for (const axis of CHARGE_EFFECT_AXES) sums.charges.effects[type][axis] = boundedAdd(sums.charges.effects[type][axis], (mods.charges.effects && mods.charges.effects[type] && mods.charges.effects[type][axis]) || 0);
        for (const trigger of CHARGE_GAIN_TRIGGERS) for (const type of CHARGE_TYPES) sums.charges.gainOn[trigger][type] = boundedAdd(sums.charges.gainOn[trigger][type], (mods.charges.gainOn && mods.charges.gainOn[trigger] && mods.charges.gainOn[trigger][type]) || 0);
      }
      // Fase 7: somas dos sistemas proprios (warcries, brands, retaliacao,
      // rage, frascos, recoup, buffs, projeteis e o dano sofrido avancado).
      for (const key of WARCRY_KEYS) sums.warcries[key] = boundedAdd(sums.warcries[key], (mods.warcries && mods.warcries[key]) || 0);
      for (const key of BRAND_KEYS) sums.brands[key] = boundedAdd(sums.brands[key], (mods.brands && mods.brands[key]) || 0);
      for (const key of RETALIATION_KEYS) sums.retaliation[key] = boundedAdd(sums.retaliation[key], (mods.retaliation && mods.retaliation[key]) || 0);
      for (const key of RAGE_KEYS) sums.rage[key] = boundedAdd(sums.rage[key], (mods.rage && mods.rage[key]) || 0);
      for (const key of FLASK_KEYS) sums.flasks[key] = boundedAdd(sums.flasks[key], (mods.flasks && mods.flasks[key]) || 0);
      for (const key of RECOUP_KEYS) sums.recoup[key] = boundedAdd(sums.recoup[key], (mods.recoup && mods.recoup[key]) || 0);
      sums.buffs.onslaughtEffect = boundedAdd(sums.buffs.onslaughtEffect, (mods.buffs && mods.buffs.onslaughtEffect) || 0);
      sums.projectiles.count = boundedAdd(sums.projectiles.count, (mods.projectiles && mods.projectiles.count) || 0);
      for (const type of DAMAGE_TYPES) {
        sums.damageTaken[type] = boundedAdd(sums.damageTaken[type], (mods.damageTaken && mods.damageTaken[type]) || 0);
        sums.damageTakenFlat[type] = boundedAdd(sums.damageTakenFlat[type], (mods.damageTakenFlat && mods.damageTakenFlat[type]) || 0);
      }
      if (mods.damageTakenAs) {
        for (const from of Object.keys(mods.damageTakenAs)) for (const to of Object.keys(mods.damageTakenAs[from])) sums.damageTakenAs[from][to] = boundedAdd(sums.damageTakenAs[from][to], mods.damageTakenAs[from][to]);
      }
      for (const type of DAMAGE_TYPES) {
        const damage = mods.damage || {};
        sums.damage[type] = boundedAdd(sums.damage[type], damage.flat && damage.flat[type] || 0);
        sums.damageIncreased[type] = boundedAdd(sums.damageIncreased[type], damage.increased && damage.increased[type] || 0);
        sums.damageMoreFactor[type] = boundedFactor(sums.damageMoreFactor[type], damage.more && damage.more[type] || 0);
      }
      for (const group of ['attributes', 'reservationEfficiency', 'minionLimits']) {
        for (const key of Object.keys(mods[group] || {})) sums[group][key] = boundedAdd(sums[group][key], mods[group][key]);
      }
      // 'all' resistances expand onto the three elementals only (chaos keeps
      // its own lines, exactly like PoE's "all Elemental Resistances").
      for (const type of RESISTANCE_TYPES) {
        sums.resistances[type] = boundedAdd(sums.resistances[type], (mods.resistances && mods.resistances[type]) || 0);
        sums.maxResistances[type] = boundedAdd(sums.maxResistances[type], (mods.maxResistances && mods.maxResistances[type]) || 0);
      }
      for (const type of ['fire', 'cold', 'lightning']) {
        sums.resistances[type] = boundedAdd(sums.resistances[type], (mods.resistances && mods.resistances.all) || 0);
        sums.maxResistances[type] = boundedAdd(sums.maxResistances[type], (mods.maxResistances && mods.maxResistances.all) || 0);
      }
      sums.critical.chance = boundedAdd(sums.critical.chance, (mods.critical && mods.critical.chance) || 0);
      sums.critical.multiplier = boundedAdd(sums.critical.multiplier, (mods.critical && mods.critical.multiplier) || 0);
      for (const kind of REGEN_KINDS) {
        for (const pool of REGEN_POOLS) sums.regeneration[kind][pool] = boundedAdd(sums.regeneration[kind][pool], (mods.regeneration && mods.regeneration[kind] && mods.regeneration[kind][pool]) || 0);
      }
      for (const key of Object.keys(mods.flags || {})) sums.flags[key] = sums.flags[key] || mods.flags[key];
      // Fase 8: o conjunto de keystones alocadas (união dos nós; keystone
      // é presença, não soma).
      if (mods.keystones) for (const id of Object.keys(mods.keystones)) sums.keystones[id] = true;
    }
    return sums;
  }
  function safeBaseNumber(value) { return typeof value === 'number' && Number.isFinite(value) ? clamp(value, -1e9, 1e9) : 0; }
  function applyPassiveEffects(baseCharacter, tree, state) {
    const effects = aggregateEffects(tree, state), src = record(baseCharacter);
    const next = copyOwnData(src);
    const attrsSrc = record(ownValue(src, 'attributes'));
    const attrs = copyOwnData(attrsSrc);
    // Fase 6: o percentual de atributo compoe DEPOIS do flat, como no PoE
    // ((base + flat) x (1 + pct)); com pct 0 o resultado e identico ao legado.
    for (const key of ATTRIBUTE_TYPES) attrs[key] = Math.max(0, (safeBaseNumber(ownValue(attrsSrc, key)) + effects.attributes[key]) * Math.max(0, 1 + effects.attributePercent[key]));
    next.attributes = attrs;
    const resourcesSrc = record(ownValue(src, 'resources'));
    const resources = copyOwnData(resourcesSrc);
    for (const key of RESOURCES) {
      const poolSrc = record(ownValue(resourcesSrc, key));
      const pool = copyOwnData(poolSrc);
      const maxBonus = key === 'life' ? effects.maxLife : effects.maxMana;
      const increasedFactor = Math.max(0, 1 + (key === 'life' ? effects.increased.maxLife : effects.increased.maxMana));
      const max = Math.max(0, (safeBaseNumber(ownValue(poolSrc, 'max')) + maxBonus) * increasedFactor);
      pool.max = max;
      pool.current = clamp(safeBaseNumber(ownValue(poolSrc, 'current')), 0, max);
      resources[key] = pool;
    }
    next.resources = resources;
    // Energy Shield pool (Etapa 2, Fase 1): composed only when the base
    // character carries the pool — max = (base + flat) × (1 + increased),
    // the same shape as life/mana. Callers that derive the base max from
    // attributes (the game loop) correct the derived part themselves.
    if (own(resourcesSrc, 'energyShield')) {
      const poolSrc = record(ownValue(resourcesSrc, 'energyShield'));
      const pool = copyOwnData(poolSrc);
      const max = Math.max(0, (safeBaseNumber(ownValue(poolSrc, 'max')) + effects.maxEnergyShield) * Math.max(0, 1 + effects.increased.maxEnergyShield));
      pool.max = max;
      pool.current = clamp(safeBaseNumber(ownValue(poolSrc, 'current')), 0, max);
      resources.energyShield = pool;
    }
    const defenseSrc = record(ownValue(src, 'defense'));
    const defense = copyOwnData(defenseSrc);
    defense.armor = Math.max(0, (safeBaseNumber(ownValue(defenseSrc, 'armor')) + effects.armor) * Math.max(0, 1 + effects.increased.armor));
    defense.evasion = Math.max(0, (safeBaseNumber(ownValue(defenseSrc, 'evasion')) + effects.evasion) * Math.max(0, 1 + effects.increased.evasion));
    // Resistances (Fase 1): passives write into the same pool gear feeds —
    // value = base + aggregate (no clamp here; combat clamps per element to
    // the cap). Caps ride along as defense.resistanceCaps (base 0.75 each,
    // raised by maxResistances) so createCombatant can honour them.
    if (own(defenseSrc, 'resistances')) {
      const resistSrc = record(ownValue(defenseSrc, 'resistances'));
      const capsSrc = record(ownValue(defenseSrc, 'resistanceCaps'));
      const resistances = copyOwnData(resistSrc), caps = copyOwnData(capsSrc);
      for (const type of RESISTANCE_TYPES) {
        resistances[type] = safeBaseNumber(ownValue(resistSrc, type)) + effects.resistances[type];
        caps[type] = (own(capsSrc, type) ? safeBaseNumber(ownValue(capsSrc, type)) : 0.75) + effects.maxResistances[type];
      }
      defense.resistances = resistances;
      defense.resistanceCaps = caps;
    }
    // Block (Fase 1): one shared chance, summed onto the gear value — the
    // attack/spell split is Fase 4, the motor's block is already unified.
    if (own(defenseSrc, 'blockChance')) defense.blockChance = safeBaseNumber(ownValue(defenseSrc, 'blockChance')) + effects.block;
    // Supressao de magia (Fase 6): chance e prevencao compoem sobre a base
    // quando o personagem carrega os campos; o motor de combate le os dois
    // de defense.spellSuppression / defense.suppressionPrevented.
    if (own(defenseSrc, 'spellSuppression') || own(defenseSrc, 'suppressionPrevented')) {
      defense.spellSuppression = clamp(safeBaseNumber(ownValue(defenseSrc, 'spellSuppression')) + effects.suppression.chance, 0, 1);
      defense.suppressionPrevented = clamp(safeBaseNumber(ownValue(defenseSrc, 'suppressionPrevented')) + effects.suppression.prevented, 0, 1);
    }
    next.defense = defense;
    const damageSrc = record(ownValue(src, 'damage'));
    const damage = copyOwnData(damageSrc);
    for (const key of DAMAGE_TYPES) {
      const flat = safeBaseNumber(ownValue(damageSrc, key)) + effects.damage[key];
      const increasedFactor = Math.max(0, 1 + effects.damageIncreased[key]);
      damage[key] = clamp(Math.max(0, flat) * increasedFactor * effects.damageMoreFactor[key], 0, MAX_EFFECT);
    }
    next.damage = damage;
    // Critical (Fase 1): replaces the loop's hand-written fixed crit with the
    // PoE composition over the base the caller supplies — chance scales
    // multiplicatively (base × (1 + Σ increased)), multiplier adds
    // (base + Σ "+% to multiplier"). With no crit passives both reduce to
    // the base untouched (the loop's base is the legacy .05 / 1.5).
    if (own(src, 'critical')) {
      const critSrc = record(ownValue(src, 'critical'));
      const baseChance = own(critSrc, 'chance') ? safeBaseNumber(ownValue(critSrc, 'chance')) : 0.05;
      const baseMultiplier = own(critSrc, 'multiplier') ? safeBaseNumber(ownValue(critSrc, 'multiplier')) : 1.5;
      next.critical = {
        chance: clamp(baseChance * Math.max(0, 1 + effects.critical.chance), 0, 1),
        multiplier: Math.max(1, baseMultiplier + effects.critical.multiplier)
      };
    }
    // Regeneration (Fase 1): per pool, (base + flat + percent × final max)
    // × (1 + rate). The Energy Shield base rate is the shield's recharge
    // trickle: it is scaled by energyShieldRechargeRate instead of the regen
    // rate, and the flat/percent ES regen adds on top — PoE keeps recharge
    // and regeneration as separate recovery channels too.
    if (own(src, 'regeneration')) {
      const regenSrc = record(ownValue(src, 'regeneration'));
      const regeneration = copyOwnData(regenSrc);
      const poolMax = { life: next.resources.life.max, mana: next.resources.mana.max, energyShield: next.resources.energyShield ? next.resources.energyShield.max : 0 };
      for (const pool of REGEN_POOLS) {
        const base = safeBaseNumber(ownValue(regenSrc, pool));
        const gained = effects.regeneration.flat[pool] + effects.regeneration.percent[pool] * poolMax[pool];
        regeneration[pool] = pool === 'energyShield'
          ? Math.max(0, base * Math.max(0, 1 + effects.energyShieldRechargeRate) + gained * Math.max(0, 1 + effects.regeneration.rate[pool]))
          : Math.max(0, (base + gained) * Math.max(0, 1 + effects.regeneration.rate[pool]));
      }
      next.regeneration = regeneration;
    }
    // Accuracy (Fase 3): (base + flat) x (1 + increased), only when the base
    // character carries the field — otherwise the output stays identical.
    if (own(src, 'accuracy')) next.accuracy = Math.max(0, (safeBaseNumber(ownValue(src, 'accuracy')) + effects.accuracy) * Math.max(0, 1 + effects.increased.accuracy));
    // Fase 7: dano sofrido avancado — os campos so sao escritos quando o
    // personagem-base ja os carrega OU o agregado tem algo nao-zero; sem
    // passiva da familia, a forma de saida e identica a legada. O motor de
    // combate le damageTaken/damageTakenAs do combatente (o loop injeta o
    // damageTakenFlat do agregado direto no playerCombatant).
    const takenBase = record(ownValue(src, 'damageTaken'));
    if (own(src, 'damageTaken') || DAMAGE_TYPES.some(type => effects.damageTaken[type])) {
      const taken = {};
      for (const type of DAMAGE_TYPES) taken[type] = safeBaseNumber(ownValue(takenBase, type)) + effects.damageTaken[type];
      next.damageTaken = taken;
    }
    const takenAsBase = record(ownValue(src, 'damageTakenAs'));
    if (own(src, 'damageTakenAs') || DAMAGE_TYPES.some(from => DAMAGE_TYPES.some(to => effects.damageTakenAs[from][to]))) {
      const takenAs = {};
      for (const from of DAMAGE_TYPES) {
        const dests = {};
        const baseDests = record(ownValue(takenAsBase, from));
        for (const to of DAMAGE_TYPES) dests[to] = Math.max(0, safeBaseNumber(ownValue(baseDests, to)) + effects.damageTakenAs[from][to]);
        takenAs[from] = dests;
      }
      next.damageTakenAs = takenAs;
    }
    // Movement speed (Fase 1): sums into the same additive bucket gear uses
    // (the loop's move is 1 + Σ gear fractions).
    if (own(src, 'movementSpeed')) next.movementSpeed = safeBaseNumber(ownValue(src, 'movementSpeed')) + effects.movementSpeed;
    const reservationSrc = record(ownValue(src, 'reservationEfficiency'));
    const reservationEfficiency = copyOwnData(reservationSrc);
    for (const key of RESOURCES) reservationEfficiency[key] = Math.max(0, safeBaseNumber(ownValue(reservationSrc, key)) + effects.reservationEfficiency[key]);
    next.reservationEfficiency = reservationEfficiency;
    const reservedSrc = record(ownValue(src, 'reserved'));
    const reserved = copyOwnData(reservedSrc);
    reserved.life = Math.max(0, safeBaseNumber(ownValue(reservedSrc, 'life')) + effects.reservedLife);
    reserved.mana = Math.max(0, safeBaseNumber(ownValue(reservedSrc, 'mana')) + effects.reservedMana);
    next.reserved = reserved;
    const minionSrc = record(ownValue(src, 'minionLimits'));
    const minionLimits = copyOwnData(minionSrc);
    // Fase 5: traps/mines entram no agregado e no loop (characterSummonLimits
    // lê o agregado direto); aqui a chave nova só é escrita quando o
    // personagem-base já a carrega ou o efeito é não-zero — a forma legada
    // {minions, totems} de quem não usa os limites novos não muda.
    for (const key of LIMIT_TYPES) {
      if (!own(minionSrc, key) && !effects.minionLimits[key]) continue;
      minionLimits[key] = Math.max(0, Math.floor(safeBaseNumber(ownValue(minionSrc, key)) + effects.minionLimits[key]));
    }
    next.minionLimits = minionLimits;
    const flagsSrc = record(ownValue(src, 'flags'));
    const flags = copyOwnData(flagsSrc);
    for (const key of FLAG_TYPES) flags[key] = ownValue(flagsSrc, key) === true || effects.flags[key];
    next.flags = flags;
    return next;
  }
  // Etapa 2, Fase 5 — compõe a spec base de uma entidade (a que o
  // castSummon monta do config fixo + escalas legadas) com o balde de
  // entidade do agregado. Ordem do dano, espelhando a da Fase 4 no motor:
  // plano entra na base → conversão (por origem, teto de 100% com escala
  // proporcional, um passo só, sem encadear) → ganho calculado sobre o
  // valor pós-plano e pré-conversão da origem → (1 + increased) ×
  // moreFactor por elemento. Vida: base × (1 + increased) × (1 + more).
  // O intervalo (cadência da entidade) divide por (1 + attackSpeed) ×
  // (1 + castSpeed): lacaio e totem do Vale têm uma cadência só, e o
  // castSpeed global já dividia esse intervalo desde a Fase 4. Duração
  // escala linear; raios escalam pela raiz (área): alcance de lacaio/
  // totem por `area`, gatilho da armadilha por `area + triggerArea`,
  // explosão da mina por `area` — o raio de gatilho da mina é detecção,
  // não área da skill, e não escala. O dano sai sempre como o mapa
  // completo de componentes (a forma do normalizeDamage dos summons) e
  // dano/vida saem inteiros, como no caminho legado. Com o balde zerado
  // o resultado reproduz a spec de entrada campo a campo.
  function applyEntityEffects(baseSpec, bucket, kind) {
    const src = record(baseSpec), b = record(bucket);
    const out = copyOwnData(src);
    const dmgSrc = record(ownValue(src, 'damage'));
    const comp = {};
    for (const type of DAMAGE_TYPES) comp[type] = Math.max(0, safeBaseNumber(ownValue(dmgSrc, type))) + safeBaseNumber(b.damage && ownValue(b.damage, type));
    const snapshot = { ...comp };
    const conv = record(b.conversion);
    for (const from of DAMAGE_TYPES) {
      const dests = record(ownValue(conv, from));
      let total = 0;
      for (const to of DAMAGE_TYPES) total += Math.max(0, safeBaseNumber(ownValue(dests, to)));
      const scale = total > 1 ? 1 / total : 1;
      for (const to of DAMAGE_TYPES) {
        const frac = Math.max(0, safeBaseNumber(ownValue(dests, to)));
        if (!frac) continue;
        const amount = snapshot[from] * frac * scale;
        comp[from] -= amount;
        comp[to] += amount;
      }
    }
    const gain = record(b.gainAsExtra);
    for (const from of DAMAGE_TYPES) {
      const dests = record(ownValue(gain, from));
      for (const to of DAMAGE_TYPES) {
        const frac = Math.max(0, safeBaseNumber(ownValue(dests, to)));
        if (frac) comp[to] += snapshot[from] * frac;
      }
    }
    for (const type of DAMAGE_TYPES) {
      const inc = safeBaseNumber(b.damageIncreased && ownValue(b.damageIncreased, type));
      const moreRaw = b.damageMoreFactor && ownValue(b.damageMoreFactor, type);
      const moreFactor = typeof moreRaw === 'number' && Number.isFinite(moreRaw) ? moreRaw : 1;
      comp[type] = Math.round(Math.max(0, comp[type]) * Math.max(0, 1 + inc) * Math.max(0, moreFactor));
    }
    out.damage = comp;
    if (own(src, 'maxLife')) out.maxLife = Math.round(Math.max(0, safeBaseNumber(ownValue(src, 'maxLife'))) * Math.max(0, 1 + safeBaseNumber(b.life)) * Math.max(0, 1 + safeBaseNumber(b.lifeMore)));
    if (own(src, 'interval')) out.interval = safeBaseNumber(ownValue(src, 'interval')) / (Math.max(0, 1 + safeBaseNumber(b.attackSpeed)) * Math.max(0, 1 + safeBaseNumber(b.castSpeed)));
    if (own(src, 'duration')) out.duration = safeBaseNumber(ownValue(src, 'duration')) * Math.max(0, 1 + safeBaseNumber(b.duration));
    const area = Math.max(0, safeBaseNumber(b.area)), triggerArea = Math.max(0, safeBaseNumber(b.triggerArea));
    if (own(src, 'radius')) {
      const factor = kind === 'mine' ? 1 : Math.sqrt(1 + area + (kind === 'trap' ? triggerArea : 0));
      out.radius = safeBaseNumber(ownValue(src, 'radius')) * factor;
    }
    if (own(src, 'blastRadius')) {
      const factor = kind === 'mine' ? Math.sqrt(1 + area) : 1;
      out.blastRadius = safeBaseNumber(ownValue(src, 'blastRadius')) * factor;
    }
    const regeneration = Math.max(0, safeBaseNumber(b.regeneration));
    if (regeneration > 0 || own(src, 'regeneration')) out.regeneration = regeneration;
    return out;
  }
  function createDemoTree() {
    return createTree({
      rootId: 'origin',
      nodes: [
        { id: 'origin', modifiers: {} },
        { id: 'vigor', modifiers: { maxLife: 12, attributes: { strength: 2 } } },
        { id: 'steady-guard', modifiers: { armor: 8, flags: { cannotBeStunned: true } } },
        { id: 'quick-step', modifiers: { evasion: 10, attributes: { dexterity: 2 } } },
        { id: 'arcane-reserve', modifiers: { maxMana: 8, reservationEfficiency: { mana: 3 } } },
        { id: 'bonded-companions', modifiers: { minionLimits: { minions: 1 } } }
      ],
      connections: [['origin', 'vigor'], ['origin', 'steady-guard'], ['origin', 'quick-step'], ['vigor', 'arcane-reserve'], ['steady-guard', 'bonded-companions']]
    });
  }

  function getClassStart(tree, classId) {
    const data = treeData(tree);
    return data.classStarts.has(classId) ? data.classStarts.get(classId) : null;
  }
  function listClassStarts(tree) {
    const data = treeData(tree);
    const out = {};
    for (const [classId, nodeId] of data.classStarts) {
      Object.defineProperty(out, classId, { value: nodeId, enumerable: true, configurable: true, writable: true });
    }
    return deepFreeze(out);
  }
  // The authored shared tree: one neutral hub plus the seven class starts from
  // the ValeCharacterClasses registry (start-barbaro/feiteiceira/paladino/
  // espadachim/andarilho/necromante/errante). The hub is the legacy root of
  // this tree; a class character instead anchors on its own start node, and
  // the demo sector nodes (vigor, steady-guard, quick-step, arcane-reserve,
  // bonded-companions) sit in the sectors the dossiers assigned to them.
  // Directions (oeste/norte/noroeste/sul/leste/nordeste) live in the class
  // registry's startSector; the graph itself only encodes topology.
  //
  // The Errante starts at the CENTER: the schema forbids the root itself
  // being a class start ('The root node cannot be a class start node'), so
  // the center start is a dedicated node, start-errante, whose ONLY neighbor
  // is the hub. Topologically it sits on the center: from start-errante the
  // distances are perfectly layered — the hub at 1 step, every other start
  // at exactly 2, every sector node at exactly 3 — a symmetry no sector
  // start has (each of them sits closer to its own sector). No sector of
  // its own, every sector equally close.
  function createClassTree() {
    // Etapa 3, Parte A (28/12/2026): the class tree is a DATASET now, not
    // generated code. passive-tree-data.js (generated locally by
    // tools/build-class-tree.js from the owner-supplied PoE 1 export, via
    // the Etapa 2 adapter) carries our nodes: Vale ids, PT-BR names, the
    // skeleton's geometry and effects in this module's vocabulary — the
    // adapter-expressed effect where it exists, a family effect where it
    // does not, so every allocatable node has a real effect. The seven
    // class starts sit on the skeleton's class regions (Errante at the
    // center) and the hub is the export root's structural anchor. The old
    // authored/generated 1,278-node tree left the build here; its history
    // stays in git and in the DEVLOG.
    if (!classTreeData) fail('Class tree dataset is not loaded (passive-tree-data.js)');
    const nodes = classTreeData.nodes.map(node => {
      const out = { id: node.id, modifiers: node.modifiers };
      if (node.startFor) out.startFor = node.startFor;
      return out;
    });
    return createTree({
      rootId: 'hub', nodes,
      connections: classTreeData.connections.map(([a, b]) => [a, b])
    });
  }

  function getClassTreeData() {
    // The dataset behind createClassTree (names, kinds, positions, source
    // mapping) for the tree screen; null when the data module is absent.
    return classTreeData;
  }

  return Object.freeze({
    DAMAGE_TYPES, ATTRIBUTE_TYPES, RESOURCES, MINION_TYPES, LIMIT_TYPES, ENTITY_KINDS, FLAG_TYPES,
    RESISTANCE_TYPES, RESISTANCE_MODIFIER_TYPES, REGEN_POOLS, REGEN_KINDS,
    AILMENT_TYPES, AILMENT_MODIFIER_TYPES, AILMENT_KINDS,
    SOURCE_QUALIFIERS, WEAPON_QUALIFIERS, CONTEXT_QUALIFIERS, COMPOUND_QUALIFIERS, QUALIFIERS,
    CHARGE_TYPES, CHARGE_EFFECT_AXES, CHARGE_GAIN_TRIGGERS, MANA_COST_KEYS, DURATION_KEYS, GAINS_KEYS,
    WARCRY_KEYS, BRAND_KEYS, RETALIATION_KEYS, RAGE_KEYS, FLASK_KEYS, RECOUP_KEYS, KEYSTONE_IDS,
    createTree, createDemoTree, createClassTree, getClassTreeData, getClassStart, listClassStarts,
    createState, grantPoints, allocateNode, removeNode,
    serializeSave, validateSave, aggregateEffects, applyPassiveEffects, applyEntityEffects
  });
});
