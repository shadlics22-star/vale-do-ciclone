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
  const MINION_TYPES = Object.freeze(['minions', 'totems']);
  const FLAG_TYPES = Object.freeze(['cannotBeFrozen', 'cannotBeStunned', 'lifeLeech']);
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
    const allowed = new Set(['maxLife', 'maxMana', 'armor', 'evasion', 'damage', 'attributes', 'reservationEfficiency', 'reservedLife', 'reservedMana', 'minionLimits', 'flags', 'increased']);
    for (const key of Object.keys(input)) if (!allowed.has(key)) fail('Unknown modifier type: ' + key);
    const out = {};
    for (const key of ['maxLife', 'maxMana', 'armor', 'evasion', 'reservedLife', 'reservedMana']) {
      if (own(input, key)) out[key] = finiteModifier(ownValue(input, key), key);
    }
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
    nested('minionLimits', MINION_TYPES);
    nested('flags', FLAG_TYPES);
    if (own(input, 'increased')) {
      const source = ownValue(input, 'increased');
      if (!isRecord(source)) fail('increased modifiers must be an object');
      const target = {};
      for (const subkey of Object.keys(source)) {
        if (!['maxLife'].includes(subkey)) fail('Unknown increased modifier: ' + subkey);
        target[subkey] = finiteModifier(source[subkey], 'increased.' + subkey);
      }
      out.increased = target;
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
      damage: {}, damageIncreased: {}, damageMoreFactor: {}, attributes: {}, reservationEfficiency: {}, minionLimits: {}, flags: {}, increased: { maxLife: 0 } };
    for (const type of DAMAGE_TYPES) { sums.damage[type] = 0; sums.damageIncreased[type] = 0; sums.damageMoreFactor[type] = 1; }
    for (const type of ATTRIBUTE_TYPES) sums.attributes[type] = 0;
    for (const type of RESOURCES) sums.reservationEfficiency[type] = 0;
    for (const type of MINION_TYPES) sums.minionLimits[type] = 0;
    for (const type of FLAG_TYPES) sums.flags[type] = false;
    for (const id of Array.from(allocated).sort()) {
      const mods = data.byId.get(id).modifiers;
      for (const key of ['maxLife', 'maxMana', 'armor', 'evasion', 'reservedLife', 'reservedMana']) sums[key] = boundedAdd(sums[key], mods[key] || 0);
      sums.increased.maxLife = boundedAdd(sums.increased.maxLife, (mods.increased && mods.increased.maxLife) || 0);
      for (const type of DAMAGE_TYPES) {
        const damage = mods.damage || {};
        sums.damage[type] = boundedAdd(sums.damage[type], damage.flat && damage.flat[type] || 0);
        sums.damageIncreased[type] = boundedAdd(sums.damageIncreased[type], damage.increased && damage.increased[type] || 0);
        sums.damageMoreFactor[type] = boundedFactor(sums.damageMoreFactor[type], damage.more && damage.more[type] || 0);
      }
      for (const group of ['attributes', 'reservationEfficiency', 'minionLimits']) {
        for (const key of Object.keys(mods[group] || {})) sums[group][key] = boundedAdd(sums[group][key], mods[group][key]);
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
    for (const key of ATTRIBUTE_TYPES) attrs[key] = Math.max(0, safeBaseNumber(ownValue(attrsSrc, key)) + effects.attributes[key]);
    next.attributes = attrs;
    const resourcesSrc = record(ownValue(src, 'resources'));
    const resources = copyOwnData(resourcesSrc);
    for (const key of RESOURCES) {
      const poolSrc = record(ownValue(resourcesSrc, key));
      const pool = copyOwnData(poolSrc);
      const maxBonus = key === 'life' ? effects.maxLife : effects.maxMana;
      const increasedFactor = key === 'life' ? Math.max(0, 1 + effects.increased.maxLife) : 1;
      const max = Math.max(0, (safeBaseNumber(ownValue(poolSrc, 'max')) + maxBonus) * increasedFactor);
      pool.max = max;
      pool.current = clamp(safeBaseNumber(ownValue(poolSrc, 'current')), 0, max);
      resources[key] = pool;
    }
    next.resources = resources;
    const defenseSrc = record(ownValue(src, 'defense'));
    const defense = copyOwnData(defenseSrc);
    defense.armor = Math.max(0, safeBaseNumber(ownValue(defenseSrc, 'armor')) + effects.armor);
    defense.evasion = Math.max(0, safeBaseNumber(ownValue(defenseSrc, 'evasion')) + effects.evasion);
    next.defense = defense;
    const damageSrc = record(ownValue(src, 'damage'));
    const damage = copyOwnData(damageSrc);
    for (const key of DAMAGE_TYPES) {
      const flat = safeBaseNumber(ownValue(damageSrc, key)) + effects.damage[key];
      const increasedFactor = Math.max(0, 1 + effects.damageIncreased[key]);
      damage[key] = clamp(Math.max(0, flat) * increasedFactor * effects.damageMoreFactor[key], 0, MAX_EFFECT);
    }
    next.damage = damage;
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
    for (const key of MINION_TYPES) minionLimits[key] = Math.max(0, Math.floor(safeBaseNumber(ownValue(minionSrc, key)) + effects.minionLimits[key]));
    next.minionLimits = minionLimits;
    const flagsSrc = record(ownValue(src, 'flags'));
    const flags = copyOwnData(flagsSrc);
    for (const key of FLAG_TYPES) flags[key] = ownValue(flagsSrc, key) === true || effects.flags[key];
    next.flags = flags;
    return next;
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
    return createTree({
      rootId: 'hub',
      nodes: [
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
      ],
      connections: [
        ['hub', 'start-barbaro'], ['hub', 'start-feiticeira'], ['hub', 'start-paladino'],
        ['hub', 'start-espadachim'], ['hub', 'start-andarilho'], ['hub', 'start-necromante'],
        ['hub', 'start-errante'],
        ['start-barbaro', 'vigor'], ['vigor', 'steady-guard'], ['steady-guard', 'start-paladino'],
        ['start-feiticeira', 'arcane-reserve'], ['arcane-reserve', 'bonded-companions'], ['bonded-companions', 'start-necromante'],
        ['start-andarilho', 'quick-step'], ['quick-step', 'start-espadachim']
      ]
    });
  }

  return Object.freeze({
    DAMAGE_TYPES, ATTRIBUTE_TYPES, RESOURCES, MINION_TYPES, FLAG_TYPES,
    createTree, createDemoTree, createClassTree, getClassStart, listClassStarts,
    createState, grantPoints, allocateNode, removeNode,
    serializeSave, validateSave, aggregateEffects, applyPassiveEffects
  });
});
