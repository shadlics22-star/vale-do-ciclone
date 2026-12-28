(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ValePassiveTreeView = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Pure view helpers for the passive tree screen (interface/arvore-passiva).
  // This module holds NO game state and NO passive rules: it only classifies
  // nodes (by the Etapa B id convention recorded in the DEVLOG), derives a
  // deterministic radial layout from the graph structure, turns ids into
  // PT-BR display names and formats a node's modifiers as PT-BR effect
  // lines with a gain/loss mark for coloring. Allocation, removal and point
  // accounting stay in ValePassiveSystems; the screen consumes them.

  const SECTORS = Object.freeze(['vigor', 'steady-guard', 'quick-step', 'arcane-reserve', 'bonded-companions']);
  const AUTHORED_NOTABLES = Object.freeze([
    'pulso-da-montanha', 'coracao-da-forja', 'muralha-viva',
    'fonte-arcana', 'mente-tempestuosa', 'geada-profunda',
    'sentinela-da-alvorada', 'mao-da-justica', 'coracao-leal',
    'mestre-do-duelo', 'danca-das-laminas', 'olho-do-duelo',
    'filho-do-vento', 'coracao-da-mata', 'senhor-das-trilhas',
    'senhor-do-sepulcro', 'boca-do-caos', 'guardia-de-ossos',
    'centro-do-mundo'
  ]);
  const KIND_LABELS = Object.freeze({
    hub: 'Coração da árvore', start: 'Início de classe', sector: 'Setor',
    travel: 'Viagem', small: 'Nó menor', notable: 'Notável', keystone: 'Nó-chave'
  });
  // Wedge centers from the class registry's startSector (character-classes.js):
  // feiticeira norte, necromante nordeste, andarilho leste, espadachim sul,
  // barbaro oeste, paladino noroeste. Screen coordinates: y grows downward,
  // so north is a negative angle.
  const SECTOR_ANGLES = Object.freeze({
    feiticeira: -Math.PI / 2, necromante: -Math.PI / 4, andarilho: 0,
    espadachim: Math.PI / 2, barbaro: Math.PI, paladino: -3 * Math.PI / 4
  });
  const RING = 46; // world units per BFS depth level

  function classifyNode(tree, node) {
    if (!node || typeof node.id !== 'string') return 'small';
    if (tree && node.id === tree.rootId) return 'hub';
    if (node.startFor) return 'start';
    if (node.id.startsWith('viagem-')) return 'travel';
    if (node.id.startsWith('marco-')) return 'keystone';
    if (AUTHORED_NOTABLES.includes(node.id) || node.id.includes('-maior-')) return 'notable';
    if (SECTORS.includes(node.id)) return 'sector';
    return 'small';
  }

  // Deterministic radial layout. Radius = BFS depth from the hub × RING.
  // Angle = sector wedge: each node belongs to the sector of its nearest
  // class start (multi-source BFS from the starts; the Errante is seeded
  // first, so it wins exact ties — the central nodes are its). Non-Errante
  // sectors get a wedge centered on the sector's nominal angle, with width
  // proportional to the sector's node count; inside the wedge, nodes are
  // spread by their DFS pre-order rank over the BFS tree, so a ray's nodes
  // stay angularly close. Errante-sector nodes (the hybrid ring) spread over
  // the full circle at their (small) depth radius. Same tree in → same
  // positions out, on every call; no randomness anywhere.
  function layoutPositions(tree) {
    const nodes = (tree && tree.nodes) || [];
    const byId = new Map(nodes.map(n => [n.id, n]));
    const neighbors = new Map(nodes.map(n => [n.id, []]));
    for (const edge of (tree && tree.connections) || []) {
      const a = edge[0], b = edge[1];
      if (neighbors.has(a) && neighbors.has(b)) { neighbors.get(a).push(b); neighbors.get(b).push(a); }
    }
    const rootId = tree && tree.rootId;
    // BFS from the root: depth + parent (connections order is fixed, so the
    // BFS tree is deterministic).
    const depth = new Map(), parent = new Map();
    if (byId.has(rootId)) {
      depth.set(rootId, 0);
      const queue = [rootId];
      for (let i = 0; i < queue.length; i++) {
        const cur = queue[i];
        for (const nx of neighbors.get(cur)) {
          if (!depth.has(nx)) { depth.set(nx, depth.get(cur) + 1); parent.set(nx, cur); queue.push(nx); }
        }
      }
    }
    let maxDepth = 0;
    for (const d of depth.values()) if (d > maxDepth) maxDepth = d;
    for (const n of nodes) if (!depth.has(n.id)) depth.set(n.id, maxDepth + 1);
    // DFS pre-order rank over the BFS tree (children sorted by id).
    const children = new Map(nodes.map(n => [n.id, []]));
    for (const [child, par] of parent) if (children.has(par)) children.get(par).push(child);
    for (const list of children.values()) list.sort();
    const rank = new Map();
    let nextRank = 0;
    if (byId.has(rootId)) {
      const stack = [rootId];
      while (stack.length) {
        const id = stack.pop();
        if (rank.has(id)) continue;
        rank.set(id, nextRank++);
        const kids = children.get(id) || [];
        for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
      }
    }
    for (const n of nodes) if (!rank.has(n.id)) rank.set(n.id, nextRank++);
    // Sector of each node: multi-source BFS from the class starts, Errante
    // seeded first so central ties resolve to the center.
    const starts = nodes.filter(n => n.startFor);
    const sectorOf = new Map();
    if (starts.length) {
      const seeded = [...starts.filter(n => n.startFor === 'errante'), ...starts.filter(n => n.startFor !== 'errante')];
      const queue = [];
      for (const s of seeded) { sectorOf.set(s.id, s.startFor); queue.push(s.id); }
      for (let i = 0; i < queue.length; i++) {
        const cur = queue[i];
        for (const nx of neighbors.get(cur)) {
          if (!sectorOf.has(nx)) { sectorOf.set(nx, sectorOf.get(cur)); queue.push(nx); }
        }
      }
    }
    const groups = new Map();
    for (const n of nodes) {
      const sector = sectorOf.get(n.id) || null;
      if (!groups.has(sector)) groups.set(sector, []);
      groups.get(sector).push(n.id);
    }
    let sectorTotal = 0;
    for (const [sector, ids] of groups) if (sector && sector !== 'errante') sectorTotal += ids.length;
    const angleOf = new Map();
    for (const [sector, ids] of groups) {
      const sorted = ids.slice().sort((a, b) => rank.get(a) - rank.get(b));
      if (sector && sector !== 'errante' && SECTOR_ANGLES[sector] !== undefined && sectorTotal > 0) {
        const center = SECTOR_ANGLES[sector];
        const half = Math.min(1.35, Math.max(0.21, Math.PI * (sorted.length / sectorTotal)));
        sorted.forEach((id, i) => angleOf.set(id, center + ((i + 0.5) / sorted.length - 0.5) * 2 * half));
      } else {
        // Errante's ring (and the start-less demo tree): full circle.
        sorted.forEach((id, i) => angleOf.set(id, (i + 0.5) / sorted.length * Math.PI * 2));
      }
    }
    const out = {};
    for (const n of nodes) {
      const d = depth.get(n.id), angle = angleOf.get(n.id) || 0, r = d * RING;
      out[n.id] = {
        x: Math.round(Math.cos(angle) * r * 100) / 100,
        y: Math.round(Math.sin(angle) * r * 100) / 100,
        depth: d, sector: sectorOf.get(n.id) || null, kind: classifyNode(tree, n)
      };
    }
    return out;
  }

  // ---- Display names ----
  // Whole-id dictionary first: the inherited English ids and the class
  // starts keep the names the old grid already showed the player.
  const NAME_DICT = Object.freeze({
    hub: 'Coração do Vale', origin: 'Origem', vigor: 'Vigor',
    'steady-guard': 'Guarda Firme', 'quick-step': 'Passo Ágil',
    'arcane-reserve': 'Reserva Arcana', 'bonded-companions': 'Companheiros',
    'start-barbaro': 'Início do Bárbaro', 'start-feiticeira': 'Início da Feiticeira',
    'start-paladino': 'Início do Paladino', 'start-espadachim': 'Início do Espadachim',
    'start-andarilho': 'Início do Andarilho', 'start-necromante': 'Início do Necromante',
    'start-errante': 'Início do Errante'
  });
  const ACCENTS = Object.freeze({
    coracao: 'coração', danca: 'dança', lamina: 'lâmina', laminas: 'lâminas',
    osseo: 'ósseo', ossea: 'óssea', veu: 'véu', folego: 'fôlego',
    gelido: 'gélido', palido: 'pálido', palida: 'pálida', ceu: 'céu',
    carvao: 'carvão', couraca: 'couraça', oracao: 'oração', vigilia: 'vigília',
    rapida: 'rápida', rapido: 'rápido', tumulo: 'túmulo', justica: 'justiça',
    nevoa: 'névoa', medio: 'médio', mao: 'mão', pe: 'pé', guardia: 'guardiã'
  });
  const CONNECTORS = new Set(['da', 'de', 'do', 'das', 'dos']);
  function displayName(id) {
    if (typeof id !== 'string' || !id) return '';
    if (NAME_DICT[id]) return NAME_DICT[id];
    // 'marco-' and 'viagem-' are kind markers, not part of the name (the
    // card shows the kind separately, like the mockup's keystone card).
    const bare = id.replace(/^(marco|viagem)-/, '');
    return bare.split('-').map((word, i) => {
      if (/^\d+$/.test(word)) return word;
      const fixed = ACCENTS[word] || word;
      if (i > 0 && CONNECTORS.has(fixed)) return fixed;
      return fixed.charAt(0).toUpperCase() + fixed.slice(1);
    }).join(' ');
  }

  // ---- Modifier formatting ----
  const DAMAGE_NAMES = Object.freeze({ physical: 'físico', fire: 'fogo', cold: 'frio', lightning: 'raio', chaos: 'caos' });
  const DAMAGE_ORDER = Object.freeze(['physical', 'fire', 'cold', 'lightning', 'chaos']);
  const ATTR_NAMES = Object.freeze({ strength: 'Força', dexterity: 'Destreza', intelligence: 'Inteligência' });
  const POOL_LABELS = Object.freeze({ maxLife: 'vida máxima', maxMana: 'mana máxima', armor: 'armadura', evasion: 'evasão' });
  const FLAG_LINES = Object.freeze({
    cannotBeStunned: 'Você não pode ser atordoado',
    cannotBeFrozen: 'Você não pode ser congelado',
    lifeLeech: 'Seus golpes roubam vida'
  });
  const MINUS = '−';
  function fmtNum(v) {
    const rounded = Math.round(v * 100) / 100;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
  }
  function fmtPct(fraction) {
    const p = Math.round(fraction * 1000) / 10;
    return (Number.isInteger(p) ? String(p) : String(p).replace('.', ',')) + '%';
  }
  function signed(v) { return v < 0 ? MINUS + fmtNum(Math.abs(v)) : '+' + fmtNum(v); }
  function signedPct(v) { return v < 0 ? MINUS + fmtPct(Math.abs(v)) : '+' + fmtPct(v); }
  function kindOfValue(v) { return v < 0 ? 'loss' : 'gain'; }

  // Returns [{ text, kind }] with kind 'gain' | 'loss' | 'neutral', in a
  // stable display order: damage first (the headline), then flat pools and
  // defenses, attributes, increased, reservation, reserved, minions, flags.
  // Reserved pools invert the mark: reserving life/mana is a cost, so a
  // positive reserved value reads as a loss.
  function formatModifiers(mods) {
    const lines = [];
    if (!mods || typeof mods !== 'object') return lines;
    const push = (text, kind) => lines.push({ text, kind });
    const damage = mods.damage;
    if (damage && typeof damage === 'object') {
      for (const type of DAMAGE_ORDER) {
        const noun = type === 'physical' ? 'dano físico' : 'dano de ' + DAMAGE_NAMES[type];
        const flat = damage.flat && typeof damage.flat[type] === 'number' ? damage.flat[type]
          : typeof damage[type] === 'number' ? damage[type] : 0;
        const inc = damage.increased && typeof damage.increased[type] === 'number' ? damage.increased[type] : 0;
        const more = damage.more && typeof damage.more[type] === 'number' ? damage.more[type] : 0;
        if (flat) push(signed(flat) + ' de ' + noun, kindOfValue(flat));
        if (inc) push(signedPct(inc) + ' de ' + noun + ' aumentado', kindOfValue(inc));
        if (more) push(signedPct(more) + ' de ' + noun + ' (more)', kindOfValue(more));
      }
    }
    for (const key of ['maxLife', 'maxMana', 'armor', 'evasion']) {
      const v = mods[key];
      if (typeof v === 'number' && v) push(signed(v) + ' de ' + POOL_LABELS[key], kindOfValue(v));
    }
    // Etapa 2 (Fases 1+2): linhas dos baldes novos — só aparecem em nós que
    // os usam (nenhum nó atual usa; a Etapa 3 os popula).
    if (typeof mods.maxEnergyShield === 'number' && mods.maxEnergyShield) push(signed(mods.maxEnergyShield) + ' de escudo de energia máximo', kindOfValue(mods.maxEnergyShield));
    if (typeof mods.energyShieldRechargeRate === 'number' && mods.energyShieldRechargeRate) push(signedPct(mods.energyShieldRechargeRate) + ' de velocidade de recarga do escudo de energia', kindOfValue(mods.energyShieldRechargeRate));
    if (typeof mods.block === 'number' && mods.block) push(signedPct(mods.block) + ' de chance de bloqueio', kindOfValue(mods.block));
    if (typeof mods.movementSpeed === 'number' && mods.movementSpeed) push(signedPct(mods.movementSpeed) + ' de velocidade de movimento', kindOfValue(mods.movementSpeed));
    const RES_LABELS = { fire: 'fogo', cold: 'frio', lightning: 'raio', chaos: 'caos' };
    if (mods.resistances) {
      for (const key of ['fire', 'cold', 'lightning', 'chaos']) {
        const v = mods.resistances[key];
        if (typeof v === 'number' && v) push(signedPct(v) + ' de resistência a ' + RES_LABELS[key], kindOfValue(v));
      }
      if (typeof mods.resistances.all === 'number' && mods.resistances.all) push(signedPct(mods.resistances.all) + ' de resistências elementais', kindOfValue(mods.resistances.all));
    }
    if (mods.maxResistances) {
      for (const key of ['fire', 'cold', 'lightning', 'chaos']) {
        const v = mods.maxResistances[key];
        if (typeof v === 'number' && v) push(signedPct(v) + ' de resistência máxima a ' + RES_LABELS[key], kindOfValue(v));
      }
      if (typeof mods.maxResistances.all === 'number' && mods.maxResistances.all) push(signedPct(mods.maxResistances.all) + ' de resistências elementais máximas', kindOfValue(mods.maxResistances.all));
    }
    // Etapa 2 (Fase 3): precisão plana, penetração, impale, leech e ailments —
    // mesmo destino dos baldes acima: só aparecem em nós que os usam.
    if (typeof mods.accuracy === 'number' && mods.accuracy) push(signed(mods.accuracy) + ' de precisão', kindOfValue(mods.accuracy));
    if (mods.penetration) {
      for (const key of ['fire', 'cold', 'lightning', 'chaos']) {
        const v = mods.penetration[key];
        if (typeof v === 'number' && v) push('Penetra ' + fmtPct(v) + ' de resistência a ' + RES_LABELS[key], kindOfValue(v));
      }
      if (typeof mods.penetration.all === 'number' && mods.penetration.all) push('Penetra ' + fmtPct(mods.penetration.all) + ' de resistências elementais', kindOfValue(mods.penetration.all));
    }
    if (mods.impale) {
      if (typeof mods.impale.chance === 'number' && mods.impale.chance) push(signedPct(mods.impale.chance) + ' de chance de empalar', kindOfValue(mods.impale.chance));
      if (typeof mods.impale.effect === 'number' && mods.impale.effect) push(signedPct(mods.impale.effect) + ' de efeito de empalação aumentado', kindOfValue(mods.impale.effect));
    }
    if (mods.leech) {
      const LEECH_LABELS = { life: 'vida', mana: 'mana', energyShield: 'escudo de energia' };
      for (const pool of ['life', 'mana', 'energyShield']) {
        const v = mods.leech[pool];
        if (typeof v === 'number' && v) push(fmtPct(v) + ' do dano drenado como ' + LEECH_LABELS[pool], kindOfValue(v));
      }
      if (typeof mods.leech.rate === 'number' && mods.leech.rate) push(signedPct(mods.leech.rate) + ' de velocidade de drenagem aumentada', kindOfValue(mods.leech.rate));
    }
    if (mods.ailments) {
      const AILMENT_LABELS = { burning: 'queimadura', poisoned: 'veneno', bleeding: 'sangramento', chilled: 'resfriamento', shocked: 'choque', weakened: 'enfraquecimento', all: 'estados alterados' };
      const AILMENT_KIND_LABELS = { chance: 'chance de ', damage: 'dano de ', duration: 'duração de ', effect: 'efeito de ' };
      for (const kind of ['chance', 'damage', 'duration', 'effect']) {
        const bucket = mods.ailments[kind];
        if (!bucket) continue;
        for (const type of ['burning', 'poisoned', 'bleeding', 'chilled', 'shocked', 'weakened', 'all']) {
          const v = bucket[type];
          if (typeof v === 'number' && v) push(signedPct(v) + ' de ' + AILMENT_KIND_LABELS[kind] + AILMENT_LABELS[type] + (kind === 'chance' ? '' : kind === 'damage' ? ' aumentado' : kind === 'duration' ? ' aumentada' : ' aumentado'), kindOfValue(v));
        }
      }
    }
    if (mods.critical) {
      if (typeof mods.critical.chance === 'number' && mods.critical.chance) push(signedPct(mods.critical.chance) + ' de chance de crítico aumentada', kindOfValue(mods.critical.chance));
      if (typeof mods.critical.multiplier === 'number' && mods.critical.multiplier) push(signedPct(mods.critical.multiplier) + ' de multiplicador de crítico', kindOfValue(mods.critical.multiplier));
    }
    if (mods.regeneration) {
      const REGEN_LABELS = { life: 'vida', mana: 'mana', energyShield: 'escudo de energia' };
      for (const pool of ['life', 'mana', 'energyShield']) {
        const flat = mods.regeneration.flat && mods.regeneration.flat[pool];
        const pct = mods.regeneration.percent && mods.regeneration.percent[pool];
        const rate = mods.regeneration.rate && mods.regeneration.rate[pool];
        if (typeof flat === 'number' && flat) push('Regenera ' + fmtNum(flat) + ' de ' + REGEN_LABELS[pool] + ' por segundo', kindOfValue(flat));
        if (typeof pct === 'number' && pct) push('Regenera ' + fmtPct(pct) + ' de ' + REGEN_LABELS[pool] + ' por segundo', kindOfValue(pct));
        if (typeof rate === 'number' && rate) push(signedPct(rate) + ' de regeneração de ' + REGEN_LABELS[pool] + ' aumentada', kindOfValue(rate));
      }
    }
    if (mods.attributes) {
      for (const key of ['strength', 'dexterity', 'intelligence']) {
        const v = mods.attributes[key];
        if (typeof v === 'number' && v) push(signed(v) + ' de ' + ATTR_NAMES[key], kindOfValue(v));
      }
    }
    if (mods.increased) {
      for (const key of ['maxLife', 'maxMana', 'armor', 'evasion']) {
        const v = mods.increased[key];
        if (typeof v === 'number' && v) push(signedPct(v) + ' de ' + POOL_LABELS[key] + ' aumentada', kindOfValue(v));
      }
      if (typeof mods.increased.maxEnergyShield === 'number' && mods.increased.maxEnergyShield) push(signedPct(mods.increased.maxEnergyShield) + ' de escudo de energia máximo aumentado', kindOfValue(mods.increased.maxEnergyShield));
      if (typeof mods.increased.accuracy === 'number' && mods.increased.accuracy) push(signedPct(mods.increased.accuracy) + ' de precisão aumentada', kindOfValue(mods.increased.accuracy));
    }
    if (mods.reservationEfficiency) {
      for (const key of ['life', 'mana']) {
        const v = mods.reservationEfficiency[key];
        if (typeof v === 'number' && v) push(signedPct(v / 100) + ' de eficiência de reserva de ' + (key === 'life' ? 'vida' : 'mana'), kindOfValue(v));
      }
    }
    for (const key of ['reservedLife', 'reservedMana']) {
      const v = mods[key];
      if (typeof v === 'number' && v) push(signed(v) + ' de ' + (key === 'reservedLife' ? 'vida' : 'mana') + ' reservada', v > 0 ? 'loss' : 'gain');
    }
    if (mods.minionLimits) {
      const LIMIT_LABELS = { minions: 'lacaios', totems: 'totens', traps: 'armadilhas', mines: 'minas' };
      for (const key of Object.keys(LIMIT_LABELS)) {
        const v = mods.minionLimits[key];
        if (typeof v === 'number' && v) push(signed(v) + ' limite de ' + LIMIT_LABELS[key], kindOfValue(v));
      }
    }
    if (mods.flags) {
      for (const key of Object.keys(FLAG_LINES)) {
        if (mods.flags[key] === true) push(FLAG_LINES[key], 'gain');
      }
    }
    // Etapa 2 (Fase 4): velocidades, área, conversão/ganho e os buckets
    // qualificados — mesmo destino dos baldes das Fases 1–3: só aparecem
    // em nós que os usam (a Etapa 3 os popula).
    if (typeof mods.attackSpeed === 'number' && mods.attackSpeed) push(signedPct(mods.attackSpeed) + ' de velocidade de ataque', kindOfValue(mods.attackSpeed));
    if (typeof mods.castSpeed === 'number' && mods.castSpeed) push(signedPct(mods.castSpeed) + ' de velocidade de conjuração', kindOfValue(mods.castSpeed));
    if (mods.area) {
      if (typeof mods.area.ofEffect === 'number' && mods.area.ofEffect) push(signedPct(mods.area.ofEffect) + ' de área de efeito', kindOfValue(mods.area.ofEffect));
      if (typeof mods.area.damage === 'number' && mods.area.damage) push(signedPct(mods.area.damage) + ' de dano em área aumentado', kindOfValue(mods.area.damage));
    }
    const EL_NAMES = { physical: 'físico', fire: 'fogo', cold: 'frio', lightning: 'raio', chaos: 'caos' };
    for (const key of ['conversion', 'gainAsExtra']) {
      if (!mods[key]) continue;
      for (const from of Object.keys(EL_NAMES)) {
        const dests = mods[key][from];
        if (!dests) continue;
        for (const to of Object.keys(EL_NAMES)) {
          const v = dests[to];
          if (typeof v === 'number' && v) push(key === 'conversion'
            ? 'Converte ' + fmtPct(v) + ' do dano ' + EL_NAMES[from] + ' em dano de ' + EL_NAMES[to]
            : 'Ganha ' + fmtPct(v) + ' do dano ' + EL_NAMES[from] + ' como dano de ' + EL_NAMES[to] + ' extra', kindOfValue(v));
        }
      }
    }
    if (mods.qualified) {
      const QUALIFIER_LABELS = { attack: 'com ataques', spell: 'com magias', projectile: 'com projéteis', melee: 'corpo a corpo', area: 'em área', minion: 'de lacaios', totem: 'de totens', sword: 'com espadas', axe: 'com machados', mace: 'com maças', staff: 'com cajados', wand: 'com varinhas', bow: 'com arcos', dagger: 'com adagas', claw: 'com garras', sceptre: 'com cetros', unarmed: 'desarmado', oneHanded: 'com armas de uma mão', twoHanded: 'com armas de duas mãos', dualWielding: 'empunhando duas armas', shield: 'com escudo', twoHandedMelee: 'com armas corpo a corpo de duas mãos', oneHandedMelee: 'com armas corpo a corpo de uma mão', attackProjectile: 'com ataques de projétil' };
      const AILMENT_LABELS_Q = { burning: 'queimadura', poisoned: 'veneno', bleeding: 'sangramento', chilled: 'resfriamento', shocked: 'choque', weakened: 'enfraquecimento', all: 'estados alterados' };
      for (const qualifier of Object.keys(QUALIFIER_LABELS)) {
        const bucket = mods.qualified[qualifier];
        if (!bucket) continue;
        const label = QUALIFIER_LABELS[qualifier];
        if (bucket.damage) {
          for (const type of DAMAGE_ORDER) {
            const noun = type === 'physical' ? 'dano físico' : 'dano de ' + DAMAGE_NAMES[type];
            const flat = bucket.damage.flat && bucket.damage.flat[type];
            const inc = bucket.damage.increased && bucket.damage.increased[type];
            const more = bucket.damage.more && bucket.damage.more[type];
            if (typeof flat === 'number' && flat) push(signed(flat) + ' de ' + noun + ' ' + label, kindOfValue(flat));
            if (typeof inc === 'number' && inc) push(signedPct(inc) + ' de ' + noun + ' ' + label + ' aumentado', kindOfValue(inc));
            if (typeof more === 'number' && more) push(signedPct(more) + ' de ' + noun + ' ' + label + ' (more)', kindOfValue(more));
          }
        }
        if (bucket.critical) {
          if (typeof bucket.critical.chance === 'number' && bucket.critical.chance) push(signedPct(bucket.critical.chance) + ' de chance de crítico ' + label + ' aumentada', kindOfValue(bucket.critical.chance));
          if (typeof bucket.critical.multiplier === 'number' && bucket.critical.multiplier) push(signedPct(bucket.critical.multiplier) + ' de multiplicador de crítico ' + label, kindOfValue(bucket.critical.multiplier));
        }
        if (typeof bucket.attackSpeed === 'number' && bucket.attackSpeed) push(signedPct(bucket.attackSpeed) + ' de velocidade de ataque ' + label, kindOfValue(bucket.attackSpeed));
        if (typeof bucket.castSpeed === 'number' && bucket.castSpeed) push(signedPct(bucket.castSpeed) + ' de velocidade de conjuração ' + label, kindOfValue(bucket.castSpeed));
        if (typeof bucket.block === 'number' && bucket.block) push(signedPct(bucket.block) + ' de chance de bloqueio ' + label, kindOfValue(bucket.block));
        if (bucket.accuracy) {
          if (typeof bucket.accuracy.flat === 'number' && bucket.accuracy.flat) push(signed(bucket.accuracy.flat) + ' de precisão ' + label, kindOfValue(bucket.accuracy.flat));
          if (typeof bucket.accuracy.increased === 'number' && bucket.accuracy.increased) push(signedPct(bucket.accuracy.increased) + ' de precisão ' + label + ' aumentada', kindOfValue(bucket.accuracy.increased));
        }
        if (typeof bucket.costEfficiency === 'number' && bucket.costEfficiency) push(fmtPct(bucket.costEfficiency) + ' de eficiência de custo ' + label, kindOfValue(bucket.costEfficiency));
        if (bucket.ailments) {
          const AILMENT_KIND_LABELS_Q = { chance: 'chance de ', damage: 'dano de ', duration: 'duração de ', effect: 'efeito de ' };
          for (const kind of ['chance', 'damage', 'duration', 'effect']) {
            const inner = bucket.ailments[kind];
            if (!inner) continue;
            for (const type of ['burning', 'poisoned', 'bleeding', 'chilled', 'shocked', 'weakened', 'all']) {
              const v = inner[type];
              if (typeof v === 'number' && v) push(signedPct(v) + ' de ' + AILMENT_KIND_LABELS_Q[kind] + AILMENT_LABELS_Q[type] + ' ' + label + (kind === 'chance' ? '' : ' aumentado'), kindOfValue(v));
            }
          }
        }
      }
    }
    // Etapa 2 (Fase 6): eixos medios — supressao, custo de mana, duracao,
    // cargas, maldicoes, ganhos e percentuais de atributo. Mesmo destino
    // dos baldes anteriores: so aparecem em nos que os usam (Etapa 3).
    if (mods.suppression) {
      if (typeof mods.suppression.chance === 'number' && mods.suppression.chance) push(signedPct(mods.suppression.chance) + ' de chance de suprimir dano de magia', kindOfValue(mods.suppression.chance));
      if (typeof mods.suppression.prevented === 'number' && mods.suppression.prevented) push('Previne ' + fmtPct(mods.suppression.prevented) + ' adicionais do dano de magia suprimido', kindOfValue(mods.suppression.prevented));
    }
    if (mods.manaCost) {
      if (typeof mods.manaCost.flat === 'number' && mods.manaCost.flat) push(signed(mods.manaCost.flat) + ' de custo de mana das habilidades', mods.manaCost.flat > 0 ? 'loss' : 'gain');
      if (typeof mods.manaCost.increased === 'number' && mods.manaCost.increased) push(signedPct(mods.manaCost.increased) + ' de custo de mana das habilidades', mods.manaCost.increased > 0 ? 'loss' : 'gain');
      if (typeof mods.manaCost.efficiency === 'number' && mods.manaCost.efficiency) push(fmtPct(mods.manaCost.efficiency) + ' de eficiência de custo de mana', kindOfValue(mods.manaCost.efficiency));
      if (typeof mods.manaCost.curseEfficiency === 'number' && mods.manaCost.curseEfficiency) push(fmtPct(mods.manaCost.curseEfficiency) + ' de eficiência de custo das maldições', kindOfValue(mods.manaCost.curseEfficiency));
    }
    if (mods.duration) {
      if (typeof mods.duration.skill === 'number' && mods.duration.skill) push(signedPct(mods.duration.skill) + ' de duração dos efeitos das habilidades', kindOfValue(mods.duration.skill));
      if (typeof mods.duration.curse === 'number' && mods.duration.curse) push(signedPct(mods.duration.curse) + ' de duração das maldições', kindOfValue(mods.duration.curse));
    }
    if (mods.charges) {
      const CHARGE_LABELS = { power: 'de poder', frenzy: 'de frenesi', endurance: 'de resistência' };
      for (const type of Object.keys(CHARGE_LABELS)) {
        const label = CHARGE_LABELS[type];
        const mx = mods.charges.max && mods.charges.max[type];
        const mn = mods.charges.min && mods.charges.min[type];
        const du = mods.charges.duration && mods.charges.duration[type];
        if (typeof mx === 'number' && mx) push(signed(mx) + ' carga máxima ' + label, kindOfValue(mx));
        if (typeof mn === 'number' && mn) push(signed(mn) + ' carga mínima ' + label, kindOfValue(mn));
        if (typeof du === 'number' && du) push(signedPct(du) + ' de duração das cargas ' + label, kindOfValue(du));
        const eff = mods.charges.effects && mods.charges.effects[type];
        if (eff) {
          if (typeof eff.criticalChance === 'number' && eff.criticalChance) push(fmtPct(eff.criticalChance) + ' de chance de crítico por carga ' + label, kindOfValue(eff.criticalChance));
          if (typeof eff.criticalMultiplier === 'number' && eff.criticalMultiplier) push(signedPct(eff.criticalMultiplier) + ' de multiplicador de crítico por carga ' + label, kindOfValue(eff.criticalMultiplier));
          if (typeof eff.damage === 'number' && eff.damage) push(signedPct(eff.damage) + ' de dano por carga ' + label, kindOfValue(eff.damage));
          if (typeof eff.attackSpeed === 'number' && eff.attackSpeed) push(signedPct(eff.attackSpeed) + ' de velocidade de ataque por carga ' + label, kindOfValue(eff.attackSpeed));
          if (typeof eff.physicalReduction === 'number' && eff.physicalReduction) push(fmtPct(eff.physicalReduction) + ' de redução de dano físico por carga ' + label, kindOfValue(eff.physicalReduction));
          if (typeof eff.elementalReduction === 'number' && eff.elementalReduction) push(fmtPct(eff.elementalReduction) + ' de redução de dano elemental por carga ' + label, kindOfValue(eff.elementalReduction));
        }
      }
      const GAIN_LABELS = { block: 'ao bloquear', critical: 'em acerto crítico', kill: 'ao abater' };
      for (const trigger of Object.keys(GAIN_LABELS)) {
        const byType = mods.charges.gainOn && mods.charges.gainOn[trigger];
        if (!byType) continue;
        for (const type of Object.keys(CHARGE_LABELS)) {
          const v = byType[type];
          if (typeof v === 'number' && v) push(fmtPct(v) + ' de chance de ganhar uma carga ' + CHARGE_LABELS[type] + ' ' + GAIN_LABELS[trigger], kindOfValue(v));
        }
      }
    }
    if (mods.curses) {
      if (typeof mods.curses.effect === 'number' && mods.curses.effect) push(signedPct(mods.curses.effect) + ' de efeito das suas maldições', kindOfValue(mods.curses.effect));
      if (typeof mods.curses.limit === 'number' && mods.curses.limit) push(signed(mods.curses.limit) + ' maldição adicional simultânea', kindOfValue(mods.curses.limit));
    }
    if (mods.gains) {
      if (typeof mods.gains.lifeOnHit === 'number' && mods.gains.lifeOnHit) push('Ganha ' + fmtNum(mods.gains.lifeOnHit) + ' de vida por inimigo atingido', kindOfValue(mods.gains.lifeOnHit));
      if (typeof mods.gains.manaOnHit === 'number' && mods.gains.manaOnHit) push('Ganha ' + fmtNum(mods.gains.manaOnHit) + ' de mana por inimigo atingido', kindOfValue(mods.gains.manaOnHit));
      if (typeof mods.gains.lifeOnKill === 'number' && mods.gains.lifeOnKill) push('Ganha ' + fmtNum(mods.gains.lifeOnKill) + ' de vida por inimigo abatido', kindOfValue(mods.gains.lifeOnKill));
      if (typeof mods.gains.manaOnKill === 'number' && mods.gains.manaOnKill) push('Ganha ' + fmtNum(mods.gains.manaOnKill) + ' de mana por inimigo abatido', kindOfValue(mods.gains.manaOnKill));
      if (typeof mods.gains.energyShieldOnKill === 'number' && mods.gains.energyShieldOnKill) push('Ganha ' + fmtNum(mods.gains.energyShieldOnKill) + ' de escudo de energia por inimigo abatido', kindOfValue(mods.gains.energyShieldOnKill));
      if (typeof mods.gains.lifeOnKillPercent === 'number' && mods.gains.lifeOnKillPercent) push('Recupera ' + fmtPct(mods.gains.lifeOnKillPercent) + ' da vida ao abater um inimigo', kindOfValue(mods.gains.lifeOnKillPercent));
      if (typeof mods.gains.manaOnKillPercent === 'number' && mods.gains.manaOnKillPercent) push('Recupera ' + fmtPct(mods.gains.manaOnKillPercent) + ' da mana ao abater um inimigo', kindOfValue(mods.gains.manaOnKillPercent));
    }
    if (mods.attributePercent) {
      for (const key of ['strength', 'dexterity', 'intelligence']) {
        const v = mods.attributePercent[key];
        if (typeof v === 'number' && v) push(signedPct(v) + ' de ' + ATTR_NAMES[key] + ' aumentado', kindOfValue(v));
      }
    }
    // Etapa 2 (Fase 5): baldes de entidade — mesmo destino dos baldes das
    // fases anteriores: só aparecem em nós que os usam (a Etapa 3 os
    // popula). A conversão/ganho de lacaios reusa as frases globais com o
    // sufixo do tipo.
    if (mods.entities) {
      const ENTITY_LABELS = { minion: 'dos lacaios', totem: 'dos totens', trap: 'das armadilhas', mine: 'das minas' };
      for (const kind of Object.keys(ENTITY_LABELS)) {
        const bucket = mods.entities[kind];
        if (!bucket) continue;
        const label = ENTITY_LABELS[kind];
        if (bucket.damage) {
          for (const type of DAMAGE_ORDER) {
            const noun = type === 'physical' ? 'dano físico' : 'dano de ' + DAMAGE_NAMES[type];
            const flat = bucket.damage.flat && bucket.damage.flat[type];
            const inc = bucket.damage.increased && bucket.damage.increased[type];
            const more = bucket.damage.more && bucket.damage.more[type];
            if (typeof flat === 'number' && flat) push(signed(flat) + ' de ' + noun + ' ' + label, kindOfValue(flat));
            if (typeof inc === 'number' && inc) push(signedPct(inc) + ' de ' + noun + ' ' + label + ' aumentado', kindOfValue(inc));
            if (typeof more === 'number' && more) push(signedPct(more) + ' de ' + noun + ' ' + label + ' (more)', kindOfValue(more));
          }
        }
        if (typeof bucket.life === 'number' && bucket.life) push(signedPct(bucket.life) + ' de vida máxima ' + label + ' aumentada', kindOfValue(bucket.life));
        if (typeof bucket.lifeMore === 'number' && bucket.lifeMore) push(signedPct(bucket.lifeMore) + ' de vida máxima ' + label + ' (more)', kindOfValue(bucket.lifeMore));
        if (typeof bucket.attackSpeed === 'number' && bucket.attackSpeed) push(signedPct(bucket.attackSpeed) + ' de velocidade de ataque ' + label, kindOfValue(bucket.attackSpeed));
        if (typeof bucket.castSpeed === 'number' && bucket.castSpeed) push(signedPct(bucket.castSpeed) + ' de velocidade de conjuração ' + label, kindOfValue(bucket.castSpeed));
        if (typeof bucket.duration === 'number' && bucket.duration) push(signedPct(bucket.duration) + ' de duração ' + label + ' aumentada', kindOfValue(bucket.duration));
        if (typeof bucket.area === 'number' && bucket.area) push(signedPct(bucket.area) + ' de área de efeito ' + label, kindOfValue(bucket.area));
        if (typeof bucket.triggerArea === 'number' && bucket.triggerArea) push(signedPct(bucket.triggerArea) + ' de área de gatilho ' + label, kindOfValue(bucket.triggerArea));
        if (typeof bucket.regeneration === 'number' && bucket.regeneration) push((kind === 'totem' ? 'Totens regeneram ' : 'Lacaios regeneram ') + fmtPct(bucket.regeneration) + ' de vida por segundo', kindOfValue(bucket.regeneration));
        if (bucket.critical) {
          if (typeof bucket.critical.chance === 'number' && bucket.critical.chance) push(signedPct(bucket.critical.chance) + ' de chance de crítico ' + label + ' aumentada', kindOfValue(bucket.critical.chance));
          if (typeof bucket.critical.multiplier === 'number' && bucket.critical.multiplier) push(signedPct(bucket.critical.multiplier) + ' de multiplicador de crítico ' + label, kindOfValue(bucket.critical.multiplier));
        }
        for (const key of ['conversion', 'gainAsExtra']) {
          if (!bucket[key]) continue;
          for (const from of Object.keys(EL_NAMES)) {
            const dests = bucket[key][from];
            if (!dests) continue;
            for (const to of Object.keys(EL_NAMES)) {
              const v = dests[to];
              if (typeof v === 'number' && v) push(key === 'conversion'
                ? 'Converte ' + fmtPct(v) + ' do dano ' + EL_NAMES[from] + ' ' + label + ' em dano de ' + EL_NAMES[to]
                : 'Lacaios ganham ' + fmtPct(v) + ' do dano ' + EL_NAMES[from] + ' como dano de ' + EL_NAMES[to] + ' extra', kindOfValue(v));
            }
          }
        }
      }
    }
    return lines;
  }

  return Object.freeze({
    SECTORS, AUTHORED_NOTABLES, KIND_LABELS, RING,
    classifyNode, layoutPositions, displayName, formatModifiers
  });
});
