'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const passive = require('../passive-systems.js');
const classes = require('../character-classes.js');

// Etapa B (27/12/2026): the shared class tree at PoE scale.
// - Layer 1 is the authored core: the original 13 nodes (hub, seven class
//   starts, five sector nodes) with ids/effects/edges untouched, one
//   hand-written cluster per class region, the Errante's hybrid ring around
//   the hub, authored travel highways and four keystones with real
//   trade-offs (a strong gain AND a real cost, both inside the engine's
//   existing modifier vocabulary — negative values included).
// - Layer 2 is a deterministic generated expansion from the GEN_THEMES
//   parameter tables in passive-systems.js: variant rays per region plus
//   generated travel highways, past 1,200 allocatable nodes, every one of
//   them carrying a real effect.
// - Kind is encoded in the id (viagem-* travel, marco-* keystones,
//   *-maior-* generated notables); the counts below are the DEVLOG table.

const SECTORS = ['vigor', 'steady-guard', 'quick-step', 'arcane-reserve', 'bonded-companions'];
const KEYSTONES = ['marco-coracao-da-cratera', 'marco-pele-de-pedra', 'marco-danca-da-lamina', 'marco-pacto-dos-muitos'];
const AUTHORED_NOTABLES = [
  'pulso-da-montanha', 'coracao-da-forja', 'muralha-viva',
  'fonte-arcana', 'mente-tempestuosa', 'geada-profunda',
  'sentinela-da-alvorada', 'mao-da-justica', 'coracao-leal',
  'mestre-do-duelo', 'danca-das-laminas', 'olho-do-duelo',
  'filho-do-vento', 'coracao-da-mata', 'senhor-das-trilhas',
  'senhor-do-sepulcro', 'boca-do-caos', 'guardia-de-ossos',
  'centro-do-mundo'
];
const ORIGINAL_NODES = {
  hub: {},
  vigor: { maxLife: 12, attributes: { strength: 2 } },
  'steady-guard': { armor: 8, flags: { cannotBeStunned: true } },
  'quick-step': { evasion: 10, attributes: { dexterity: 2 } },
  'arcane-reserve': { maxMana: 8, reservationEfficiency: { mana: 3 } },
  'bonded-companions': { minionLimits: { minions: 1 } }
};
const ORIGINAL_EDGES = [
  ['hub', 'start-barbaro'], ['hub', 'start-feiticeira'], ['hub', 'start-paladino'],
  ['hub', 'start-espadachim'], ['hub', 'start-andarilho'], ['hub', 'start-necromante'],
  ['hub', 'start-errante'],
  ['start-barbaro', 'vigor'], ['vigor', 'steady-guard'], ['steady-guard', 'start-paladino'],
  ['start-feiticeira', 'arcane-reserve'], ['arcane-reserve', 'bonded-companions'], ['bonded-companions', 'start-necromante'],
  ['start-andarilho', 'quick-step'], ['quick-step', 'start-espadachim']
];

function neighborsOf(tree, nodeId) {
  const out = [];
  for (const [a, b] of tree.connections) {
    if (a === nodeId) out.push(b);
    if (b === nodeId) out.push(a);
  }
  return out;
}
function distancesFrom(tree, fromId) {
  const dist = new Map([[fromId, 0]]);
  const queue = [fromId];
  while (queue.length) {
    const current = queue.shift();
    for (const next of neighborsOf(tree, current)) {
      if (!dist.has(next)) { dist.set(next, dist.get(current) + 1); queue.push(next); }
    }
  }
  return dist;
}
function pathFrom(tree, fromId, toId) {
  const prev = new Map([[fromId, null]]);
  const queue = [fromId];
  while (queue.length) {
    const current = queue.shift();
    if (current === toId) break;
    for (const next of neighborsOf(tree, current)) {
      if (!prev.has(next)) { prev.set(next, current); queue.push(next); }
    }
  }
  assert.ok(prev.has(toId), toId + ' is reachable from ' + fromId);
  const path = [];
  for (let at = toId; at !== null; at = prev.get(at)) path.unshift(at);
  return path;
}
function allocatePath(tree, classId, ids) {
  let state = passive.createState(tree, { classId, startingPoints: ids.length + 1 });
  for (const id of ids) state = passive.allocateNode(tree, state, id);
  return state;
}
// Walks a modifiers object collecting its numeric leaves (and true flags).
function modifierLeaves(mods, out = { numbers: [], hasTrueFlag: false }) {
  for (const value of Object.values(mods)) {
    if (typeof value === 'number') out.numbers.push(value);
    else if (value === true) out.hasTrueFlag = true;
    else if (value && typeof value === 'object') modifierLeaves(value, out);
  }
  return out;
}
function kindOf(tree, node) {
  if (node.id === tree.rootId) return 'hub';
  if (node.startFor) return 'start';
  if (node.id.startsWith('viagem-')) return 'travel';
  if (KEYSTONES.includes(node.id)) return 'keystone';
  if (AUTHORED_NOTABLES.includes(node.id)) return 'notable';
  if (node.id.includes('-maior-')) return 'notable';
  if (SECTORS.includes(node.id)) return 'sector';
  return 'small';
}

test('the class tree is at PoE scale: 1,278 nodes, 1,270 of them allocatable with effects', () => {
  const tree = passive.createClassTree();
  assert.equal(tree.nodes.length, 1278);
  assert.equal(tree.connections.length, 1293);
  const counts = {};
  for (const node of tree.nodes) counts[kindOf(tree, node)] = (counts[kindOf(tree, node)] || 0) + 1;
  assert.deepEqual(counts, {
    hub: 1, start: 7, sector: 5, travel: 108,
    keystone: 4, notable: 55, small: 1098
  });
  const allocatable = tree.nodes.length - counts.hub - counts.start;
  assert.equal(allocatable, 1270);
  assert.ok(allocatable >= 1200, 'at least 1,200 allocatable nodes (owner direction: PoE scale)');
  // Authored core vs generated expansion, told apart by the id convention
  // (generated ids end in a numeric counter or carry the -maior- mark).
  const generated = tree.nodes.filter(n => /-\d+$/.test(n.id) || n.id.includes('-maior-')).length;
  assert.equal(generated, 1140, 'generated expansion: 1,056 ray nodes + 84 highway travel nodes');
  assert.equal(tree.nodes.length - generated, 138, 'authored core: 13 original + 125 hand-written');
});

test('every allocatable node carries a real, engine-supported effect; ids are unique kebab-case', () => {
  const tree = passive.createClassTree();
  const ids = tree.nodes.map(n => n.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  for (const node of tree.nodes) {
    assert.match(node.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, node.id + ' is PT-BR kebab-case');
    if (node.id === tree.rootId || node.startFor) {
      assert.deepEqual(node.modifiers, {}, node.id + ' is an entry point and stays effect-free');
      continue;
    }
    const leaves = modifierLeaves(node.modifiers);
    assert.ok(leaves.numbers.some(v => v !== 0) || leaves.hasTrueFlag,
      node.id + ' carries at least one real effect');
  }
  // The whole tree already passed createTree's own validation by existing;
  // aggregating over a full allocation proves every modifier resolves.
});

test('the original 13-node core is intact: same ids, same effects, same edges', () => {
  const tree = passive.createClassTree();
  const byId = new Map(tree.nodes.map(n => [n.id, n]));
  for (const [id, mods] of Object.entries(ORIGINAL_NODES)) {
    assert.deepEqual(byId.get(id).modifiers, mods, id + ' keeps its original modifiers');
  }
  for (const def of classes.listClasses()) {
    const start = byId.get(def.startNodeId);
    assert.equal(start.startFor, def.id);
    assert.deepEqual(start.modifiers, {});
  }
  const edgeSet = new Set(tree.connections.map(([a, b]) => [a, b].sort().join('|')));
  for (const [a, b] of ORIGINAL_EDGES) {
    assert.ok(edgeSet.has([a, b].sort().join('|')), 'original edge kept: ' + a + ' - ' + b);
  }
});

test('one connected component: every node is reachable from the hub and from every class start', () => {
  const tree = passive.createClassTree();
  assert.equal(distancesFrom(tree, 'hub').size, tree.nodes.length, 'hub reaches the whole tree');
  for (const def of classes.listClasses()) {
    assert.equal(distancesFrom(tree, def.startNodeId).size, tree.nodes.length,
      def.id + ' reaches the whole tree from its start');
  }
});

test('errante symmetry survives the expansion: starts at 2, original sectors at 3, hub is its only neighbour', () => {
  const tree = passive.createClassTree();
  assert.deepEqual(neighborsOf(tree, 'start-errante'), ['hub']);
  const dist = distancesFrom(tree, 'start-errante');
  for (const def of classes.listClasses()) {
    if (def.id === 'errante') continue;
    assert.equal(dist.get(def.startNodeId), 2, def.id + ' start stays two steps from the center');
  }
  for (const id of SECTORS) assert.equal(dist.get(id), 3, id + ' stays three steps from the center');
});

test('the four keystones each carry a real trade-off inside the current schema', () => {
  const tree = passive.createClassTree();
  const byId = new Map(tree.nodes.map(n => [n.id, n]));
  for (const id of KEYSTONES) {
    const leaves = modifierLeaves(byId.get(id).modifiers);
    assert.ok(leaves.numbers.some(v => v > 0), id + ' grants a strong gain');
    if (id !== 'marco-pacto-dos-muitos') {
      assert.ok(leaves.numbers.some(v => v < 0), id + ' charges a real cost');
    }
  }
  // The minion keystone pays in reserved mana instead of a negative leaf:
  // +1 minion while 20 mana stays reserved is the cost side of the bargain.
  const pact = byId.get('marco-pacto-dos-muitos').modifiers;
  assert.equal(pact.minionLimits.minions, 1);
  assert.equal(pact.reservedMana, 20);
});

test('allocating the authored fire path applies the keystone trade-off end to end', () => {
  const tree = passive.createClassTree();
  const path = ['vigor', 'brasa-viva', 'carvao-ardente', 'forja-rubra', 'coracao-da-forja'];
  const before = passive.aggregateEffects(tree, allocatePath(tree, 'barbaro', path));
  const after = passive.aggregateEffects(tree, allocatePath(tree, 'barbaro', [...path, 'marco-coracao-da-cratera']));
  assert.equal(after.maxLife - before.maxLife, -30, 'the keystone costs 30 flat maximum life');
  assert.ok(Math.abs(after.damageMoreFactor.fire - before.damageMoreFactor.fire * 1.35) < 1e-12,
    'the keystone multiplies fire damage by the 1.35 more factor');
  assert.ok(after.damageIncreased.fire > 0.2, 'the authored path stacks fire increased along the way');
});

test('the Etapa A percentage engine flows through the authored feiticeira path', () => {
  const tree = passive.createClassTree();
  const path = ['arcane-reserve', 'mente-clara', 'fonte-serena', 'reserva-profunda', 'fonte-arcana'];
  const state = allocatePath(tree, 'feiticeira', path);
  const effects = passive.aggregateEffects(tree, state);
  assert.ok(Math.abs(effects.increased.maxMana - 0.17) < 1e-12, 'reserva-profunda 7% + fonte-arcana 10% stack additively');
  assert.equal(effects.maxMana, 8 + 8 + 10 + 0 + 18, 'flat mana sums along the path (sector included)');
  const applied = passive.applyPassiveEffects(
    { resources: { life: { current: 10, max: 100 }, mana: { current: 5, max: 50 } } }, tree, state);
  assert.ok(Math.abs(applied.resources.mana.max - (50 + 44) * 1.17) < 1e-9,
    '(base + flat) x (1 + increased) on mana, exactly the Etapa A formula');
});

test('a generated necromante notable resolves through allocation with the exact summed effects', () => {
  const tree = passive.createClassTree();
  const dist = distancesFrom(tree, 'start-necromante');
  const candidates = tree.nodes
    .filter(n => n.id.includes('-maior-'))
    .sort((a, b) => dist.get(a.id) - dist.get(b.id));
  const target = candidates[0];
  assert.ok(dist.get(target.id) <= 25, 'the closest generated notable is inside the necromante region');
  const path = pathFrom(tree, 'start-necromante', target.id);
  assert.ok(path.includes('bonded-companions'), 'the walk leaves through the necromante sector node');
  const state = allocatePath(tree, 'necromante', path.slice(1));
  const effects = passive.aggregateEffects(tree, state);
  // Independent re-sum of the allocated nodes' modifiers, key by key.
  const byId = new Map(tree.nodes.map(n => [n.id, n]));
  const expected = { maxLife: 0, maxMana: 0, armor: 0, evasion: 0, intelligence: 0, chaosIncreased: 0 };
  for (const id of state.allocatedIds) {
    const mods = byId.get(id).modifiers;
    for (const key of ['maxLife', 'maxMana', 'armor', 'evasion']) expected[key] += mods[key] || 0;
    expected.intelligence += (mods.attributes && mods.attributes.intelligence) || 0;
    expected.chaosIncreased += (mods.damage && mods.damage.increased && mods.damage.increased.chaos) || 0;
  }
  assert.equal(effects.maxLife, expected.maxLife);
  assert.equal(effects.maxMana, expected.maxMana);
  assert.equal(effects.armor, expected.armor);
  assert.equal(effects.evasion, expected.evasion);
  assert.equal(effects.attributes.intelligence, expected.intelligence);
  assert.ok(Math.abs(effects.damageIncreased.chaos - expected.chaosIncreased) < 1e-12);
  assert.ok(effects.maxMana > 0 && effects.damageIncreased.chaos > 0,
    'the generated region really feeds the necromante stats');
  // Save round-trip with authored + generated ids mixed in one state.
  const save = passive.serializeSave(tree, state);
  assert.equal(save.version, 2);
  assert.equal(save.classId, 'necromante');
  const result = passive.validateSave(tree, save);
  assert.equal(result.valid, true);
  assert.deepEqual(result.state, state);
});

test('a full allocation at scale resolves finite effects for every stat family', () => {
  const tree = passive.createClassTree();
  let state = passive.createState(tree, { classId: 'barbaro', startingPoints: tree.nodes.length });
  const allocated = new Set(state.allocatedIds);
  let progressed = true;
  while (allocated.size < tree.nodes.length && progressed) {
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
  assert.equal(allocated.size, tree.nodes.length, 'the whole 1,278-node tree can be walked and allocated');
  const effects = passive.aggregateEffects(tree, state);
  for (const key of ['maxLife', 'maxMana', 'armor', 'evasion']) {
    assert.ok(Number.isFinite(effects[key]) && effects[key] > 0, key + ' resolves positive and finite');
    assert.ok(Number.isFinite(effects.increased[key]), 'increased ' + key + ' resolves finite');
  }
  for (const key of ['maxLife', 'maxMana', 'armor']) {
    assert.ok(effects.increased[key] > 0, 'increased ' + key + ' resolves positive');
  }
  // increased.evasion is the one family whose full-tree sum is negative by
  // design: the Pele de Pedra keystone taxes it by 40%, outweighing the
  // authored gains (0.07 + 0.10 + 0.10 + 0.08) when EVERYTHING is allocated.
  assert.ok(Math.abs(effects.increased.evasion - (0.35 - 0.40)) < 1e-9,
    'increased evasion nets -5% at full allocation: the keystone tax is real');
  for (const type of passive.DAMAGE_TYPES) {
    assert.ok(effects.damageMoreFactor[type] >= 1, type + ' more factor accumulated the keystones of its family');
  }
  assert.ok(effects.minionLimits.minions >= 3, 'sector + authored + keystone minion limits stack');
});

test('the demo tree is untouched legacy: six nodes, no class starts', () => {
  const demo = passive.createDemoTree();
  assert.equal(demo.rootId, 'origin');
  assert.deepEqual(demo.nodes.map(n => n.id),
    ['origin', 'vigor', 'steady-guard', 'quick-step', 'arcane-reserve', 'bonded-companions']);
  assert.deepEqual(passive.listClassStarts(demo), {});
});
