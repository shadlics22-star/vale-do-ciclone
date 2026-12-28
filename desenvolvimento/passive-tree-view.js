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
      for (const key of ['minions', 'totems']) {
        const v = mods.minionLimits[key];
        if (typeof v === 'number' && v) push(signed(v) + ' limite de ' + (key === 'minions' ? 'lacaios' : 'totens'), kindOfValue(v));
      }
    }
    if (mods.flags) {
      for (const key of Object.keys(FLAG_LINES)) {
        if (mods.flags[key] === true) push(FLAG_LINES[key], 'gain');
      }
    }
    return lines;
  }

  return Object.freeze({
    SECTORS, AUTHORED_NOTABLES, KIND_LABELS, RING,
    classifyNode, layoutPositions, displayName, formatModifiers
  });
});
