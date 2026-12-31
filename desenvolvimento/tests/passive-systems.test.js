'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const passive = require('../passive-systems.js');
const combat = require('../combat-systems.js');

function graph(nodes, connections, rootId = 'root') {
  return passive.createTree({ rootId, nodes: nodes.map(node => typeof node === 'string' ? { id: node, modifiers: {} } : node), connections });
}
function linearTree() {
  return graph([
    'root',
    { id: 'branch', modifiers: { maxLife: 10, damage: { physical: 3 } } },
    { id: 'leaf', modifiers: { armor: 5 } },
    'island'
  ], [['root', 'branch'], ['branch', 'leaf']]);
}

test('public API exports isolated passive infrastructure for CommonJS', () => {
  for (const name of ['createTree', 'createDemoTree', 'createState', 'grantPoints', 'allocateNode', 'removeNode', 'serializeSave', 'validateSave', 'aggregateEffects', 'applyPassiveEffects']) {
    assert.equal(typeof passive[name], 'function');
  }
});

test('browser global works without CommonJS and exposes the same demo factory', () => {
  const sandbox = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../passive-systems.js'), 'utf8'), sandbox);
  assert.equal(typeof sandbox.ValePassiveSystems.createTree, 'function');
  assert.equal(sandbox.ValePassiveSystems.createDemoTree().rootId, 'origin');
});

test('tree construction copies and freezes safe node and connection data', () => {
  const nodes = [{ id: 'root', modifiers: {} }, { id: 'next', modifiers: { armor: 4 } }];
  const connections = [['root', 'next']];
  const tree = passive.createTree({ rootId: 'root', nodes, connections });
  nodes[1].modifiers.armor = 999;
  connections[0][1] = 'root';
  assert.equal(tree.nodes[1].modifiers.armor, 4);
  assert.deepEqual(tree.connections, [['root', 'next']]);
  assert.equal(Object.isFrozen(tree.nodes[1].modifiers), true);
  assert.equal(Object.isFrozen(tree.connections[0]), true);
});

test('tree rejects malformed ids, roots, duplicate nodes, self/unknown/duplicate edges, and extra fields', () => {
  assert.throws(() => passive.createTree({ rootId: 'missing', nodes: [{ id: 'root' }] }), /Root node/);
  assert.throws(() => graph(['root', 'root'], []), /Duplicate node/);
  assert.throws(() => graph(['root', 'x'], [['x', 'x']]), /Self-connections/);
  assert.throws(() => graph(['root'], [['root', 'other']]), /unknown node/);
  assert.throws(() => graph(['root', 'x'], [['root', 'x'], ['x', 'root']]), /Duplicate connection/);
  assert.throws(() => graph(['root', 'bad\nname'], []), /Invalid node/);
  assert.throws(() => passive.createTree({ rootId: 'root', nodes: [{ id: 'root', modifiers: {} }], debug: true }), /Unknown tree field/);
  assert.throws(() => passive.createTree({ rootId: 'root', nodes: [{ id: 'root', modifiers: {}, label: 'oops' }] }), /Unknown node field/);
});

test('unknown modifier types and malformed typed modifier values are rejected', () => {
  for (const modifiers of [
    { damage: { arcane: 4 } },
    { attributes: { luck: 1 } },
    { reservationEfficiency: { energy: 2 } },
    { minionLimits: { golems: 1 } },
    { flags: { invulnerable: true } },
    { flags: { cannotBeFrozen: 1 } },
    { armor: Infinity },
    { maxLife: 1000001 },
    { minionLimits: { totems: 1.5 } },
    { surprise: 1 }
  ]) {
    assert.throws(() => graph([{ id: 'root', modifiers }], []));
  }
});

test('allocation spends points and is restricted to a connected frontier without mutating input', () => {
  const tree = linearTree();
  const start = passive.createState(tree, { startingPoints: 3 });
  assert.throws(() => passive.allocateNode(tree, start, 'leaf'), /connect to the allocated network/);
  const afterOne = passive.allocateNode(tree, start, 'branch');
  assert.deepEqual(start.allocatedIds, ['root']);
  assert.equal(start.unspentPoints, 3);
  assert.deepEqual(afterOne.allocatedIds, ['branch', 'root']);
  assert.equal(afterOne.unspentPoints, 2);
  const afterTwo = passive.allocateNode(tree, afterOne, 'leaf');
  assert.equal(afterTwo.unspentPoints, 1);
  assert.throws(() => passive.allocateNode(tree, afterTwo, 'island'), /connect to the allocated network/);
  assert.throws(() => passive.allocateNode(tree, afterTwo, 'branch'), /already allocated/);
  assert.throws(() => passive.allocateNode(tree, afterTwo, 'unknown'), /Unknown node/);
  assert.throws(() => passive.allocateNode(tree, { allocatedIds: afterTwo.allocatedIds, unspentPoints: 0, totalPoints: 2 }, 'island'), /No unspent/, 'invalid/no-point attempts must not change state');
});

test('points are bounded positive integers and accounting stays exact', () => {
  const tree = linearTree();
  const state = passive.createState(tree);
  for (const invalid of [0, -1, 1.1, Infinity, '2', 1000001]) assert.throws(() => passive.grantPoints(tree, state, invalid));
  const funded = passive.grantPoints(tree, state, 2);
  const spent = passive.allocateNode(tree, funded, 'branch');
  const refunded = passive.removeNode(tree, spent, 'branch');
  assert.equal(refunded.totalPoints, 2);
  assert.equal(refunded.unspentPoints, 2);
  assert.throws(() => passive.grantPoints(tree, { ...state, totalPoints: 1000000 }, 1), /accounting/);
});

test('removal rejects root and unsafe articulation removal, but permits a safe cycle removal', () => {
  const line = linearTree();
  const fullLine = passive.allocateNode(line, passive.allocateNode(line, passive.createState(line, { startingPoints: 2 }), 'branch'), 'leaf');
  assert.throws(() => passive.removeNode(line, fullLine, 'root'), /root node/);
  assert.throws(() => passive.removeNode(line, fullLine, 'branch'), /disconnect allocated/);
  const cycle = graph(['root', 'left', 'right'], [['root', 'left'], ['left', 'right'], ['right', 'root']]);
  const fullCycle = passive.allocateNode(cycle, passive.allocateNode(cycle, passive.createState(cycle, { startingPoints: 2 }), 'left'), 'right');
  const stillConnected = passive.removeNode(cycle, fullCycle, 'left');
  assert.deepEqual(stillConnected.allocatedIds, ['right', 'root']);
  assert.equal(stillConnected.unspentPoints, 1);
  assert.throws(() => passive.removeNode(cycle, stillConnected, 'left'), /not allocated/);
});

test('cycles do not bypass the adjacent allocation rule; only an allocated edge enables each step', () => {
  const cycle = graph(['root', 'a', 'b', 'c', 'd'], [['root', 'a'], ['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'a']]);
  let state = passive.createState(cycle, { startingPoints: 3 });
  state = passive.allocateNode(cycle, state, 'a');
  assert.throws(() => passive.allocateNode(cycle, state, 'c'), /connect to the allocated network/);
  state = passive.allocateNode(cycle, state, 'b');
  state = passive.allocateNode(cycle, state, 'c');
  assert.equal(state.allocatedIds.length, 4);
});

test('a disconnected graph is allowed but unreachable components cannot be allocated or loaded', () => {
  const tree = graph(['root', 'near', 'island', 'island-child'], [['root', 'near'], ['island', 'island-child']]);
  const state = passive.createState(tree, { startingPoints: 2 });
  assert.throws(() => passive.allocateNode(tree, state, 'island'), /connect to the allocated network/);
  const invalid = passive.validateSave(tree, { version: 1, allocatedIds: ['root', 'island'], unspentPoints: 0, totalPoints: 1 });
  assert.equal(invalid.valid, false);
  assert.match(invalid.errors[0], /connected/);
});

test('save round-trip validates strictly, including connectivity and point accounting', () => {
  const tree = linearTree();
  let state = passive.createState(tree, { startingPoints: 2 });
  state = passive.allocateNode(tree, state, 'branch');
  const save = passive.serializeSave(tree, state);
  const result = passive.validateSave(tree, save);
  assert.equal(result.valid, true);
  assert.deepEqual(result.state, state);
  const badSaves = [
    null,
    { ...save, version: 2 },
    { ...save, extra: 'unexpected' },
    { ...save, allocatedIds: ['branch'] },
    { ...save, allocatedIds: ['root', 'branch', 'branch'] },
    { ...save, allocatedIds: ['root', 'not-a-node'] },
    { ...save, unspentPoints: -1 },
    { ...save, unspentPoints: 0 },
    { ...save, totalPoints: 5000000000 },
    { ...save, allocatedIds: 'root,branch' }
  ];
  for (const bad of badSaves) assert.equal(passive.validateSave(tree, bad).valid, false);
});

test('tampered runtime states, unknown fields, and wrong-tree objects fail closed', () => {
  const tree = linearTree(), other = graph(['root', 'different'], [['root', 'different']]);
  const state = passive.createState(tree, { startingPoints: 1 });
  assert.throws(() => passive.allocateNode(other, state, 'branch'), /Unknown node id/);
  assert.throws(() => passive.allocateNode(tree, { ...state, injected: true }, 'branch'), /Unknown state field/);
  assert.throws(() => passive.allocateNode(tree, { ...state, allocatedIds: ['root', 'leaf'], totalPoints: 1, unspentPoints: 0 }, 'branch'), /connected/);
  assert.throws(() => passive.allocateNode({}, state, 'branch'), /createTree/);
});

test('typed effects aggregate allocated nodes and apply purely to a character shape', () => {
  const tree = graph([
    { id: 'root', modifiers: {} },
    { id: 'life', modifiers: { maxLife: 20, attributes: { strength: 2 }, damage: { physical: 4, fire: 2 }, armor: 3, evasion: 1, reservedMana: 5, reservationEfficiency: { mana: 4 }, minionLimits: { minions: 1 }, flags: { cannotBeFrozen: true } } },
    { id: 'mana', modifiers: { maxMana: 10, reservedLife: 2, minionLimits: { totems: 2 }, flags: { lifeLeech: true } } }
  ], [['root', 'life'], ['life', 'mana']]);
  let state = passive.createState(tree, { startingPoints: 2 });
  state = passive.allocateNode(tree, state, 'life');
  state = passive.allocateNode(tree, state, 'mana');
  const effects = passive.aggregateEffects(tree, state);
  assert.equal(effects.maxLife, 20);
  assert.equal(effects.maxMana, 10);
  assert.equal(effects.damage.physical, 4);
  assert.equal(effects.attributes.strength, 2);
  assert.equal(effects.reservedLife, 2);
  assert.equal(effects.reservedMana, 5);
  assert.equal(effects.minionLimits.minions, 1);
  assert.equal(effects.minionLimits.totems, 2);
  assert.equal(effects.flags.cannotBeFrozen, true);
  assert.equal(effects.flags.lifeLeech, true);
  const base = { attributes: { strength: 10 }, resources: { life: { current: 40, max: 50 }, mana: { current: 6, max: 20 } }, defense: { armor: 1, evasion: 2 }, damage: { physical: 8 }, flags: { cannotBeFrozen: false, custom: true } };
  const before = structuredClone(base);
  const actual = passive.applyPassiveEffects(base, tree, state);
  assert.deepEqual(base, before);
  assert.deepEqual(actual.resources, { life: { current: 40, max: 70 }, mana: { current: 6, max: 30 } });
  assert.equal(actual.attributes.strength, 12);
  assert.equal(actual.defense.armor, 4);
  assert.equal(actual.defense.evasion, 3);
  assert.equal(actual.damage.physical, 12);
  assert.equal(actual.damage.fire, 2);
  assert.equal(actual.reservationEfficiency.mana, 4);
  assert.deepEqual(actual.reserved, { life: 2, mana: 5 });
  assert.deepEqual(actual.minionLimits, { minions: 1, totems: 2 });
  assert.equal(actual.flags.cannotBeFrozen, true);
  assert.equal(actual.flags.custom, true);
});

test('demo tree is original sample infrastructure, reachable and does not mutate a supplied character', () => {
  const tree = passive.createDemoTree();
  let state = passive.createState(tree, { startingPoints: 2 });
  state = passive.allocateNode(tree, state, 'vigor');
  state = passive.allocateNode(tree, state, 'arcane-reserve');
  const result = passive.applyPassiveEffects({ resources: { life: { current: 10, max: 20 }, mana: { current: 5, max: 10 } } }, tree, state);
  assert.equal(result.resources.life.max, 32);
  assert.equal(result.resources.mana.max, 18);
  assert.equal(result.attributes.strength, 2);
  assert.equal(tree.nodes.length, 6);
});

test('removing allocated bonuses removes their effects and state remains immutable', () => {
  const tree = linearTree();
  const start = passive.createState(tree, { startingPoints: 1 });
  const allocated = passive.allocateNode(tree, start, 'branch');
  assert.equal(passive.aggregateEffects(tree, allocated).maxLife, 10);
  const removed = passive.removeNode(tree, allocated, 'branch');
  assert.equal(passive.aggregateEffects(tree, removed).maxLife, 0);
  assert.deepEqual(start.allocatedIds, ['root']);
  assert.deepEqual(allocated.allocatedIds, ['branch', 'root']);
});

test('save tampering cannot overspend, disconnect allocated nodes, or inherit trusted fields', () => {
  const tree = linearTree();
  const valid = { version: 1, allocatedIds: ['root'], unspentPoints: 1, totalPoints: 1 };
  assert.equal(passive.validateSave(tree, valid).valid, true);
  assert.equal(passive.validateSave(tree, valid, { maxTotalPoints: 0 }).valid, false);
  assert.equal(passive.validateSave(tree, valid, { maxTotalPoints: 1 }).valid, true);
  for (const forged of [
    { ...valid, allocatedIds: ['root', 'branch'], unspentPoints: 1, totalPoints: 1 },
    { ...valid, unspentPoints: 0, totalPoints: 1 },
    { ...valid, allocatedIds: ['root', 'leaf'], unspentPoints: 0, totalPoints: 1 },
    Object.assign(Object.create({ version: 1, allocatedIds: ['root'], unspentPoints: 1, totalPoints: 1 }), {})
  ]) assert.equal(passive.validateSave(tree, forged).valid, false);
  assert.throws(() => passive.allocateNode(tree, { allocatedIds: ['root'], unspentPoints: 0, totalPoints: 0 }, 'branch'), /No unspent/);
  assert.throws(() => passive.createTree(Object.assign(Object.create({ nodes: [{ id: 'root' }], rootId: 'root' }), {})), /Tree nodes/);
});

test('prototype-pollution shaped modifier input is rejected without modifying prototypes', () => {
  const tree = linearTree();
  const polluted = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.throws(() => passive.createTree({ rootId: 'root', nodes: [{ id: 'root', modifiers: polluted }] }), /Unknown modifier/);
  assert.throws(() => passive.createTree({ rootId: 'root', nodes: [{ id: 'root', modifiers: { damage: JSON.parse('{"__proto__":9}') } }] }), /Unknown damage/);
  const base = JSON.parse('{"__proto__":{"polluted":true},"resources":{"life":{"current":4,"max":10}}}');
  const result = passive.applyPassiveEffects(base, tree, passive.createState(tree));
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
  assert.equal(result.resources.life.max, 10);
});

test('malformed accessor-based modifiers and inherited base stats are ignored or rejected safely', () => {
  const modifiers = {};
  Object.defineProperty(modifiers, 'armor', { enumerable: true, get() { throw new Error('getter executed'); } });
  assert.throws(() => graph([{ id: 'root', modifiers }], []), /Invalid numeric modifier/);
  const inheritedBase = Object.create({ attributes: { strength: 900 }, resources: { life: { current: 9, max: 9 } } });
  const tree = graph([{ id: 'root', modifiers: { maxLife: 5, attributes: { strength: 1 } } }], []);
  const result = passive.applyPassiveEffects(inheritedBase, tree, passive.createState(tree));
  assert.equal(result.attributes.strength, 1);
  assert.deepEqual(result.resources.life, { current: 0, max: 5 });
});


test('legacy flat damage modifiers remain additive and the applied shape stays combat-compatible', () => {
  const tree = graph([
    { id: 'root', modifiers: {} },
    { id: 'old-flat-node', modifiers: { damage: { physical: 5 } } }
  ], [['root', 'old-flat-node']]);
  const state = passive.allocateNode(tree, passive.createState(tree, { startingPoints: 1 }), 'old-flat-node');
  const baseline = combat.createCombatant({ attributes: { strength: 10, dexterity: 10, intelligence: 10 }, damage: { physical: 10 } });
  const applied = passive.applyPassiveEffects(baseline, tree, state);
  const normalized = combat.createCombatant(applied);
  assert.equal(applied.damage.physical, 15);
  assert.equal(normalized.damage.physical, 15);
  assert.equal(normalized.resources.life.max, baseline.resources.life.max);
  assert.equal(normalized.defense.evasion, baseline.defense.evasion);
  assert.equal(passive.aggregateEffects(tree, state).damage.physical, 5);
});

test('damage flat and increased bonuses add; more bonuses multiply independently', () => {
  const tree = graph([
    { id: 'root', modifiers: {} },
    { id: 'one', modifiers: { damage: { physical: 3, increased: { physical: 0.2 }, more: { physical: 0.1 } } } },
    { id: 'two', modifiers: { damage: { flat: { physical: 2 }, increased: { physical: 0.3 }, more: { physical: 0.2 } } } }
  ], [['root', 'one'], ['one', 'two']]);
  let state = passive.createState(tree, { startingPoints: 2 });
  state = passive.allocateNode(tree, state, 'one');
  state = passive.allocateNode(tree, state, 'two');
  const effects = passive.aggregateEffects(tree, state);
  assert.equal(effects.damage.physical, 5);
  assert.equal(effects.damageIncreased.physical, 0.5);
  assert.equal(effects.damageMoreFactor.physical, 1.32);
  const result = passive.applyPassiveEffects({ damage: { physical: 20 } }, tree, state);
  assert.equal(result.damage.physical, 49.5, '(20 + 5) * (1 + .2 + .3) * (1.1 * 1.2)');
});

test('attribute passives do not implicitly increase derived life, evasion, damage, or other stats', () => {
  const tree = graph([
    { id: 'root', modifiers: {} },
    { id: 'strength', modifiers: { attributes: { strength: 50, dexterity: 40, intelligence: 30 } } }
  ], [['root', 'strength']]);
  const state = passive.allocateNode(tree, passive.createState(tree, { startingPoints: 1 }), 'strength');
  const baseline = combat.createCombatant();
  const changed = combat.createCombatant(passive.applyPassiveEffects(baseline, tree, state));
  assert.equal(changed.attributes.strength, baseline.attributes.strength + 50);
  assert.equal(changed.attributes.dexterity, baseline.attributes.dexterity + 40);
  assert.equal(changed.attributes.intelligence, baseline.attributes.intelligence + 30);
  assert.equal(changed.resources.life.max, baseline.resources.life.max);
  assert.equal(changed.resources.mana.max, baseline.resources.mana.max);
  assert.equal(changed.resources.energyShield.max, baseline.resources.energyShield.max);
  assert.equal(changed.defense.evasion, baseline.defense.evasion);
  assert.deepEqual(changed.damage, baseline.damage);
});

test('accessors in nested modifiers and base character data are not executed', () => {
  let getterCalls = 0;
  const damage = {};
  Object.defineProperty(damage, 'fire', { enumerable: true, get() { getterCalls++; throw new Error('getter ran'); } });
  assert.throws(() => graph([{ id: 'root', modifiers: { damage } }], []), /Invalid numeric modifier/);
  const base = { resources: { life: { current: 2, max: 10 } } };
  Object.defineProperty(base, 'danger', { enumerable: true, get() { getterCalls++; throw new Error('getter ran'); } });
  Object.defineProperty(base.resources.life, 'custom', { enumerable: true, get() { getterCalls++; throw new Error('getter ran'); } });
  const tree = graph([{ id: 'root', modifiers: {} }], []);
  const result = passive.applyPassiveEffects(base, tree, passive.createState(tree));
  assert.equal(getterCalls, 0);
  assert.deepEqual(result.resources.life, { current: 2, max: 10 });
  assert.equal(Object.hasOwn(result, 'danger'), false);
});

test('increased maxLife: (base + flat) x (1 + increased) applied once (PoC percentual)', () => {
  const tree = graph([
    'root',
    { id: 'vigor-plus', modifiers: { maxLife: 10, increased: { maxLife: 0.5 } } }
  ], [['root', 'vigor-plus']]);
  let state = passive.createState(tree, { startingPoints: 1 });
  state = passive.allocateNode(tree, state, 'vigor-plus');
  const effects = passive.aggregateEffects(tree, state);
  assert.equal(effects.maxLife, 10);
  assert.equal(effects.increased.maxLife, 0.5);
  const result = passive.applyPassiveEffects({ resources: { life: { current: 90, max: 100 }, mana: { current: 5, max: 20 } } }, tree, state);
  assert.equal(result.resources.life.max, 165);
  assert.equal(result.resources.life.current, 90);
  assert.equal(result.resources.mana.max, 20);
});

test('increased maxLife: percent-only node and flat-only node keep separate buckets', () => {
  const tree = graph([
    'root',
    { id: 'pct', modifiers: { increased: { maxLife: 0.25 } } },
    { id: 'flat', modifiers: { maxLife: 20 } }
  ], [['root', 'pct'], ['root', 'flat']]);
  let state = passive.createState(tree, { startingPoints: 2 });
  state = passive.allocateNode(tree, state, 'pct');
  const base = { resources: { life: { current: 10, max: 100 } } };
  assert.equal(passive.applyPassiveEffects(base, tree, state).resources.life.max, 125);
  state = passive.allocateNode(tree, state, 'flat');
  assert.equal(passive.applyPassiveEffects(base, tree, state).resources.life.max, 150);
});

test('increased maxLife: nodes without increased behave exactly as before', () => {
  const tree = passive.createDemoTree();
  let state = passive.createState(tree, { startingPoints: 1 });
  state = passive.allocateNode(tree, state, 'vigor');
  const effects = passive.aggregateEffects(tree, state);
  assert.equal(effects.increased.maxLife, 0);
  const result = passive.applyPassiveEffects({ resources: { life: { current: 10, max: 100 } } }, tree, state);
  assert.equal(result.resources.life.max, 112);
});

test('increased maxLife: unknown increased stats and malformed values fail closed', () => {
  assert.throws(() => graph([{ id: 'root', modifiers: { increased: { strength: 0.2 } } }], []), /Unknown increased modifier/);
  assert.throws(() => graph([{ id: 'root', modifiers: { increased: { maxLife: 'fast' } } }], []), /Invalid numeric modifier/);
  assert.throws(() => graph([{ id: 'root', modifiers: { increased: 7 } }], []), /increased modifiers must be an object/);
});
