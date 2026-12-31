'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const passive = require('../passive-systems.js');
const classes = require('../character-classes.js');

// Class starts on the shared passive tree (Fase 5, item A):
// - createTree accepts an optional startFor on nodes (at most one start per
//   class; the root can never be a start) and exposes the mapping through
//   getClassStart/listClassStarts. Trees without starts behave exactly as
//   before, and the demo tree stays the legacy tree.
// - createState(tree, { classId }) anchors the state on that class's start
//   node (the single free node; point accounting is unchanged). Allocation,
//   removal, effects and saves all validate against the class anchor.
// - Another class's start never serves as an anchor: a network that is not
//   connected to the character's own start is rejected, and a node that is
//   only reachable from a foreign start cannot be allocated.
// - Class states serialize as save version 2 (with classId); legacy states
//   keep serializing as version 1, byte for byte.

// Etapa 3 Parte A supersession: the old sector nodes (vigor, arcane-reserve,
// ...) no longer exist in the class tree — they live on in the demo tree.
// The first step of each class is now a REAL neighbour of its start in the
// dataset graph, computed here from the tree itself; the "foreign" node is
// the farthest node from the class's own start (deep in foreign territory
// by construction). The invariants under test are unchanged.
function neighborsOf(tree, nodeId) {
  const out = [];
  for (const [a, b] of tree.connections) {
    if (a === nodeId) out.push(b);
    if (b === nodeId) out.push(a);
  }
  return out.sort();
}
function firstStep(tree, startId) {
  return neighborsOf(tree, startId).find(id => id !== 'hub');
}
function farthestNode(tree, fromId) {
  const dist = new Map([[fromId, 0]]);
  const queue = [fromId];
  while (queue.length) {
    const current = queue.shift();
    for (const next of neighborsOf(tree, current)) {
      if (!dist.has(next)) { dist.set(next, dist.get(current) + 1); queue.push(next); }
    }
  }
  let best = fromId, bestD = -1;
  for (const [id, d] of dist) if (d > bestD) { bestD = d; best = id; }
  return best;
}

test('class tree exposes one start per registered class, matching the class registry', () => {
  const tree = passive.createClassTree();
  assert.equal(tree.rootId, 'hub');
  const starts = passive.listClassStarts(tree);
  assert.deepEqual(Object.keys(starts).sort(), classes.listClasses().map(d => d.id).sort());
  for (const def of classes.listClasses()) {
    assert.equal(starts[def.id], def.startNodeId, def.id + ' start matches the registry startNodeId');
    assert.equal(passive.getClassStart(tree, def.id), def.startNodeId);
    const node = tree.nodes.find(n => n.id === def.startNodeId);
    assert.equal(node.startFor, def.id);
  }
  assert.equal(passive.getClassStart(tree, 'mago'), null);
  assert.equal(Object.isFrozen(starts), true);
});

test('demo and plain trees have no class starts and reject class states', () => {
  const demo = passive.createDemoTree();
  assert.deepEqual(passive.listClassStarts(demo), {});
  assert.equal(passive.getClassStart(demo, 'barbaro'), null);
  assert.throws(() => passive.createState(demo, { classId: 'barbaro' }), /Unknown class id: barbaro/);
  const tree = passive.createClassTree();
  assert.throws(() => passive.createState(tree, { classId: 'mago' }), /Unknown class id: mago/);
  assert.throws(() => passive.createState(tree, { classId: 42 }), /Unknown class id/);
});

test('tree construction rejects duplicate starts, a start on the root, and malformed startFor', () => {
  assert.throws(() => passive.createTree({
    rootId: 'root',
    nodes: [
      { id: 'root', modifiers: {} },
      { id: 'a', modifiers: {}, startFor: 'barbaro' },
      { id: 'b', modifiers: {}, startFor: 'barbaro' }
    ],
    connections: [['root', 'a'], ['root', 'b']]
  }), /Duplicate class start/);
  assert.throws(() => passive.createTree({
    rootId: 'root',
    nodes: [{ id: 'root', modifiers: {}, startFor: 'barbaro' }],
    connections: []
  }), /root node cannot be a class start/);
  assert.throws(() => passive.createTree({
    rootId: 'root',
    nodes: [{ id: 'root', modifiers: {} }, { id: 'a', modifiers: {}, startFor: 'bad\nid' }],
    connections: [['root', 'a']]
  }), /Invalid class start/);
  assert.throws(() => passive.createTree({
    rootId: 'root',
    nodes: [{ id: 'root', modifiers: {} }, { id: 'a', modifiers: {}, startFor: 7 }],
    connections: [['root', 'a']]
  }), /Invalid class start/);
});

test('each class starts alone on its own start node and allocates into its region', () => {
  const tree = passive.createClassTree();
  for (const def of classes.listClasses()) {
    const state = passive.createState(tree, { classId: def.id, startingPoints: 2 });
    assert.deepEqual(state.allocatedIds, [def.startNodeId], def.id + ' starts with only its start allocated');
    assert.equal(state.classId, def.id);
    assert.equal(state.unspentPoints, 2);
    assert.equal(state.totalPoints, 2, 'the start node is the single free node: accounting is unchanged');
    const step = firstStep(tree, def.startNodeId);
    const grown = passive.allocateNode(tree, state, step);
    assert.ok(grown.allocatedIds.includes(step));
    assert.equal(grown.unspentPoints, 1);
    assert.equal(grown.classId, def.id, 'classId survives allocation');
    const funded = passive.grantPoints(tree, grown, 1);
    assert.equal(funded.classId, def.id, 'classId survives grantPoints');
    assert.equal(funded.totalPoints, 3);
  }
});

test('a node reachable only from a foreign start cannot be allocated', () => {
  const tree = passive.createClassTree();
  for (const def of classes.listClasses()) {
    const state = passive.createState(tree, { classId: def.id, startingPoints: 3 });
    const foreign = farthestNode(tree, def.startNodeId);
    assert.throws(() => passive.allocateNode(tree, state, foreign),
      /connect to the allocated network/, def.id + ' cannot allocate through ' + foreign);
  }
});

test('a foreign start never anchors a state: forged networks fail closed', () => {
  const tree = passive.createClassTree();
  const forged = { allocatedIds: ['start-feiticeira'], unspentPoints: 0, totalPoints: 0, classId: 'barbaro' };
  assert.throws(() => passive.allocateNode(tree, forged, 'hub'), /class start node must always be allocated/);
  assert.throws(() => passive.aggregateEffects(tree, forged), /class start node must always be allocated/);
  const save = { version: 2, classId: 'barbaro', allocatedIds: ['start-feiticeira'], unspentPoints: 0, totalPoints: 0 };
  assert.equal(passive.validateSave(tree, save).valid, false);
  const hubOnly = { version: 2, classId: 'barbaro', allocatedIds: ['hub'], unspentPoints: 0, totalPoints: 0 };
  assert.equal(passive.validateSave(tree, hubOnly).valid, false, 'the hub does not anchor a class state either');
});

test('the own start cannot be removed; a visited foreign start is a normal node', () => {
  const tree = passive.createClassTree();
  let state = passive.createState(tree, { classId: 'barbaro', startingPoints: 2 });
  assert.throws(() => passive.removeNode(tree, state, 'start-barbaro'), /class start node cannot be removed/);
  state = passive.allocateNode(tree, state, 'hub');
  state = passive.allocateNode(tree, state, 'start-feiticeira');
  assert.deepEqual(state.allocatedIds, ['hub', 'start-barbaro', 'start-feiticeira']);
  assert.throws(() => passive.removeNode(tree, state, 'hub'), /disconnect/, 'hub cannot be removed while it holds the visited foreign start');
  const back = passive.removeNode(tree, state, 'start-feiticeira');
  assert.deepEqual(back.allocatedIds, ['hub', 'start-barbaro'], 'foreign start removes like any node when it disconnects nothing');
});

test('class save round-trip is version 2 and preserves allocations from the class start', () => {
  const tree = passive.createClassTree();
  const step1 = firstStep(tree, 'start-necromante');
  const step2 = neighborsOf(tree, step1).find(id => id !== 'start-necromante' && id !== 'hub');
  let state = passive.createState(tree, { classId: 'necromante', startingPoints: 2 });
  state = passive.allocateNode(tree, state, step1);
  state = passive.allocateNode(tree, state, step2);
  const save = passive.serializeSave(tree, state);
  assert.equal(save.version, 2);
  assert.equal(save.classId, 'necromante');
  assert.deepEqual(save.allocatedIds, [step1, step2, 'start-necromante'].sort());
  const result = passive.validateSave(tree, save);
  assert.equal(result.valid, true);
  assert.deepEqual(result.state, state);
  for (const bad of [
    { ...save, version: 1 },
    { ...save, classId: 'mago' },
    { ...save, classId: 42 },
    { ...save, allocatedIds: [step1, 'start-necromante'] },
    { ...save, unspentPoints: save.unspentPoints + 1 }
  ]) assert.equal(passive.validateSave(tree, bad).valid, false);
});

test('legacy states on the class tree keep the root rule, and class effects aggregate from the start network', () => {
  const tree = passive.createClassTree();
  const legacy = passive.createState(tree, { startingPoints: 1 });
  assert.deepEqual(legacy.allocatedIds, ['hub']);
  assert.ok(!('classId' in legacy));
  assert.equal(passive.serializeSave(tree, legacy).version, 1);
  const step = firstStep(tree, 'start-barbaro');
  const stepNode = tree.nodes.find(n => n.id === step);
  const barbaro = passive.allocateNode(tree,
    passive.createState(tree, { classId: 'barbaro', startingPoints: 1 }), step);
  const effects = passive.aggregateEffects(tree, barbaro);
  assert.equal(effects.maxLife, stepNode.modifiers.maxLife || 0);
  assert.equal(effects.attributes.strength, (stepNode.modifiers.attributes && stepNode.modifiers.attributes.strength) || 0);
  const applied = passive.applyPassiveEffects(
    { attributes: { strength: 16 }, resources: { life: { current: 10, max: 82 } } }, tree, barbaro);
  const flatLife = stepNode.modifiers.maxLife || 0;
  const incLife = (stepNode.modifiers.increased && stepNode.modifiers.increased.maxLife) || 0;
  assert.ok(Math.abs(applied.resources.life.max - (82 + flatLife) * (1 + incLife)) < 1e-9);
  assert.equal(applied.attributes.strength, 16 + effects.attributes.strength);
});

test('every node of the class tree is reachable from every class start', () => {
  const tree = passive.createClassTree();
  const allIds = tree.nodes.map(n => n.id).sort();
  for (const def of classes.listClasses()) {
    // Walk the whole graph by always allocating a frontier node; the walk can
    // only complete if the graph is connected to this class's start.
    let state = passive.createState(tree, { classId: def.id, startingPoints: allIds.length });
    const allocated = new Set(state.allocatedIds);
    let progressed = true;
    while (allocated.size < allIds.length && progressed) {
      progressed = false;
      for (const [a, b] of tree.connections) {
        for (const next of allocated.has(a) ? [b] : allocated.has(b) ? [a] : []) {
          if (!allocated.has(next)) {
            state = passive.allocateNode(tree, state, next);
            allocated.add(next);
            progressed = true;
          }
        }
      }
    }
    assert.deepEqual([...allocated].sort(), allIds, def.id + ' can reach the whole shared tree');
  }
});
