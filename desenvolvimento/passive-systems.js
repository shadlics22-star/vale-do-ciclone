(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ValePassiveSystems = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Isolated passive-tree infrastructure, plus the authored shared class tree
  // (createClassTree): a neutral hub and one start node per Vale class.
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
    const allowed = new Set(['maxLife', 'maxMana', 'armor', 'evasion', 'damage', 'attributes', 'reservationEfficiency', 'reservedLife', 'reservedMana', 'minionLimits', 'flags', 'increased', 'resistances', 'maxResistances', 'critical', 'regeneration', 'block', 'movementSpeed', 'maxEnergyShield', 'energyShieldRechargeRate', 'accuracy', 'ailments', 'penetration', 'impale', 'leech', 'attackSpeed', 'castSpeed', 'area', 'conversion', 'gainAsExtra', 'qualified', 'entities', 'suppression', 'manaCost', 'duration', 'charges', 'curses', 'gains', 'attributePercent']);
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
    for (const type of DAMAGE_TYPES) { sums.conversion[type] = {}; sums.gainAsExtra[type] = {}; for (const dest of DAMAGE_TYPES) { sums.conversion[type][dest] = 0; sums.gainAsExtra[type][dest] = 0; } }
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
    // Etapa B (27/12/2026): the shared tree at PoE scale, in two layers.
    // Layer 1 is the authored core below: the original hub, the seven class
    // starts and the five demo sector nodes (ids and effects untouched),
    // one hand-written cluster per class region hanging off its sector node,
    // the Errante's hybrid ring around the hub, authored travel highways
    // (+10 attribute) between neighbouring regions, hand-written notables
    // and four keystones with real trade-offs. Layer 2 is a generated
    // expansion: the GEN_THEMES parameter tables replicate each region's
    // cluster in deterministic variants (rays of small nodes with leaf
    // branches and generated notables) plus generated travel highways
    // between ray ends, until the tree passes 1,200 allocatable nodes.
    // Every node except the hub and the class starts carries a real effect
    // from the engine's existing modifier vocabulary; ids are PT-BR
    // kebab-case and encode the kind (viagem-* travel, marco-* keystones,
    // *-maior-* generated notables). The classification table lives in the
    // DEVLOG. Generation is pure index arithmetic — no randomness — so the
    // tree is identical on every call.
    const nodes = [
      { id: 'hub', modifiers: {} },
      { id: 'start-barbaro', modifiers: {}, startFor: 'barbaro' },
      { id: 'start-feiticeira', modifiers: {}, startFor: 'feiticeira' },
      { id: 'start-paladino', modifiers: {}, startFor: 'paladino' },
      { id: 'start-espadachim', modifiers: {}, startFor: 'espadachim' },
      { id: 'start-andarilho', modifiers: {}, startFor: 'andarilho' },
      { id: 'start-necromante', modifiers: {}, startFor: 'necromante' },
      { id: 'start-errante', modifiers: {}, startFor: 'errante' },
      { id: 'vigor', modifiers: { maxLife: 12, attributes: { strength: 2 } } },
      { id: 'steady-guard', modifiers: { armor: 8, flags: { cannotBeStunned: true } } },
      { id: 'quick-step', modifiers: { evasion: 10, attributes: { dexterity: 2 } } },
      { id: 'arcane-reserve', modifiers: { maxMana: 8, reservationEfficiency: { mana: 3 } } },
      { id: 'bonded-companions', modifiers: { minionLimits: { minions: 1 } } }
    ];
    const connections = [
      ['hub', 'start-barbaro'], ['hub', 'start-feiticeira'], ['hub', 'start-paladino'],
      ['hub', 'start-espadachim'], ['hub', 'start-andarilho'], ['hub', 'start-necromante'],
      ['hub', 'start-errante'],
      ['start-barbaro', 'vigor'], ['vigor', 'steady-guard'], ['steady-guard', 'start-paladino'],
      ['start-feiticeira', 'arcane-reserve'], ['arcane-reserve', 'bonded-companions'], ['bonded-companions', 'start-necromante'],
      ['start-andarilho', 'quick-step'], ['quick-step', 'start-espadachim']
    ];
    const usedIds = new Set(nodes.map(node => node.id));
    const seenEdges = new Set(connections.map(([a, b]) => edgeKey(a, b)));
    function addNode(id, modifiers) {
      if (usedIds.has(id)) fail('Duplicate class tree node id: ' + id);
      usedIds.add(id);
      nodes.push({ id, modifiers });
    }
    function addEdge(a, b) {
      const key = edgeKey(a, b);
      if (seenEdges.has(key)) return;
      seenEdges.add(key);
      connections.push([a, b]);
    }
    // Each entry is [id, modifiers, parentId]: the node is created and wired
    // to its parent, so a cluster reads as the path a player walks.
    function addChain(list) {
      for (const [id, modifiers, parent] of list) {
        addNode(id, modifiers);
        if (parent) addEdge(parent, id);
      }
    }

    // ---- Layer 1: authored clusters, one per class region ----

    // Bárbaro (anchor: vigor) — Força, vida, armadura, fogo.
    addChain([
      ['sangue-da-serra', { maxLife: 10, attributes: { strength: 4 } }, 'vigor'],
      ['pulso-de-pedra', { maxLife: 12 }, 'sangue-da-serra'],
      ['folego-da-montanha', { increased: { maxLife: 0.06 }, attributes: { strength: 4 } }, 'pulso-de-pedra'],
      ['pulso-da-montanha', { maxLife: 22, increased: { maxLife: 0.08 }, attributes: { strength: 6 } }, 'folego-da-montanha'],
      ['passo-pesado', { attributes: { strength: 6 }, armor: 4 }, 'pulso-de-pedra'],
      ['pele-de-ferro', { armor: 8 }, 'sangue-da-serra'],
      ['couraca-da-serra', { armor: 5, increased: { armor: 0.07 } }, 'pele-de-ferro'],
      ['muralha-viva', { armor: 16, increased: { armor: 0.10 }, maxLife: 12 }, 'couraca-da-serra'],
      ['rocha-quente', { armor: 6, maxLife: 7 }, 'pele-de-ferro'],
      ['brasa-viva', { damage: { flat: { fire: 3 } } }, 'vigor'],
      ['carvao-ardente', { damage: { increased: { fire: 0.10 } } }, 'brasa-viva'],
      ['forja-rubra', { damage: { flat: { fire: 4 }, increased: { fire: 0.08 } } }, 'carvao-ardente'],
      ['coracao-da-forja', { damage: { flat: { fire: 4 }, increased: { fire: 0.18 } }, attributes: { strength: 5 } }, 'forja-rubra'],
      ['marco-coracao-da-cratera', { damage: { more: { fire: 0.35 } }, maxLife: -30 }, 'coracao-da-forja'],
      ['chama-curta', { damage: { flat: { fire: 2 }, increased: { fire: 0.05 } } }, 'brasa-viva'],
      ['fagulha', { damage: { increased: { fire: 0.06 } } }, 'chama-curta'],
      ['cinza-quente', { maxLife: 8, damage: { flat: { fire: 2 } } }, 'pele-de-ferro']
    ]);

    // Feiticeira (anchor: arcane-reserve) — Inteligência, mana, raio, frio.
    addChain([
      ['mente-clara', { maxMana: 8, attributes: { intelligence: 4 } }, 'arcane-reserve'],
      ['fonte-serena', { maxMana: 10 }, 'mente-clara'],
      ['reserva-profunda', { increased: { maxMana: 0.07 } }, 'fonte-serena'],
      ['fonte-arcana', { maxMana: 18, increased: { maxMana: 0.10 }, reservationEfficiency: { mana: 4 } }, 'reserva-profunda'],
      ['prisma-menor', { damage: { increased: { lightning: 0.07, cold: 0.07 } } }, 'reserva-profunda'],
      ['raio-sereno', { damage: { flat: { lightning: 3 } } }, 'arcane-reserve'],
      ['eco-da-tempestade', { damage: { increased: { lightning: 0.11 } } }, 'raio-sereno'],
      ['mente-tempestuosa', { damage: { flat: { lightning: 4 }, increased: { lightning: 0.16 } }, attributes: { intelligence: 5 } }, 'eco-da-tempestade'],
      ['runa-menor', { attributes: { intelligence: 6 }, maxMana: 5 }, 'raio-sereno'],
      ['centelha', { damage: { flat: { lightning: 2 }, increased: { lightning: 0.05 } } }, 'runa-menor'],
      ['sopro-gelido', { damage: { flat: { cold: 3 } } }, 'mente-clara'],
      ['veu-de-geada', { damage: { increased: { cold: 0.10 } }, evasion: 5 }, 'sopro-gelido'],
      ['geada-profunda', { damage: { flat: { cold: 3 }, increased: { cold: 0.17 } }, flags: { cannotBeFrozen: true } }, 'veu-de-geada'],
      ['passo-de-nevoa', { evasion: 9, attributes: { intelligence: 3 } }, 'sopro-gelido'],
      ['orbe-menor', { maxMana: 7, damage: { flat: { cold: 2 } } }, 'passo-de-nevoa']
    ]);

    // Paladino (anchor: steady-guard) — Força/Inteligência, vida, armadura.
    addChain([
      ['juramento-firme', { maxLife: 9, attributes: { strength: 3, intelligence: 3 } }, 'steady-guard'],
      ['vigia-do-vale', { armor: 7, maxLife: 6 }, 'juramento-firme'],
      ['sentinela-da-alvorada', { armor: 14, maxLife: 14, attributes: { strength: 4, intelligence: 4 } }, 'vigia-do-vale'],
      ['escudo-sereno', { increased: { armor: 0.08 } }, 'vigia-do-vale'],
      ['marco-pele-de-pedra', { increased: { armor: 0.40, evasion: -0.40 } }, 'escudo-sereno'],
      ['estandarte', { armor: 6, maxMana: 5 }, 'escudo-sereno'],
      ['chama-justa', { damage: { flat: { fire: 3 }, increased: { fire: 0.06 } } }, 'juramento-firme'],
      ['veredito', { damage: { flat: { physical: 2 }, increased: { physical: 0.10 } } }, 'chama-justa'],
      ['mao-da-justica', { damage: { increased: { fire: 0.12, physical: 0.10 } }, attributes: { strength: 5 } }, 'veredito'],
      ['passo-leal', { attributes: { strength: 5 }, maxLife: 7 }, 'chama-justa'],
      ['oracao-curta', { maxMana: 7, reservationEfficiency: { life: 3 } }, 'juramento-firme'],
      ['palavra-firme', { attributes: { intelligence: 5 }, maxMana: 5 }, 'oracao-curta'],
      ['sino-da-capela', { maxLife: 10, maxMana: 6 }, 'oracao-curta'],
      ['vigilia', { maxLife: 8, armor: 5 }, 'sino-da-capela'],
      ['coracao-leal', { maxLife: 20, increased: { maxLife: 0.06 }, reservationEfficiency: { mana: 3 } }, 'sino-da-capela']
    ]);

    // Espadachim (anchor: quick-step, first branch) — Destreza/Força, físico, evasão.
    addChain([
      ['fio-da-lamina', { damage: { flat: { physical: 3 } } }, 'quick-step'],
      ['passo-de-duelo', { evasion: 9, attributes: { dexterity: 4 } }, 'fio-da-lamina'],
      ['corte-preciso', { damage: { increased: { physical: 0.11 } } }, 'fio-da-lamina'],
      ['mestre-do-duelo', { damage: { flat: { physical: 4 }, increased: { physical: 0.17 } }, attributes: { dexterity: 5 } }, 'corte-preciso'],
      ['olho-do-duelo', { damage: { increased: { physical: 0.08 }, more: { physical: 0.08 } }, attributes: { dexterity: 4 } }, 'corte-preciso'],
      ['guarda-baixa', { evasion: 11 }, 'passo-de-duelo'],
      ['resposta-cortante', { damage: { flat: { physical: 3 } }, evasion: 6 }, 'guarda-baixa'],
      ['danca-das-laminas', { increased: { evasion: 0.10 }, damage: { increased: { physical: 0.12 } } }, 'resposta-cortante'],
      ['marco-danca-da-lamina', { damage: { more: { physical: 0.25 } }, increased: { maxLife: -0.15 } }, 'danca-das-laminas'],
      ['finta', { evasion: 8, attributes: { dexterity: 5 } }, 'guarda-baixa'],
      ['corte-baixo', { damage: { flat: { physical: 2 } }, evasion: 5 }, 'finta'],
      ['punho-firme', { attributes: { strength: 5 }, damage: { flat: { physical: 2 } } }, 'passo-de-duelo'],
      ['passo-falso', { evasion: 8, attributes: { strength: 3 } }, 'punho-firme'],
      ['corte-duplo', { damage: { flat: { physical: 2 }, increased: { physical: 0.06 } } }, 'punho-firme']
    ]);

    // Andarilho (anchor: quick-step, second branch) — Destreza, evasão, frio/físico.
    addChain([
      ['trilha-aberta', { evasion: 10, attributes: { dexterity: 4 } }, 'quick-step'],
      ['passo-do-vento', { increased: { evasion: 0.07 } }, 'trilha-aberta'],
      ['filho-do-vento', { evasion: 18, increased: { evasion: 0.10 }, attributes: { dexterity: 6 } }, 'passo-do-vento'],
      ['pedra-do-rio', { maxLife: 9, evasion: 6 }, 'passo-do-vento'],
      ['galho-seco', { damage: { flat: { physical: 3 } } }, 'pedra-do-rio'],
      ['sombra-rapida', { evasion: 12 }, 'pedra-do-rio'],
      ['folego-livre', { maxMana: 7, evasion: 6 }, 'sombra-rapida'],
      ['neblina', { evasion: 7, maxMana: 5 }, 'folego-livre'],
      ['senhor-das-trilhas', { attributes: { dexterity: 8 }, increased: { evasion: 0.08 }, damage: { increased: { physical: 0.10 } } }, 'folego-livre'],
      ['flecha-de-geada', { damage: { flat: { cold: 3 } } }, 'trilha-aberta'],
      ['orvalho-frio', { damage: { flat: { cold: 2 }, increased: { cold: 0.10 } } }, 'flecha-de-geada'],
      ['coracao-da-mata', { damage: { increased: { cold: 0.15 } }, maxLife: 14, evasion: 8 }, 'orvalho-frio'],
      ['mao-leve', { attributes: { dexterity: 6 }, damage: { flat: { physical: 2 } } }, 'flecha-de-geada'],
      ['olho-de-falcao', { attributes: { dexterity: 4 }, evasion: 6 }, 'mao-leve']
    ]);

    // Necromante (anchor: bonded-companions) — Inteligência, lacaios, caos, mana.
    addChain([
      ['sussurro-osseo', { attributes: { intelligence: 4 }, maxMana: 6 }, 'bonded-companions'],
      ['servo-menor', { reservationEfficiency: { mana: 4 }, maxMana: 6 }, 'sussurro-osseo'],
      ['senhor-do-sepulcro', { minionLimits: { minions: 1 }, damage: { increased: { chaos: 0.10 } }, attributes: { intelligence: 5 } }, 'servo-menor'],
      ['marco-pacto-dos-muitos', { minionLimits: { minions: 1 }, reservedMana: 20 }, 'senhor-do-sepulcro'],
      ['cripta-serena', { maxMana: 10, increased: { maxMana: 0.06 } }, 'sussurro-osseo'],
      ['dedo-de-osso', { damage: { flat: { chaos: 2 } }, maxMana: 5 }, 'cripta-serena'],
      ['junta-ossea', { armor: 7, maxMana: 5 }, 'dedo-de-osso'],
      ['guardia-de-ossos', { minionLimits: { totems: 1 }, armor: 10, maxLife: 10 }, 'cripta-serena'],
      ['tumulo-aberto', { damage: { flat: { chaos: 3 } } }, 'bonded-companions'],
      ['veu-do-caos', { damage: { increased: { chaos: 0.11 } } }, 'tumulo-aberto'],
      ['boca-do-caos', { damage: { flat: { chaos: 4 }, increased: { chaos: 0.18 } }, maxMana: 8 }, 'veu-do-caos'],
      ['corvo-mensageiro', { attributes: { intelligence: 5 }, damage: { flat: { chaos: 2 } } }, 'tumulo-aberto'],
      ['passo-silencioso', { evasion: 8, maxMana: 5 }, 'corvo-mensageiro'],
      ['eco-frio', { damage: { increased: { chaos: 0.07 } } }, 'passo-silencioso']
    ]);

    // Anel do Errante: a hybrid ring around the hub (the center start itself
    // keeps the hub as its only neighbour — the ring hangs off the hub).
    addChain([
      ['passo-do-errante', { attributes: { strength: 3, dexterity: 3, intelligence: 3 } }, 'hub'],
      ['olhar-distante', { maxLife: 7, maxMana: 7 }, 'passo-do-errante'],
      ['mao-aberta', { attributes: { strength: 4, dexterity: 4 } }, 'olhar-distante'],
      ['pe-descalco', { evasion: 7, attributes: { dexterity: 3 } }, 'mao-aberta'],
      ['mente-vaga', { maxMana: 8, attributes: { intelligence: 3 } }, 'pe-descalco'],
      ['ombro-firme', { armor: 6, attributes: { strength: 3 } }, 'mente-vaga'],
      ['coracao-medio', { increased: { maxLife: 0.04, maxMana: 0.04 } }, 'ombro-firme'],
      ['fome-de-mundo', { damage: { increased: { physical: 0.06, fire: 0.06, cold: 0.06, lightning: 0.06, chaos: 0.06 } } }, 'coracao-medio'],
      ['bolsa-de-viagem', { reservationEfficiency: { mana: 3, life: 3 } }, 'fome-de-mundo'],
      ['passo-duplo', { attributes: { dexterity: 4, intelligence: 4 } }, 'bolsa-de-viagem'],
      ['sangue-calmo', { maxLife: 9 }, 'passo-duplo'],
      ['centro-do-mundo', { attributes: { strength: 5, dexterity: 5, intelligence: 5 }, maxLife: 8, maxMana: 8 }, 'sangue-calmo']
    ]);
    addEdge('centro-do-mundo', 'hub');

    // Authored travel highways (+10 attribute) between neighbouring regions.
    addChain([
      ['viagem-passo-da-vigia', { attributes: { strength: 10 } }, 'sentinela-da-alvorada'],
      ['viagem-trilha-do-sino', { attributes: { intelligence: 10 } }, 'viagem-passo-da-vigia'],
      ['viagem-caminho-da-lanterna', { attributes: { strength: 10 } }, 'viagem-trilha-do-sino'],
      ['viagem-estrada-serena', { attributes: { intelligence: 10 } }, 'viagem-caminho-da-lanterna']
    ]);
    addEdge('viagem-estrada-serena', 'mente-tempestuosa');
    addChain([
      ['viagem-veu-claro', { attributes: { intelligence: 10 } }, 'geada-profunda'],
      ['viagem-passo-de-cristal', { attributes: { intelligence: 10 } }, 'viagem-veu-claro'],
      ['viagem-trilha-palida', { attributes: { intelligence: 10 } }, 'viagem-passo-de-cristal'],
      ['viagem-caminho-do-eco', { attributes: { intelligence: 10 } }, 'viagem-trilha-palida']
    ]);
    addEdge('viagem-caminho-do-eco', 'boca-do-caos');
    addChain([
      ['viagem-sombra-longa', { attributes: { intelligence: 10 } }, 'guardia-de-ossos'],
      ['viagem-passo-mudo', { attributes: { dexterity: 10 } }, 'viagem-sombra-longa'],
      ['viagem-trilha-estreita', { attributes: { dexterity: 10 } }, 'viagem-passo-mudo'],
      ['viagem-caminho-seco', { attributes: { intelligence: 10 } }, 'viagem-trilha-estreita']
    ]);
    addEdge('viagem-caminho-seco', 'olho-do-duelo');
    addChain([
      ['viagem-atalho-do-rio', { attributes: { dexterity: 10 } }, 'danca-das-laminas'],
      ['viagem-passo-de-areia', { attributes: { dexterity: 10 } }, 'viagem-atalho-do-rio'],
      ['viagem-trilha-do-vento', { attributes: { dexterity: 10 } }, 'viagem-passo-de-areia'],
      ['viagem-caminho-de-pedras', { attributes: { dexterity: 10 } }, 'viagem-trilha-do-vento']
    ]);
    addEdge('viagem-caminho-de-pedras', 'senhor-das-trilhas');
    addChain([
      ['viagem-descida-longa', { attributes: { dexterity: 10 } }, 'filho-do-vento'],
      ['viagem-passo-de-casca', { attributes: { dexterity: 10 } }, 'viagem-descida-longa'],
      ['viagem-trilha-de-cinza', { attributes: { strength: 10 } }, 'viagem-passo-de-casca'],
      ['viagem-caminho-da-serra', { attributes: { strength: 10 } }, 'viagem-trilha-de-cinza']
    ]);
    addEdge('viagem-caminho-da-serra', 'muralha-viva');
    addChain([
      ['viagem-subida-dura', { attributes: { strength: 10 } }, 'pulso-da-montanha'],
      ['viagem-passo-de-ferro', { attributes: { strength: 10 } }, 'viagem-subida-dura'],
      ['viagem-trilha-alta', { attributes: { strength: 10 } }, 'viagem-passo-de-ferro'],
      ['viagem-caminho-do-martelo', { attributes: { strength: 10 } }, 'viagem-trilha-alta']
    ]);
    addEdge('viagem-caminho-do-martelo', 'coracao-leal');

    // ---- Layer 2: generated expansion from per-region parameter tables ----
    // Each theme fixes the region's dominant attribute(s), damage type(s),
    // defense and resource pool, plus the name fragments ids are composed
    // from. Small-node values cycle through eight fixed shapes whose ranges
    // match the authored core (pool flat 8-12, attribute +4/+5, damage flat
    // 2-5, damage increased 5-10%, defense flat 7-11, pool increased 5-7%);
    // generated notables combine the theme's four stats at notable scale.
    const GEN_THEMES = {
      barbaro: { sector: 'vigor', outers: ['pulso-da-montanha', 'coracao-da-forja', 'muralha-viva', 'marco-coracao-da-cratera'],
        attr: ['strength'], dmg: ['fire'], def: 'armor', pool: 'maxLife',
        fragA: ['brasa', 'forja', 'magma', 'carvao', 'ferro', 'rocha', 'lava', 'cinza', 'fuligem', 'pedra'],
        fragB: ['ardente', 'rubra', 'feroz', 'do-vale', 'eterna', 'profunda', 'antiga', 'viva', 'quieta', 'alta'] },
      feiticeira: { sector: 'arcane-reserve', outers: ['fonte-arcana', 'mente-tempestuosa', 'geada-profunda'],
        attr: ['intelligence'], dmg: ['lightning', 'cold'], def: 'evasion', pool: 'maxMana',
        fragA: ['raio', 'geada', 'runa', 'cristal', 'eco', 'orbe', 'nevoa', 'prisma', 'sopro', 'astro'],
        fragB: ['arcano', 'gelido', 'vivo', 'do-ceu', 'eterno', 'palido', 'agudo', 'sereno', 'distante', 'claro'] },
      paladino: { sector: 'steady-guard', outers: ['sentinela-da-alvorada', 'mao-da-justica', 'coracao-leal', 'marco-pele-de-pedra'],
        attr: ['strength', 'intelligence'], dmg: ['fire', 'physical'], def: 'armor', pool: 'maxLife',
        fragA: ['alvorada', 'sentinela', 'juramento', 'escudo', 'lanterna', 'sino', 'capela', 'vigia', 'muralha', 'estandarte'],
        fragB: ['firme', 'sereno', 'do-vale', 'antigo', 'claro', 'justo', 'eterno', 'alto', 'puro', 'leal'] },
      espadachim: { sector: 'quick-step', outers: ['mestre-do-duelo', 'danca-das-laminas', 'olho-do-duelo', 'marco-danca-da-lamina'],
        attr: ['dexterity', 'strength'], dmg: ['physical'], def: 'evasion', pool: 'maxLife',
        fragA: ['fio', 'lamina', 'corte', 'duelo', 'guarda', 'esgrima', 'punhal', 'gume', 'talho', 'riposta'],
        fragB: ['preciso', 'rapido', 'do-vale', 'antigo', 'firme', 'agudo', 'sereno', 'feroz', 'claro', 'baixo'] },
      andarilho: { sector: 'quick-step', outers: ['filho-do-vento', 'coracao-da-mata', 'senhor-das-trilhas'],
        attr: ['dexterity'], dmg: ['cold', 'physical'], def: 'evasion', pool: 'maxLife',
        fragA: ['vento', 'trilha', 'penumbra', 'orvalho', 'mata', 'rio', 'falcao', 'sombra', 'folha', 'chuva'],
        fragB: ['livre', 'rapido', 'do-vale', 'antigo', 'sereno', 'gelido', 'quieto', 'alto', 'verde', 'distante'] },
      necromante: { sector: 'bonded-companions', outers: ['senhor-do-sepulcro', 'boca-do-caos', 'guardia-de-ossos', 'marco-pacto-dos-muitos'],
        attr: ['intelligence'], dmg: ['chaos'], def: 'armor', pool: 'maxMana',
        fragA: ['osseo', 'sepulcro', 'sussurro', 'tumulo', 'veu', 'corvo', 'sombra', 'pacto', 'cripta', 'cinza'],
        fragB: ['eterno', 'palido', 'do-vale', 'antigo', 'sereno', 'frio', 'quieto', 'profundo', 'mudo', 'final'] }
    };
    const GEN_RAYS = 11;        // variant rays per region
    const GEN_SPINE = 13;       // small nodes per ray spine (last is a notable on even rays)
    const GEN_HIGHWAY = 14;     // travel nodes per generated inter-region highway
    const GEN_TRAVEL_WORDS = ['passo', 'trilha', 'caminho', 'estrada', 'atalho', 'descida', 'subida', 'volta', 'rumo', 'senda'];
    const genCounters = { small: 0, notable: 0, travel: 0 };
    function genSmallId(theme) {
      let n = genCounters.small;
      let id = theme.fragA[n % theme.fragA.length] + '-' + theme.fragB[Math.floor(n / theme.fragA.length) % theme.fragB.length] + '-' + n;
      while (usedIds.has(id)) { n += 1; id = theme.fragA[n % theme.fragA.length] + '-' + theme.fragB[Math.floor(n / theme.fragA.length) % theme.fragB.length] + '-' + n; }
      genCounters.small = n + 1;
      return id;
    }
    function genNotableId(theme) {
      let n = genCounters.notable;
      let id = theme.fragA[n % theme.fragA.length] + '-maior-' + n;
      while (usedIds.has(id)) { n += 1; id = theme.fragA[n % theme.fragA.length] + '-maior-' + n; }
      genCounters.notable = n + 1;
      return id;
    }
    function genTravelId() {
      let n = genCounters.travel;
      let id = 'viagem-' + GEN_TRAVEL_WORDS[n % GEN_TRAVEL_WORDS.length] + '-' + n;
      while (usedIds.has(id)) { n += 1; id = 'viagem-' + GEN_TRAVEL_WORDS[n % GEN_TRAVEL_WORDS.length] + '-' + n; }
      genCounters.travel = n + 1;
      return id;
    }
    function genSmallMods(theme, k) {
      const attr = theme.attr[k % theme.attr.length];
      const dmg = theme.dmg[k % theme.dmg.length];
      const vary = k % 3;
      switch (k % 8) {
        case 0: return { [theme.pool]: 8 + vary * 2 };
        case 1: return { attributes: { [attr]: 5 } };
        case 2: return { damage: { flat: { [dmg]: 3 + vary } } };
        case 3: return { damage: { increased: { [dmg]: 0.08 + vary * 0.01 } } };
        case 4: return { [theme.def]: 7 + vary * 2 };
        case 5: return { increased: { [theme.pool]: 0.05 + vary * 0.01 } };
        case 6: return { attributes: { [attr]: 4 }, [theme.pool]: 6 + vary };
        default: return { damage: { flat: { [dmg]: 2 + vary }, increased: { [dmg]: 0.05 } } };
      }
    }
    function genNotableMods(theme, k) {
      const attr = theme.attr[k % theme.attr.length];
      const dmg = theme.dmg[k % theme.dmg.length];
      return {
        [theme.pool]: 16 + (k % 3) * 2,
        increased: { [theme.pool]: 0.08 },
        damage: { increased: { [dmg]: 0.14 } },
        attributes: { [attr]: 5 }
      };
    }
    const outerEnds = {};
    let genK = 0;
    for (const [region, theme] of Object.entries(GEN_THEMES)) {
      const anchors = [theme.sector, ...theme.outers];
      const ends = [];
      for (let r = 0; r < GEN_RAYS; r++) {
        let prev = anchors[r % anchors.length];
        for (let s = 0; s < GEN_SPINE; s++) {
          const isEnd = s === GEN_SPINE - 1;
          const notable = isEnd && r % 2 === 0;
          const id = notable ? genNotableId(theme) : genSmallId(theme);
          addNode(id, notable ? genNotableMods(theme, genK) : genSmallMods(theme, genK));
          genK += 1;
          addEdge(prev, id);
          prev = id;
          if (!isEnd && s % 4 === 3) {
            const leafId = genSmallId(theme);
            addNode(leafId, genSmallMods(theme, genK));
            genK += 1;
            addEdge(id, leafId);
          }
        }
        ends.push(prev);
      }
      outerEnds[region] = ends;
    }
    // Generated travel highways: ray end of each region to a ray end of the
    // next region (cyclic order), alternating the two regions' attributes.
    const GEN_REGION_ORDER = ['barbaro', 'paladino', 'feiticeira', 'necromante', 'espadachim', 'andarilho'];
    for (let sgm = 0; sgm < GEN_REGION_ORDER.length; sgm++) {
      const themeA = GEN_THEMES[GEN_REGION_ORDER[sgm]];
      const themeB = GEN_THEMES[GEN_REGION_ORDER[(sgm + 1) % GEN_REGION_ORDER.length]];
      let prev = outerEnds[GEN_REGION_ORDER[sgm]][sgm % GEN_RAYS];
      const target = outerEnds[GEN_REGION_ORDER[(sgm + 1) % GEN_REGION_ORDER.length]][(sgm + 5) % GEN_RAYS];
      for (let t = 0; t < GEN_HIGHWAY; t++) {
        const id = genTravelId();
        addNode(id, { attributes: { [(t % 2 === 0 ? themeA : themeB).attr[0]]: 10 } });
        addEdge(prev, id);
        prev = id;
      }
      addEdge(prev, target);
    }

    return createTree({ rootId: 'hub', nodes, connections });
  }

  return Object.freeze({
    DAMAGE_TYPES, ATTRIBUTE_TYPES, RESOURCES, MINION_TYPES, LIMIT_TYPES, ENTITY_KINDS, FLAG_TYPES,
    RESISTANCE_TYPES, RESISTANCE_MODIFIER_TYPES, REGEN_POOLS, REGEN_KINDS,
    AILMENT_TYPES, AILMENT_MODIFIER_TYPES, AILMENT_KINDS,
    SOURCE_QUALIFIERS, WEAPON_QUALIFIERS, CONTEXT_QUALIFIERS, COMPOUND_QUALIFIERS, QUALIFIERS,
    CHARGE_TYPES, CHARGE_EFFECT_AXES, CHARGE_GAIN_TRIGGERS, MANA_COST_KEYS, DURATION_KEYS, GAINS_KEYS,
    createTree, createDemoTree, createClassTree, getClassStart, listClassStarts,
    createState, grantPoints, allocateNode, removeNode,
    serializeSave, validateSave, aggregateEffects, applyPassiveEffects, applyEntityEffects
  });
});
