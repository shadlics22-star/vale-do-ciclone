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
    const sectorOf = computeSectorMap(nodes, neighbors);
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

  // Multi-source BFS sector assignment shared by layoutPositions and the
  // v3.1 dataset geometry: each node belongs to the sector of its nearest
  // class start; the Errante start is seeded first, so exact ties at the
  // center resolve to the Errante (the hybrid ring around the hub).
  function computeSectorMap(nodes, neighbors) {
    const sectorOf = new Map();
    const starts = nodes.filter(n => n.startFor);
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
    return sectorOf;
  }

  // Public: { nodeId: sectorClassId } for any tree ({} when it has no
  // class starts, e.g. the demo tree's sector nodes are not starts).
  function sectorMap(tree) {
    const nodes = (tree && tree.nodes) || [];
    const neighbors = new Map(nodes.map(n => [n.id, []]));
    for (const edge of (tree && tree.connections) || []) {
      const a = edge[0], b = edge[1];
      if (neighbors.has(a) && neighbors.has(b)) { neighbors.get(a).push(b); neighbors.get(b).push(a); }
    }
    const out = {};
    for (const [id, sector] of computeSectorMap(nodes, neighbors)) out[id] = sector;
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
  // Keystones (Etapa 2, Fase 8): cada id é uma MECÂNICA nomeada, não um
  // stat — a linha é a descrição curta e fiel do que a implementação faz
  // (motor combat-systems + stats()/loop da página, conforme o DEVLOG da
  // Fase 8). Registro fechado: os mesmos 37 ids do KEYSTONE_IDS do
  // passive-systems. Kind 'neutral': são custo-benefício, nem ganho puro
  // nem perda pura.
  const KEYSTONE_LINES = Object.freeze({
    bloodMagic: 'Mana máxima é 0 e vida máxima +10%; reservas e custos de habilidades são pagos com vida',
    eldritchBattery: 'O escudo de energia protege sua mana em vez da vida; habilidades pagam o escudo antes da mana',
    mindOverMatter: '40% do dano que chegaria à vida sai da mana antes',
    chaosInoculation: 'Vida máxima é 1; você não sofre dano de caos',
    theAgnostic: 'Escudo de energia é 0; drena 20% da mana máxima por segundo para recuperar vida',
    zealotsOath: 'Sua regeneração de vida regenera o escudo de energia em vez da vida',
    eternalYouth: 'Sua regeneração de vida é metade da soma das regenerações de vida e de escudo; drenagem de vida pela metade da taxa',
    ghostReaver: 'O escudo de energia não se regenera sozinho; o teto da drenagem de escudo dobra',
    ghostDance: 'Escudo de energia máximo igual à sua evasão; mortalhas espectrais (até 3) restauram 3% da evasão em escudo ao sofrer um golpe',
    divineShield: 'Escudo de energia máximo igual à sua armadura; regenera 3% por segundo do dano físico prevenido nos últimos 4 segundos como escudo',
    avatarOfFire: 'Converte 50% do dano físico, de frio e de raio em dano de fogo; você não causa dano de outros tipos',
    bitterFrost: 'Você não causa dano que não seja de frio; seu dano de frio aumenta contra inimigos resfriados',
    voraciousFlame: 'Você não causa dano que não seja de fogo; queimaduras duram 1 segundo, com 75% da magnitude e até 2 pilhas',
    elementalEquilibrium: 'Seus golpes aplicam exposição de −25% aos elementos que o golpe não usou',
    elementalOverload: 'Acertos críticos não causam dano extra; por 8 segundos após um crítico, +40% de dano elemental',
    perfectAgony: 'Seus estados alterados só são aplicados em acertos críticos e usam seu multiplicador de crítico',
    crimsonDance: 'Sangramento com metade da magnitude, mas acumula até 8 pilhas',
    resoluteTechnique: 'Seus golpes nunca erram e nunca são críticos',
    preciseTechnique: 'Você nunca acerta um golpe crítico; +40% de dano de ataque enquanto sua precisão for maior que a vida máxima',
    glancingBlows: 'Chance de bloqueio dobrada; golpes bloqueados causam 65% do dano',
    imbalancedGuard: 'Armadura dobrada; nenhuma redução de dano que você recebe passa de 50%',
    unwaveringStance: 'Você não pode evadir golpes',
    ironReflexes: 'Toda a sua evasão é convertida em armadura; evasão é 0',
    windDancer: 'Você sofre 20% menos dano até ser atingido; por 4 segundos após um golpe, +10% de evasão e +20% de dano sofrido',
    magebane: 'Você não ganha evasão da Destreza; +1% de chance de supressão a cada 15 de Destreza',
    letheShade: 'O dano contínuo que você sofre é reduzido pela metade no primeiro segundo',
    ancestralBond: 'Seu dano direto é nulo; +1 totem no limite',
    runebinder: '−1 totem no limite; você pode manter duas marcas no mesmo monstro',
    hexMaster: 'Suas maldições não expiram enquanto o monstro viver, mas têm 20% menos efeito',
    supremeEgo: 'Suas auras reservam 40% mais; a aura ganha +1% de efeito por 2% da mana máxima reservada',
    theImpaler: 'Suas empalações acumulam até 30 cargas no alvo e em vizinhos próximos e disparam de uma vez (trava de 5 segundos)',
    solipsism: 'Você não ganha escudo de energia da Inteligência; queimadura, resfriamento e choque sofridos duram 2% menos a cada 15 de Inteligência',
    arsenalOfVengeance: 'Sua retaliação fica pronta a cada 6º golpe de inimigo que você sofre',
    painAttunement: '+30% de dano de magia enquanto estiver com vida baixa',
    acrobatics: 'Metade da sua chance de supressão vira chance de esquivar de magias; você não suprime dano',
    pointBlank: 'Projéteis de ataque causam até 30% mais dano de perto e até 30% menos dano de longe',
    vaalPact: 'Você não regenera vida nem a recupera por poções ou ganhos; sua drenagem corpo a corpo é instantânea'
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
    // Etapa 3 (Parte E): dano sofrido — a fração de dano físico sofrido a
    // menos é a "resistência física" das passivas de cluster do dono; o
    // sinal é invertido em relação aos demais baldes (negativo é ganho).
    // damageTakenFlat entra junto (já existia um nó com ele sem frase).
    if (mods.damageTaken) {
      const TAKEN_LABELS = { physical: 'físico', fire: 'de fogo', cold: 'de frio', lightning: 'de raio', chaos: 'de caos' };
      for (const key of ['physical', 'fire', 'cold', 'lightning', 'chaos']) {
        const v = mods.damageTaken[key];
        if (typeof v === 'number' && v) push(v < 0
          ? 'Sofre ' + fmtPct(-v) + ' de dano ' + TAKEN_LABELS[key] + ' a menos'
          : 'Sofre ' + fmtPct(v) + ' de dano ' + TAKEN_LABELS[key] + ' a mais', v < 0 ? 'gain' : 'loss');
      }
    }
    if (mods.damageTakenFlat) {
      const TAKEN_LABELS = { physical: 'físico', fire: 'de fogo', cold: 'de frio', lightning: 'de raio', chaos: 'de caos' };
      for (const key of ['physical', 'fire', 'cold', 'lightning', 'chaos']) {
        const v = mods.damageTakenFlat[key];
        if (typeof v === 'number' && v) push('Reduz ' + fmtNum(v) + ' do dano ' + TAKEN_LABELS[key] + ' de cada golpe sofrido', kindOfValue(v));
      }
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
    // Famílias da Fase 7 (gritos de guerra, marcas, retaliação, fúria,
    // poções, recoup, buffs) e as keystones da Fase 8: até esta frente o
    // formatador não tinha NENHUMA linha pra elas — 158 nós do dataset
    // (os 37 de keystone e os nós só dessas famílias) mostravam
    // "Sem efeitos." no cartão. As frases seguem a semântica do
    // aggregateEffects (somas de frações) e das implementações das fases.
    // Blocos no FIM de propósito: nenhuma linha existente muda de texto
    // nem de ordem; nós mistos só ganham as linhas que faltavam.
    if (mods.warcries) {
      if (typeof mods.warcries.effect === 'number' && mods.warcries.effect) push(signedPct(mods.warcries.effect) + ' de efeito dos gritos de guerra', kindOfValue(mods.warcries.effect));
      if (typeof mods.warcries.duration === 'number' && mods.warcries.duration) push(signedPct(mods.warcries.duration) + ' de duração dos gritos de guerra aumentada', kindOfValue(mods.warcries.duration));
      if (typeof mods.warcries.cooldownRecovery === 'number' && mods.warcries.cooldownRecovery) push(signedPct(mods.warcries.cooldownRecovery) + ' de velocidade de recarga dos gritos de guerra', kindOfValue(mods.warcries.cooldownRecovery));
    }
    if (mods.brands) {
      if (typeof mods.brands.damage === 'number' && mods.brands.damage) push(signedPct(mods.brands.damage) + ' de dano das marcas aumentado', kindOfValue(mods.brands.damage));
      if (typeof mods.brands.duration === 'number' && mods.brands.duration) push(signedPct(mods.brands.duration) + ' de duração das marcas aumentada', kindOfValue(mods.brands.duration));
      if (typeof mods.brands.attachmentRange === 'number' && mods.brands.attachmentRange) push(signedPct(mods.brands.attachmentRange) + ' de alcance de salto das marcas aumentado', kindOfValue(mods.brands.attachmentRange));
    }
    if (mods.retaliation) {
      if (typeof mods.retaliation.damage === 'number' && mods.retaliation.damage) push(signedPct(mods.retaliation.damage) + ' de dano de retaliação aumentado', kindOfValue(mods.retaliation.damage));
      if (typeof mods.retaliation.cooldownRecovery === 'number' && mods.retaliation.cooldownRecovery) push(signedPct(mods.retaliation.cooldownRecovery) + ' de velocidade de recarga da retaliação', kindOfValue(mods.retaliation.cooldownRecovery));
    }
    if (mods.rage) {
      if (typeof mods.rage.maxStacks === 'number' && mods.rage.maxStacks) push(signed(mods.rage.maxStacks) + ' pilhas máximas de fúria', kindOfValue(mods.rage.maxStacks));
      if (typeof mods.rage.gainPerHit === 'number' && mods.rage.gainPerHit) push('Ganha ' + fmtNum(mods.rage.gainPerHit) + ' de fúria por inimigo atingido', kindOfValue(mods.rage.gainPerHit));
      if (typeof mods.rage.effect === 'number' && mods.rage.effect) push(signedPct(mods.rage.effect) + ' de efeito da fúria por pilha', kindOfValue(mods.rage.effect));
      if (typeof mods.rage.lossSlower === 'number' && mods.rage.lossSlower) push('Perde fúria ' + fmtPct(mods.rage.lossSlower) + ' mais devagar', kindOfValue(mods.rage.lossSlower));
    }
    if (mods.flasks) {
      if (typeof mods.flasks.lifeRecovery === 'number' && mods.flasks.lifeRecovery) push(signedPct(mods.flasks.lifeRecovery) + ' de recuperação de vida das poções aumentada', kindOfValue(mods.flasks.lifeRecovery));
      if (typeof mods.flasks.manaRecovery === 'number' && mods.flasks.manaRecovery) push(signedPct(mods.flasks.manaRecovery) + ' de recuperação de mana das poções aumentada', kindOfValue(mods.flasks.manaRecovery));
      if (typeof mods.flasks.effect === 'number' && mods.flasks.effect) push(signedPct(mods.flasks.effect) + ' de efeito das poções aumentado', kindOfValue(mods.flasks.effect));
      if (typeof mods.flasks.duration === 'number' && mods.flasks.duration) push(signedPct(mods.flasks.duration) + ' de duração das poções aumentada', kindOfValue(mods.flasks.duration));
    }
    if (mods.recoup) {
      if (typeof mods.recoup.life === 'number' && mods.recoup.life) push('Recupera ' + fmtPct(mods.recoup.life) + ' do dano sofrido como vida ao longo de 4 segundos', kindOfValue(mods.recoup.life));
      if (typeof mods.recoup.mana === 'number' && mods.recoup.mana) push('Recupera ' + fmtPct(mods.recoup.mana) + ' do dano sofrido como mana ao longo de 4 segundos', kindOfValue(mods.recoup.mana));
    }
    if (mods.buffs) {
      if (typeof mods.buffs.onslaughtEffect === 'number' && mods.buffs.onslaughtEffect) push(signedPct(mods.buffs.onslaughtEffect) + ' de efeito do Onslaught aumentado', kindOfValue(mods.buffs.onslaughtEffect));
    }
    if (mods.keystones) {
      for (const id of Object.keys(KEYSTONE_LINES)) {
        if (mods.keystones[id] === true) push(KEYSTONE_LINES[id], 'neutral');
      }
    }
    return lines;
  }

  // ================= Etapa 3 Parte B: tela v3.1 =================
  // Apresentação do design aprovado (mockup v3.1): geometria REAL do
  // dataset (posições do export, sem reposicionar nada), temas por setor
  // de classe, sprites programados na linguagem do mockup (gemas, anéis
  // de notável/keystone, inícios, hub) e o fundo pintado como arte
  // estática gerada pelo mesmo pintor do mockup. NENHUMA regra de jogo
  // mora aqui: só geometria, cor e desenho. As funções de canvas devolvem
  // null fora do navegador (testes Node seguem sem DOM).

  // Paletas do mockup v3.1 (main / light / dark por tema) + ouro.
  const THEME_PALETTES = Object.freeze({
    fogo: Object.freeze({ main: '#ff5a3c', light: '#ffb37a', dark: '#7e1f0d' }),
    gelo: Object.freeze({ main: '#5fb2ff', light: '#bfe2ff', dark: '#1d4e89' }),
    veneno: Object.freeze({ main: '#69c24a', light: '#c2f79b', dark: '#2c5c17' }),
    sombra: Object.freeze({ main: '#9a5cff', light: '#d3b3ff', dark: '#3d1a73' }),
    fisico: Object.freeze({ main: '#e09a4e', light: '#ffd2a0', dark: '#7a4416' }),
    sagrado: Object.freeze({ main: '#ffd977', light: '#fff3c4', dark: '#8a6414' }),
    neutro: Object.freeze({ main: '#c9a227', light: '#f4d67c', dark: '#5e4a10' })
  });
  const GOLD_PALETTE = THEME_PALETTES.neutro;
  // Setor de classe -> tema visual (o setor de cada classe é a região da
  // sua cor na árvore do PoE 1; o Errante fica no centro, sem tema: ouro).
  const CLASS_THEMES = Object.freeze({
    barbaro: 'fogo', feiticeira: 'gelo', necromante: 'sombra',
    andarilho: 'veneno', espadachim: 'fisico', paladino: 'sagrado',
    errante: null
  });
  const SCREEN_KIND_LABELS = Object.freeze({
    ...KIND_LABELS, mastery: 'Domínio', jewel: 'Encaixe de joia'
  });
  function themeForSector(sector) {
    return Object.prototype.hasOwnProperty.call(CLASS_THEMES, sector) ? CLASS_THEMES[sector] : null;
  }

  // Geometria da tela a partir do dataset cru (getClassTreeData): posição,
  // tipo e nome vêm do export; o setor vem do BFS sobre a árvore de jogo.
  // Devolve null se o dataset não corresponder à árvore dada (ex.: árvore
  // demo) — a tela cai pro layout radial legado nesse caso.
  function datasetLayout(data, tree) {
    if (!data || !Array.isArray(data.nodes) || !data.nodes.length) return null;
    const sectors = tree ? sectorMap(tree) : {};
    if (tree) {
      if (!Array.isArray(tree.nodes) || tree.nodes.length !== data.nodes.length) return null;
      const ids = new Set(data.nodes.map(n => n && n.id));
      for (const n of tree.nodes) if (!ids.has(n.id)) return null;
    }
    const out = {};
    for (const n of data.nodes) {
      if (!n || typeof n.id !== 'string' || typeof n.x !== 'number' || typeof n.y !== 'number') return null;
      out[n.id] = {
        x: n.x, y: n.y,
        kind: typeof n.kind === 'string' ? n.kind : 'small',
        sector: sectors[n.id] || null,
        name: typeof n.name === 'string' ? n.name : null,
        startFor: typeof n.startFor === 'string' ? n.startFor : null
      };
    }
    return out;
  }

  // Curvatura determinística das ligações (fórmula do mockup v3.1): o
  // ponto de controle da quadrática depende só do par de ids (ordem
  // canônica), então a mesma ligação curva igual em todo desenho.
  function edgeHash(a, b) {
    const s = a < b ? a + '|' + b : b + '|' + a;
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function edgeControlPoint(ax, ay, bx, by, idA, idB) {
    // Direção canônica pelo par de ids: trocar os extremos não muda a curva.
    if (idB < idA) { const tx = ax, ty = ay; ax = bx; ay = by; bx = tx; by = ty; const ti = idA; idA = idB; idB = ti; }
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const curv = Math.min(0.16, 2.6 / Math.max(len, 14)) * (edgeHash(idA, idB) % 2 ? -1 : 1);
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    return { x: mx + (-(by - ay) / len) * len * curv, y: my + ((bx - ax) / len) * len * curv, curv };
  }

  // ---- Canvas: utilidades (porte do mockup v3.1) ----
  function hasDocument() { return typeof document !== 'undefined' && !!document && typeof document.createElement === 'function'; }
  function makeCanvas(w, h) {
    if (!hasDocument()) return null;
    const c = document.createElement('canvas');
    c.width = w; c.height = h || w;
    return c;
  }
  function makeRng(seed) {
    let s = seed | 0;
    return function () {
      s |= 0; s = s + 0x6D2B79F5 | 0;
      let t = Math.imul(s ^ s >>> 15, 1 | s);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function hx(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function mix(h1, h2, t) {
    const a = hx(h1), b = hx(h2);
    return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * t) + ',' + Math.round(a[1] + (b[1] - a[1]) * t) + ',' + Math.round(a[2] + (b[2] - a[2]) * t) + ')';
  }
  function rgba(h, a) { const c = hx(h); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }

  // Glifos por tema (caixa ±8, porte do mockup; 'neutro' usa a estrela).
  function glyphPath(g, tema) {
    g.beginPath();
    if (tema === 'fogo') {
      g.moveTo(0, -7.2);
      g.bezierCurveTo(4.2, -2.6, 5.8, 0.8, 5.8, 3.4);
      g.bezierCurveTo(5.8, 6.8, 3.1, 8.2, 0, 8.2);
      g.bezierCurveTo(-3.1, 8.2, -5.8, 6.8, -5.8, 3.4);
      g.bezierCurveTo(-5.8, 0.2, -2.9, -2.4, -1.6, -5.2);
      g.bezierCurveTo(-0.7, -3.6, 0.2, -2.7, 0, -7.2);
    } else if (tema === 'gelo') {
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI / 3;
        g.moveTo(Math.cos(a) * -7, Math.sin(a) * -7); g.lineTo(Math.cos(a) * 7, Math.sin(a) * 7);
      }
      g.moveTo(2, 0); g.arc(0, 0, 2, 0, 7);
    } else if (tema === 'veneno') {
      g.moveTo(0, -7.4);
      g.bezierCurveTo(3.8, -1.8, 5.6, 1.8, 5.6, 3.8);
      g.bezierCurveTo(5.6, 6.9, 3.1, 8.4, 0, 8.4);
      g.bezierCurveTo(-3.1, 8.4, -5.6, 6.9, -5.6, 3.8);
      g.bezierCurveTo(-5.6, 1.6, -3.6, -2.0, 0, -7.4);
    } else if (tema === 'sombra') {
      g.arc(1, 0, 6.2, -1.15, 1.15, true); g.arc(3, 0, 4.9, 1.0, -1.0, false); g.closePath();
    } else if (tema === 'fisico' || tema === 'neutro') {
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 - Math.PI / 2; const r = i % 2 ? 3.0 : 7.2;
        const px = Math.cos(a) * r, py = Math.sin(a) * r;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath();
    } else { // sagrado: sol
      g.arc(0, 0, 3.2, 0, 7);
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        g.moveTo(Math.cos(a) * 4.9, Math.sin(a) * 4.9); g.lineTo(Math.cos(a) * 7.6, Math.sin(a) * 7.6);
      }
    }
  }
  function drawGlyph(g, tema, x, y, scale, fill, glow) {
    g.save(); g.translate(x, y); g.scale(scale, scale);
    if (glow) { g.shadowColor = glow; g.shadowBlur = 9; }
    glyphPath(g, tema);
    g.fillStyle = fill;
    if (tema === 'gelo' || tema === 'sagrado') { g.lineWidth = 1.9; g.strokeStyle = fill; g.stroke(); g.fill(); }
    else g.fill();
    g.restore();
  }

  // ---- Sprites dos nodes (porte do mockup v3.1, com cache) ----
  function makeSprite(size, fn) {
    const c = makeCanvas(size, size);
    if (!c) return null;
    const g = c.getContext && c.getContext('2d');
    if (!g) return null;
    fn(g);
    return c;
  }
  function gemBody(g, cx, cy, r, pal) {
    const body = g.createRadialGradient(cx - r * 0.36, cy - r * 0.42, r * 0.08, cx, cy, r);
    body.addColorStop(0, '#fff8e0'); body.addColorStop(.22, pal.light);
    body.addColorStop(.58, pal.main); body.addColorStop(1, pal.dark);
    g.fillStyle = body; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
    const core = g.createRadialGradient(cx - r * 0.3, cy - r * 0.36, 0, cx - r * 0.3, cy - r * 0.36, r * 0.42);
    core.addColorStop(0, 'rgba(255,255,255,0.95)'); core.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = core; g.beginPath(); g.arc(cx - r * 0.3, cy - r * 0.36, r * 0.42, 0, 7); g.fill();
    const sh = g.createRadialGradient(cx, cy + r * 0.8, r * 0.1, cx, cy + r * 0.8, r * 1.05);
    sh.addColorStop(0, 'rgba(0,0,0,0.30)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sh; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
    g.save(); g.translate(cx - r * 0.36, cy - r * 0.48); g.rotate(-0.5);
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.beginPath(); g.ellipse(0, 0, r * 0.22, r * 0.11, 0, 0, 7); g.fill(); g.restore();
  }
  function gemSprite(pal, mode) {
    return makeSprite(72, (g) => {
      const cx = 36, cy = 36;
      if (mode === 'alloc') {
        const h = g.createRadialGradient(cx, cy, 4, cx, cy, 35);
        h.addColorStop(0, 'rgba(244,214,124,0.55)'); h.addColorStop(1, 'rgba(244,214,124,0)');
        g.fillStyle = h; g.fillRect(0, 0, 72, 72);
      }
      g.save(); g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 5; g.shadowOffsetY = 2;
      const rim = g.createLinearGradient(0, 16, 0, 56);
      rim.addColorStop(0, '#4a3a1c'); rim.addColorStop(.5, '#2a2010'); rim.addColorStop(1, '#120d05');
      g.fillStyle = rim; g.beginPath(); g.arc(cx, cy, 19.5, 0, 7); g.fill(); g.restore();
      g.beginPath(); g.arc(cx, cy, 19.5, 0, 7);
      g.strokeStyle = mode === 'disp' ? 'rgba(244,214,124,0.95)' : 'rgba(220,185,100,0.4)';
      g.lineWidth = mode === 'disp' ? 2 : 1.2; g.stroke();
      gemBody(g, cx, cy, 16.5, pal);
    });
  }
  const _gemCache = {};
  function gemFor(tema, mode) {
    const key = (tema || 'neutro') + '|' + mode;
    if (_gemCache[key]) return _gemCache[key];
    let pal;
    if (mode === 'alloc') pal = GOLD_PALETTE;
    else if (tema && THEME_PALETTES[tema]) {
      const P = THEME_PALETTES[tema];
      pal = mode === 'dim'
        ? { light: mix(P.main, '#4a463c', 0.38), main: mix(P.main, '#23211c', 0.62), dark: mix(P.dark, '#0c0a06', 0.40) }
        : P;
    } else if (mode === 'dim') pal = { light: mix('#b3a67f', '#23211c', 0.5), main: mix('#6f6248', '#1b1811', 0.5), dark: '#171208' };
    else pal = { light: '#b3a67f', main: '#6f6248', dark: '#2e2716' };
    const spr = gemSprite(pal, mode);
    if (spr) _gemCache[key] = spr;
    return spr;
  }
  function notableSprite(tema, alloc) {
    return makeSprite(110, (g) => {
      const cx = 55, cy = 55, P = THEME_PALETTES[tema] || GOLD_PALETTE;
      if (alloc) {
        const h = g.createRadialGradient(cx, cy, 6, cx, cy, 54);
        h.addColorStop(0, 'rgba(244,214,124,0.5)'); h.addColorStop(1, 'rgba(244,214,124,0)');
        g.fillStyle = h; g.fillRect(0, 0, 110, 110);
      }
      g.save(); g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 6; g.shadowOffsetY = 2;
      const ring = g.createLinearGradient(0, 20, 0, 90);
      ring.addColorStop(0, '#a37f1c'); ring.addColorStop(.5, '#5e4a10'); ring.addColorStop(1, '#a37f1c');
      g.strokeStyle = ring; g.lineWidth = 6;
      g.beginPath(); g.arc(cx, cy, 33, 0, 7); g.stroke(); g.restore();
      for (let i = 0; i < 12; i++) {
        const an = i * Math.PI / 6;
        g.beginPath(); g.arc(cx + Math.cos(an) * 40, cy + Math.sin(an) * 40, 3.1, 0, 7);
        g.fillStyle = alloc ? '#f0d47a' : '#8a6d2f'; g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 0.8; g.stroke();
      }
      g.beginPath(); g.arc(cx, cy, 28.5, 0, 7);
      g.strokeStyle = 'rgba(240,212,122,0.5)'; g.lineWidth = 1.2; g.stroke();
      const disc = g.createRadialGradient(cx - 8, cy - 10, 3, cx, cy, 27);
      disc.addColorStop(0, mix(P.dark, '#000000', 0.15)); disc.addColorStop(.6, '#12100a'); disc.addColorStop(1, '#070503');
      g.fillStyle = disc; g.beginPath(); g.arc(cx, cy, 27, 0, 7); g.fill();
      drawGlyph(g, tema, cx, cy, 1.45, alloc ? '#ffe9a8' : P.light, P.main);
      g.beginPath(); g.arc(cx, cy, 2.1, 0, 7); g.fillStyle = alloc ? '#fff3c0' : '#c9a227'; g.fill();
    });
  }
  const _notCache = {};
  function notableFor(tema, alloc) {
    const key = tema + '|' + (alloc ? 'a' : 'n');
    if (!_notCache[key]) { const s = notableSprite(tema, alloc); if (s) _notCache[key] = s; }
    return _notCache[key] || null;
  }
  function keystoneSprite(tema, alloc) {
    return makeSprite(180, (g) => {
      const cx = 90, cy = 90, P = THEME_PALETTES[tema] || GOLD_PALETTE;
      const h = g.createRadialGradient(cx, cy, 10, cx, cy, 89);
      if (alloc) { h.addColorStop(0, 'rgba(244,214,124,0.55)'); h.addColorStop(1, 'rgba(244,214,124,0)'); }
      else { h.addColorStop(0, rgba(P.main, 0.30)); h.addColorStop(1, rgba(P.main, 0)); }
      g.fillStyle = h; g.fillRect(0, 0, 180, 180);
      g.save(); g.shadowColor = 'rgba(0,0,0,0.65)'; g.shadowBlur = 8; g.shadowOffsetY = 3;
      const ring = g.createLinearGradient(0, 8, 0, 172);
      if (alloc) { ring.addColorStop(0, '#f0d47a'); ring.addColorStop(.5, '#a37f1c'); ring.addColorStop(1, '#f0d47a'); }
      else { ring.addColorStop(0, '#a37f1c'); ring.addColorStop(.5, '#5e4a10'); ring.addColorStop(1, '#a37f1c'); }
      g.strokeStyle = ring; g.lineWidth = 11;
      g.beginPath(); g.arc(cx, cy, 79, 0, 7); g.stroke(); g.restore();
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
      for (let i = 0; i < 60; i++) {
        const an = i * Math.PI / 30;
        g.beginPath();
        g.moveTo(cx + Math.cos(an) * 74.5, cy + Math.sin(an) * 74.5);
        g.lineTo(cx + Math.cos(an) * 83.5, cy + Math.sin(an) * 83.5);
        g.stroke();
      }
      for (let i = 0; i < 16; i++) {
        const an = i * Math.PI / 8;
        g.beginPath(); g.arc(cx + Math.cos(an) * 68, cy + Math.sin(an) * 68, 2.7, 0, 7);
        g.fillStyle = alloc ? '#fff3c0' : '#d8b95e'; g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 0.8; g.stroke();
      }
      g.beginPath(); g.arc(cx, cy, 62, 0, 7);
      g.strokeStyle = 'rgba(255,243,192,0.8)'; g.lineWidth = 2.4; g.stroke();
      g.beginPath(); g.arc(cx, cy, 59, 0, 7);
      g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 2; g.stroke();
      const disc = g.createRadialGradient(cx - 14, cy - 18, 6, cx, cy, 57);
      disc.addColorStop(0, P.light); disc.addColorStop(.38, P.main);
      disc.addColorStop(.72, P.dark); disc.addColorStop(1, '#0a0503');
      g.fillStyle = disc; g.beginPath(); g.arc(cx, cy, 57, 0, 7); g.fill();
      const gl = g.createLinearGradient(0, cy - 27, 0, cy + 27);
      gl.addColorStop(0, '#fff6da'); gl.addColorStop(.5, P.light); gl.addColorStop(1, P.main);
      drawGlyph(g, tema, cx, cy, 3.15, gl, P.main);
      for (let i = 0; i < 6; i++) {
        const an = i * Math.PI / 3 + 0.26;
        g.beginPath(); g.arc(cx + Math.cos(an) * 79, cy + Math.sin(an) * 79, 2.4, 0, 7);
        g.fillStyle = '#fff3c0'; g.fill(); g.strokeStyle = '#5e4a10'; g.lineWidth = 0.8; g.stroke();
      }
    });
  }
  const _ksCache = {};
  function keystoneFor(tema, alloc) {
    const key = tema + '|' + (alloc ? 'a' : 'n');
    if (!_ksCache[key]) { const s = keystoneSprite(tema, alloc); if (s) _ksCache[key] = s; }
    return _ksCache[key] || null;
  }
  function inicioSprite(tema, alloc) {
    return makeSprite(84, (g) => {
      const cx = 42, cy = 42, P = THEME_PALETTES[tema] || GOLD_PALETTE;
      if (alloc) {
        const h = g.createRadialGradient(cx, cy, 4, cx, cy, 41);
        h.addColorStop(0, 'rgba(244,214,124,0.5)'); h.addColorStop(1, 'rgba(244,214,124,0)');
        g.fillStyle = h; g.fillRect(0, 0, 84, 84);
      }
      g.save(); g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 5; g.shadowOffsetY = 2;
      const ring = g.createLinearGradient(0, 12, 0, 72);
      ring.addColorStop(0, '#c9a227'); ring.addColorStop(.5, '#6b5514'); ring.addColorStop(1, '#c9a227');
      g.strokeStyle = ring; g.lineWidth = 5.5;
      g.beginPath(); g.arc(cx, cy, 29, 0, 7); g.stroke(); g.restore();
      const disc = g.createRadialGradient(cx, cy, 2, cx, cy, 25);
      disc.addColorStop(0, '#171208'); disc.addColorStop(1, '#070503');
      g.fillStyle = disc; g.beginPath(); g.arc(cx, cy, 25, 0, 7); g.fill();
      gemBody(g, cx, cy, 16.5, P);
    });
  }
  const _iniCache = {};
  function inicioFor(tema, alloc) {
    const key = tema + '|' + (alloc ? 'a' : 'n');
    if (!_iniCache[key]) { const s = inicioSprite(tema, alloc); if (s) _iniCache[key] = s; }
    return _iniCache[key] || null;
  }
  let _hubSprite = null;
  function hubSprite() {
    if (_hubSprite) return _hubSprite;
    const s = makeSprite(150, (g) => {
      const cx = 75, cy = 75;
      const h = g.createRadialGradient(cx, cy, 8, cx, cy, 74);
      h.addColorStop(0, 'rgba(244,214,124,0.5)'); h.addColorStop(1, 'rgba(244,214,124,0)');
      g.fillStyle = h; g.fillRect(0, 0, 150, 150);
      for (let i = 0; i < 18; i++) {
        const an = i * Math.PI / 9;
        g.beginPath(); g.arc(cx + Math.cos(an) * 63, cy + Math.sin(an) * 63, 3, 0, 7);
        g.fillStyle = '#d8b95e'; g.fill(); g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 0.8; g.stroke();
      }
      g.save(); g.shadowColor = 'rgba(0,0,0,0.65)'; g.shadowBlur = 7; g.shadowOffsetY = 3;
      const ring = g.createLinearGradient(0, 16, 0, 134);
      ring.addColorStop(0, '#f0d47a'); ring.addColorStop(.5, '#8a6d1f'); ring.addColorStop(1, '#f0d47a');
      g.strokeStyle = ring; g.lineWidth = 9;
      g.beginPath(); g.arc(cx, cy, 56, 0, 7); g.stroke(); g.restore();
      const disc = g.createRadialGradient(cx, cy, 4, cx, cy, 50);
      disc.addColorStop(0, '#16424a'); disc.addColorStop(.6, '#0d272d'); disc.addColorStop(1, '#060f12');
      g.fillStyle = disc; g.beginPath(); g.arc(cx, cy, 50, 0, 7); g.fill();
      g.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const a0 = i * 2.1 + 0.4;
        g.beginPath(); g.arc(cx, cy, 31, a0, a0 + 1.85);
        g.strokeStyle = '#2b7f88'; g.lineWidth = 6.5; g.stroke();
        g.beginPath(); g.arc(cx, cy, 31, a0, a0 + 1.85);
        g.strokeStyle = 'rgba(120,220,230,0.55)'; g.lineWidth = 2.2; g.stroke();
      }
      const gem = g.createRadialGradient(cx - 4, cy - 5, 1, cx, cy, 11);
      gem.addColorStop(0, '#fffbe8'); gem.addColorStop(.4, '#f4d67c'); gem.addColorStop(1, '#8a6414');
      g.fillStyle = gem; g.beginPath(); g.arc(cx, cy, 10.5, 0, 7); g.fill();
      g.strokeStyle = '#fff3c0'; g.lineWidth = 1.2; g.stroke();
    });
    if (s) _hubSprite = s;
    return s;
  }
  // Domínio (mastery): família do notável, mas com 8 pinos em losango e o
  // disco em gradiente do tema (o notável tem 12 pinos redondos e disco
  // escuro) — peça nova na mesma linguagem do mockup.
  function masterySprite(tema, alloc) {
    return makeSprite(110, (g) => {
      const cx = 55, cy = 55, P = THEME_PALETTES[tema] || GOLD_PALETTE;
      if (alloc) {
        const h = g.createRadialGradient(cx, cy, 6, cx, cy, 54);
        h.addColorStop(0, 'rgba(244,214,124,0.5)'); h.addColorStop(1, 'rgba(244,214,124,0)');
        g.fillStyle = h; g.fillRect(0, 0, 110, 110);
      }
      g.save(); g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 6; g.shadowOffsetY = 2;
      const ring = g.createLinearGradient(0, 20, 0, 90);
      ring.addColorStop(0, '#a37f1c'); ring.addColorStop(.5, '#5e4a10'); ring.addColorStop(1, '#a37f1c');
      g.strokeStyle = ring; g.lineWidth = 5.5;
      g.beginPath(); g.arc(cx, cy, 33, 0, 7); g.stroke(); g.restore();
      for (let i = 0; i < 8; i++) {
        const an = i * Math.PI / 4, px = cx + Math.cos(an) * 41, py = cy + Math.sin(an) * 41;
        g.save(); g.translate(px, py); g.rotate(an + Math.PI / 4);
        g.fillStyle = alloc ? '#f0d47a' : '#8a6d2f';
        g.fillRect(-3.4, -3.4, 6.8, 6.8);
        g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 0.8; g.strokeRect(-3.4, -3.4, 6.8, 6.8);
        g.restore();
      }
      const disc = g.createRadialGradient(cx - 8, cy - 10, 3, cx, cy, 28);
      disc.addColorStop(0, P.light); disc.addColorStop(.45, P.main); disc.addColorStop(1, P.dark);
      g.fillStyle = disc; g.beginPath(); g.arc(cx, cy, 28, 0, 7); g.fill();
      g.beginPath(); g.arc(cx, cy, 28.5, 0, 7);
      g.strokeStyle = 'rgba(240,212,122,0.55)'; g.lineWidth = 1.2; g.stroke();
      drawGlyph(g, tema, cx, cy, 1.7, alloc ? '#fff6da' : '#12100a', null);
    });
  }
  const _masCache = {};
  function masteryFor(tema, alloc) {
    const key = tema + '|' + (alloc ? 'a' : 'n');
    if (!_masCache[key]) { const s = masterySprite(tema, alloc); if (s) _masCache[key] = s; }
    return _masCache[key] || null;
  }
  // Encaixe de joia: soquete vazio (anel + cavidade escura); alocado, a
  // cavidade ganha a gema dourada assentada.
  function jewelSprite(alloc) {
    return makeSprite(84, (g) => {
      const cx = 42, cy = 42;
      if (alloc) {
        const h = g.createRadialGradient(cx, cy, 4, cx, cy, 41);
        h.addColorStop(0, 'rgba(244,214,124,0.5)'); h.addColorStop(1, 'rgba(244,214,124,0)');
        g.fillStyle = h; g.fillRect(0, 0, 84, 84);
      }
      g.save(); g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 5; g.shadowOffsetY = 2;
      const ring = g.createLinearGradient(0, 10, 0, 74);
      ring.addColorStop(0, '#8a6d2f'); ring.addColorStop(.5, '#4a3a1c'); ring.addColorStop(1, '#8a6d2f');
      g.strokeStyle = ring; g.lineWidth = 5;
      g.beginPath(); g.arc(cx, cy, 30, 0, 7); g.stroke(); g.restore();
      const sock = g.createRadialGradient(cx, cy, 2, cx, cy, 26);
      sock.addColorStop(0, '#050403'); sock.addColorStop(.8, '#0d0b06'); sock.addColorStop(1, '#171208');
      g.fillStyle = sock; g.beginPath(); g.arc(cx, cy, 26, 0, 7); g.fill();
      for (let i = 0; i < 4; i++) {
        const an = i * Math.PI / 2 + Math.PI / 4;
        g.beginPath();
        g.moveTo(cx + Math.cos(an) * 21, cy + Math.sin(an) * 21);
        g.lineTo(cx + Math.cos(an) * 27, cy + Math.sin(an) * 27);
        g.strokeStyle = 'rgba(216,185,94,0.6)'; g.lineWidth = 2.4; g.stroke();
      }
      if (alloc) gemBody(g, cx, cy, 15, GOLD_PALETTE);
      else {
        g.beginPath(); g.arc(cx, cy, 3, 0, 7);
        g.fillStyle = 'rgba(201,162,39,0.35)'; g.fill();
      }
    });
  }
  const _jewCache = {};
  function jewelFor(alloc) {
    const key = alloc ? 'a' : 'n';
    if (!_jewCache[key]) { const s = jewelSprite(alloc); if (s) _jewCache[key] = s; }
    return _jewCache[key] || null;
  }

  // Sprite de um node: { img, size } (size = lado nativo do canvas) ou
  // null fora do navegador. state: 'alloc' | 'disp' | 'dim' | 'normal'
  // ('disp'/'dim' só têm efeito nas gemas pequenas, como no mockup).
  function spriteForNode(kind, theme, state) {
    const tema = theme && THEME_PALETTES[theme] ? theme : 'neutro';
    const alloc = state === 'alloc';
    let img = null, size = 0;
    if (kind === 'hub') { img = hubSprite(); size = 150; }
    else if (kind === 'keystone') { img = keystoneFor(tema, alloc); size = 180; }
    else if (kind === 'notable') { img = notableFor(tema, alloc); size = 110; }
    else if (kind === 'mastery') { img = masteryFor(tema, alloc); size = 110; }
    else if (kind === 'start') { img = inicioFor(tema, alloc); size = 84; }
    else if (kind === 'jewel') { img = jewelFor(alloc); size = 84; }
    else { img = gemFor(theme, alloc ? 'alloc' : state === 'disp' ? 'disp' : 'dim'); size = 72; }
    return img ? { img, size } : null;
  }

  // ---- Fundo pintado: ilustrações temáticas gigantes (porte do mockup) ----
  function artPiece(tema, rng) {
    const c = makeCanvas(240, 240);
    if (!c) return null;
    const g = c.getContext && c.getContext('2d');
    if (!g) return null;
    const cx = 120, cy = 120;
    const rr = (a, b) => a + rng() * (b - a);
    if (tema === 'fogo') {
      const cols = ['#ff7a3c', '#ff5a3c', '#ffb37a', '#c33d14', '#ff8a50'];
      const tongues = [[-52, -58, 0], [-18, -30, 14], [16, -24, 44], [44, -6, 60], [-44, 6, -58]];
      tongues.forEach((t, i) => {
        g.beginPath(); g.moveTo(cx + t[0], cy + 80);
        g.bezierCurveTo(cx + t[0] - 15, cy + 18, cx + t[1] - 12, cy + t[1] * 0.4, cx + t[2], cy + t[1] - 30);
        g.bezierCurveTo(cx + t[1] + 18, cy + t[1] * 0.35, cx + t[0] + 17, cy + 26, cx + t[0] + 8, cy + 80);
        g.closePath(); g.fillStyle = cols[i % 5]; g.fill();
      });
      g.beginPath(); g.ellipse(cx, cy + 76, 64, 20, 0, 0, 7); g.fillStyle = '#c33d14'; g.fill();
    } else if (tema === 'gelo') {
      g.strokeStyle = '#7cc4ff'; g.lineCap = 'round';
      for (let r = 26; r <= 96; r += 23) { g.beginPath(); g.arc(cx, cy, r, Math.PI * 0.15, Math.PI * 1.55); g.lineWidth = 13; g.stroke(); }
      drawGlyph(g, 'gelo', cx, cy, 3.6, '#bfe2ff', null);
    } else if (tema === 'veneno') {
      g.strokeStyle = '#69c24a'; g.lineCap = 'round';
      function branch(x, y, ang, len, w, depth) {
        if (depth === 0 || len < 8) return;
        const nx = x + Math.cos(ang) * len, ny = y + Math.sin(ang) * len;
        g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.lineWidth = w; g.stroke();
        branch(nx, ny, ang - 0.42, len * 0.74, w * 0.68, depth - 1);
        branch(nx, ny, ang + 0.38, len * 0.74, w * 0.68, depth - 1);
        if (rng() < 0.5) branch(nx, ny, ang + rr(-0.15, 0.15), len * 0.6, w * 0.6, depth - 1);
      }
      branch(cx, cy + 106, -Math.PI / 2, 62, 13, 5);
      branch(cx - 38, cy + 106, -Math.PI / 2 - 0.24, 48, 10, 4);
      branch(cx + 38, cy + 106, -Math.PI / 2 + 0.24, 48, 10, 4);
    } else if (tema === 'sombra') {
      drawGlyph(g, 'sombra', cx, cy, 11, '#c9a6ff', null);
      g.beginPath(); g.arc(cx, cy, 88, 0, 7); g.strokeStyle = '#9a5cff'; g.lineWidth = 5; g.stroke();
      for (let i = 0; i < 26; i++) {
        const an = rr(0, 7), r2 = rr(30, 100);
        g.beginPath(); g.arc(cx + Math.cos(an) * r2, cy + Math.sin(an) * r2, rr(1.5, 3.2), 0, 7);
        g.fillStyle = '#d3b3ff'; g.fill();
      }
    } else if (tema === 'sagrado') {
      g.strokeStyle = '#ffd977'; g.lineCap = 'round';
      g.beginPath(); g.arc(cx, cy, 88, 0, 7); g.lineWidth = 10; g.stroke();
      g.beginPath(); g.arc(cx, cy, 62, 0, 7); g.lineWidth = 4; g.stroke();
      for (let i = 0; i < 12; i++) {
        const an = i * Math.PI / 6;
        g.save(); g.translate(cx + Math.cos(an) * 88, cy + Math.sin(an) * 88); g.rotate(an);
        g.fillStyle = '#ffd977'; g.fillRect(-13, -7, 26, 14); g.restore();
      }
      drawGlyph(g, 'sagrado', cx, cy, 4.6, '#fff3c4', null);
    } else { // fisico: asas
      g.strokeStyle = '#e09a4e'; g.lineCap = 'round';
      [-1, 1].forEach(s => {
        for (let i = 0; i < 6; i++) {
          const t = i / 5;
          g.beginPath();
          g.moveTo(cx + s * 8, cy + 52 - t * 30);
          g.quadraticCurveTo(cx + s * (52 + t * 38), cy + 30 - t * 66, cx + s * (96 - t * 22), cy - 58 + t * 44);
          g.lineWidth = 11 - t * 5; g.stroke();
        }
      });
      drawGlyph(g, 'fisico', cx, cy + 6, 3.6, '#ffd2a0', null);
    }
    return c;
  }

  // O fundo da tela v3.1: UMA arte estática pintada em espaço de mundo
  // pelo mesmo pintor do mockup (base noturna, tapeçaria, washes dos
  // clusters, nebulosa, brasas, emblemas gigantes quase invisíveis,
  // estrelas, grão e vinheta cozida). Os nodes programados são desenhados
  // DEPOIS, sobre esta arte. opts:
  //   world {minX,minY,maxX,maxY}  retângulo do mundo coberto pela arte
  //   pxPerUnit                    resolução da pintura (def. 0.15)
  //   center {x,y}                 centro da tapeçaria/brilho (o hub)
  //   rings [r1, r2]               raios dos anéis da tapeçaria (mundo)
  //   washes [{x,y,theme,r,strength}]  brilhos de cor dos clusters
  //   emblems [{x,y,theme,size}]   ilustrações gigantes (tamanho em mundo)
  //   emberBox {minX,maxX,minY,maxY}   região das brasas difusas (mundo)
  //   seed                         semente do RNG (arte determinística)
  // Devolve { canvas, minX, minY, maxX, maxY, pxPerUnit } ou null.
  function paintBackground(opts) {
    if (!opts || !opts.world) return null;
    const world = opts.world;
    let ppu = typeof opts.pxPerUnit === 'number' && opts.pxPerUnit > 0 ? opts.pxPerUnit : 0.15;
    let W = Math.max(2, Math.round((world.maxX - world.minX) * ppu));
    let H = Math.max(2, Math.round((world.maxY - world.minY) * ppu));
    if (W > 4096 || H > 4096) {
      ppu *= Math.min(4096 / W, 4096 / H);
      W = Math.max(2, Math.round((world.maxX - world.minX) * ppu));
      H = Math.max(2, Math.round((world.maxY - world.minY) * ppu));
    }
    const art = makeCanvas(W, H);
    if (!art) return null;
    const a = art.getContext && art.getContext('2d');
    if (!a) return null;
    const rng = makeRng(typeof opts.seed === 'number' ? opts.seed : 20261228);
    const rr = (x, y) => x + rng() * (y - x);
    const pick = arr => arr[Math.floor(rng() * arr.length)];
    const AX = x => (x - world.minX) * ppu, AY = y => (y - world.minY) * ppu;
    const center = opts.center || { x: (world.minX + world.maxX) / 2, y: (world.minY + world.maxY) / 2 };
    const ccx = AX(center.x), ccy = AY(center.y);

    // base: noite profunda azulada
    const base = a.createRadialGradient(ccx, ccy - H * 0.02, H * 0.06, ccx, ccy, W * 0.58);
    base.addColorStop(0, '#080e1e'); base.addColorStop(.45, '#05080f');
    base.addColorStop(.78, '#04060f'); base.addColorStop(1, '#020308');
    a.fillStyle = base; a.fillRect(0, 0, W, H);

    // estrutura de tapeçaria quase invisível: anéis + raios
    const rings = opts.rings || [];
    a.strokeStyle = 'rgba(201,162,39,0.05)'; a.lineWidth = Math.max(1.5, ppu * 14);
    for (const r of rings) { a.beginPath(); a.arc(ccx, ccy, r * ppu, 0, 7); a.stroke(); }
    if (rings.length) {
      const rOut = rings[rings.length - 1];
      a.strokeStyle = 'rgba(201,162,39,0.028)'; a.lineWidth = Math.max(1, ppu * 10);
      for (let i = 0; i < 12; i++) {
        const an = i * Math.PI / 6;
        a.beginPath();
        a.moveTo(ccx + Math.cos(an) * rOut * 0.10 * ppu, ccy + Math.sin(an) * rOut * 0.10 * ppu);
        a.lineTo(ccx + Math.cos(an) * rOut * 1.14 * ppu, ccy + Math.sin(an) * rOut * 1.14 * ppu);
        a.stroke();
      }
    }

    a.globalCompositeOperation = 'lighter';
    // washes de cor dos clusters, pintados no fundo (não nos nodes)
    for (const w of opts.washes || []) {
      const P = THEME_PALETTES[w.theme];
      if (!P) continue;
      const R = w.r * ppu, strength = typeof w.strength === 'number' ? w.strength : 1;
      const gr = a.createRadialGradient(AX(w.x), AY(w.y), 0, AX(w.x), AY(w.y), R);
      gr.addColorStop(0, rgba(P.main, 0.08 * strength)); gr.addColorStop(.55, rgba(P.main, 0.026 * strength)); gr.addColorStop(1, rgba(P.main, 0));
      a.fillStyle = gr; a.fillRect(AX(w.x) - R, AY(w.y) - R, R * 2, R * 2);
    }
    // nebulosa: nuvens de cor sobrepostas
    const cloudCols = ['rgba(38,52,110,', 'rgba(16,70,80,', 'rgba(24,44,92,', 'rgba(20,32,74,', 'rgba(64,32,96,'];
    for (let i = 0; i < 52; i++) {
      const x = rr(0, W), y = rr(0, H), r = rr(W * 0.07, W * 0.24), col = pick(cloudCols);
      const gr = a.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, col + rr(0.022, 0.055).toFixed(3) + ')'); gr.addColorStop(1, col + '0)');
      a.fillStyle = gr; a.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // brasa difusa no quadrante do fogo
    if (opts.emberBox) {
      const eb = opts.emberBox;
      for (let i = 0; i < 10; i++) {
        const x = AX(rr(eb.minX, eb.maxX)), y = AY(rr(eb.minY, eb.maxY)), r = rr(W * 0.05, W * 0.14);
        const gr = a.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(150,58,20,' + rr(0.05, 0.11).toFixed(3) + ')'); gr.addColorStop(1, 'rgba(150,58,20,0)');
        a.fillStyle = gr; a.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
    // calor dourado no centro
    const glowR = W * 0.25;
    const wg = a.createRadialGradient(ccx, ccy, 0, ccx, ccy, glowR);
    wg.addColorStop(0, 'rgba(201,162,39,0.13)'); wg.addColorStop(.6, 'rgba(201,162,39,0.04)'); wg.addColorStop(1, 'rgba(201,162,39,0)');
    a.fillStyle = wg; a.fillRect(ccx - glowR, ccy - glowR, glowR * 2, glowR * 2);
    a.globalCompositeOperation = 'source-over';

    // ilustrações temáticas gigantes, quase invisíveis
    for (const e of opts.emblems || []) {
      const piece = artPiece(e.theme, rng);
      if (!piece) continue;
      const S = e.size * ppu;
      a.save(); a.globalAlpha = e.theme === 'sagrado' ? 0.055 : 0.085;
      a.translate(AX(e.x), AY(e.y)); a.rotate(rr(-0.4, 0.4));
      a.drawImage(piece, -S / 2, -S / 2, S, S);
      a.restore();
    }

    // poeira de estrelas
    const areaK = (W * H) / (2280 * 1216);
    const starCount = Math.round(1250 * areaK);
    for (let i = 0; i < starCount; i++) {
      const x = rr(0, W), y = rr(0, H);
      a.fillStyle = 'rgba(220,228,255,' + rr(0.05, 0.5).toFixed(3) + ')';
      a.beginPath(); a.arc(x, y, rr(0.5, 1.5), 0, 7); a.fill();
    }
    a.strokeStyle = 'rgba(230,236,255,0.5)'; a.lineWidth = 1;
    const crossCount = Math.round(26 * areaK);
    for (let i = 0; i < crossCount; i++) {
      const x = rr(0, W), y = rr(0, H), s = rr(4, 8);
      a.beginPath(); a.moveTo(x - s, y); a.lineTo(x + s, y); a.moveTo(x, y - s); a.lineTo(x, y + s); a.stroke();
    }
    // grão da pintura
    const grainCount = Math.min(16000, Math.round(8000 * areaK));
    for (let i = 0; i < grainCount; i++) {
      const x = rr(0, W), y = rr(0, H);
      a.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,' + rr(0.01, 0.04).toFixed(3) + ')'
        : 'rgba(0,0,0,' + rr(0.02, 0.06).toFixed(3) + ')';
      a.fillRect(x, y, 1.4, 1.4);
    }
    // vinheta cozida na arte
    const va = a.createRadialGradient(W / 2, H / 2, W * 0.27, W / 2, H / 2, W * 0.56);
    va.addColorStop(0, 'rgba(0,0,0,0)'); va.addColorStop(1, 'rgba(0,0,0,0.42)');
    a.fillStyle = va; a.fillRect(0, 0, W, H);

    return { canvas: art, minX: world.minX, minY: world.minY, maxX: world.maxX, maxY: world.maxY, pxPerUnit: ppu };
  }

  return Object.freeze({
    SECTORS, AUTHORED_NOTABLES, KIND_LABELS, RING,
    classifyNode, layoutPositions, displayName, formatModifiers,
    THEME_PALETTES, GOLD_PALETTE, CLASS_THEMES, SCREEN_KIND_LABELS,
    themeForSector, sectorMap, datasetLayout, edgeControlPoint,
    spriteForNode, paintBackground
  });
});
