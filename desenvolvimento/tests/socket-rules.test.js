'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const sockets = require('../socket-systems.js');
const gemItems = require('../gem-items.js');
const gemSystems = require('../gem-systems.js');

const close = (actual, expected, label) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, label + ': expected ' + expected + ', got ' + actual);

const inst = (defId, uid, opts = {}) => gemItems.createGemInstance(defId, { uid, ...opts });

// A layout built by hand: 4 sockets, groups [0,1] and [2,3].
function layout(colors, socketed) {
  return { colors, groups: [[0, 1], [2, 3]], groupOf: [0, 0, 1, 1], socketedGems: socketed || [null, null, null, null] };
}

test('canSocketGem: same color or white only (classic mandatory match)', () => {
  const red = gemItems.getGemDef('ciclone');
  const green = gemItems.getGemDef('flecha-do-vendaval');
  assert.equal(sockets.canSocketGem('red', red), true);
  assert.equal(sockets.canSocketGem('blue', red), false);
  assert.equal(sockets.canSocketGem('white', red), true, 'white accepts red');
  assert.equal(sockets.canSocketGem('white', green), true, 'white accepts green');
  assert.throws(() => sockets.canSocketGem('purple', red), { name: 'TypeError', message: 'Unknown socket color: purple' });
});

test('socketGem: valid placement returns a new array and never mutates the layout', () => {
  const lay = layout(['red', 'green', 'blue', 'white']);
  const next = sockets.socketGem(lay, 0, inst('ciclone', 'a'));
  assert.equal(next[0], 'a');
  assert.equal(lay.socketedGems[0], null, 'original layout untouched');
  const anyColor = sockets.socketGem(lay, 3, inst('ciclone', 'b'));
  assert.equal(anyColor[3], 'b', 'white socket accepts a red gem');
});

test('socketGem: stable errors for wrong color, occupied, duplicate and bad index', () => {
  const lay = layout(['red', 'green', 'blue', 'white'], ['a', null, null, null]);
  assert.throws(() => sockets.socketGem(lay, 1, inst('ciclone', 'c')),
    { name: 'TypeError', message: 'Gem color red does not fit green socket' });
  assert.throws(() => sockets.socketGem(lay, 0, inst('ciclone', 'c')),
    { name: 'TypeError', message: 'Socket already occupied: 0' });
  assert.throws(() => sockets.socketGem(lay, 2, inst('ciclone', 'a')),
    { name: 'TypeError', message: 'Gem already socketed in this item: a' });
  assert.throws(() => sockets.socketGem(lay, 4, inst('ciclone', 'c')),
    { name: 'RangeError', message: 'Socket index out of range: 4' });
  assert.throws(() => sockets.socketGem(lay, 1, inst('meteoro', 'c')),
    { name: 'TypeError', message: 'Unknown gem id: meteoro' });
});

test('unsocketGem: free removal; empty socket and bad index are stable errors', () => {
  const lay = layout(['red', 'green', 'blue', 'white'], ['a', null, null, null]);
  assert.deepEqual([...sockets.unsocketGem(lay, 0)], [null, null, null, null]);
  assert.throws(() => sockets.unsocketGem(lay, 1), { name: 'TypeError', message: 'Socket is empty: 1' });
  assert.throws(() => sockets.unsocketGem(lay, 9), { name: 'RangeError', message: 'Socket index out of range: 9' });
});

test('resolution: a support outside the linked group does NOT affect the active', () => {
  const lay = layout(['red', 'green', 'blue', 'white'],
    ['act', null, 'sup', null]); // active in group 0, support in group 1
  const byUid = { act: inst('ciclone', 'act'), sup: inst('dano-ampliado', 'sup') };
  const [resolved] = sockets.resolveSocketedSkills(lay, byUid);
  assert.equal(resolved.damage, 1, 'unlinked support is inert');
  assert.deepEqual(resolved.supportDefs, []);
  const lay2 = layout(['red', 'red', 'blue', 'white'], ['act', 'sup', null, null]); // same group now
  const [resolved2] = sockets.resolveSocketedSkills(lay2, byUid);
  close(resolved2.damage, 1.4, 'linked support applies');
  assert.deepEqual(resolved2.supportDefs, ['dano-ampliado']);
});

test('resolution: duplicated support in a group counts once — the highest level', () => {
  const lay = { colors: ['red', 'red', 'red', 'white'], groups: [[0, 1, 2], [3]], groupOf: [0, 0, 0, 1], socketedGems: ['act', 'low', 'high', null] };
  const byUid = {
    act: inst('ciclone', 'act'),
    low: inst('dano-ampliado', 'low', { level: 1 }),
    high: inst('dano-ampliado', 'high', { level: 11 })
  };
  const [resolved] = sockets.resolveSocketedSkills(lay, byUid);
  assert.deepEqual(resolved.supports, ['high'], 'only the level-11 copy counts');
  close(resolved.damage, 1 + 0.40 * 1.20, 'level-11 scaled value, applied once');
});

test('resolution: tag restrictions are enforced inside the group', () => {
  const lay = layout(['red', 'green', 'green', 'white'], ['act', 'pierce', 'eco', null]);
  const byUid = {
    act: inst('ciclone', 'act'),
    pierce: inst('perfuracao', 'pierce'),
    eco: inst('eco-de-feitico', 'eco')
  };
  const [melee] = sockets.resolveSocketedSkills(lay, byUid);
  assert.deepEqual(melee.supportDefs, [], 'pierce (projectile) and echo (spell) cannot help a melee active');
  const bowLayout = { colors: ['green', 'green', 'blue'], groups: [[0, 1, 2]], groupOf: [0, 0, 0], socketedGems: ['bow', 'pierce', 'eco'] };
  const [bow] = sockets.resolveSocketedSkills(bowLayout, {
    bow: inst('flecha-do-vendaval', 'bow'), pierce: byUid.pierce, eco: byUid.eco
  });
  assert.deepEqual(bow.supportDefs, ['perfuracao'], 'pierce applies to the projectile; echo still does not');
  close(bow.damage, 1.3, 'pierce damage at level 1');
});

test('resolution: an active with no linked support resolves at its base numbers', () => {
  const lay = layout(['blue', 'red', 'red', 'white'], ['act', null, null, null]);
  const [resolved] = sockets.resolveSocketedSkills(lay, { act: inst('labareda-da-cratera', 'act') });
  assert.deepEqual(
    { area: resolved.area, rate: resolved.rate, damage: resolved.damage, hits: resolved.hits, perHitFactor: resolved.perHitFactor, onKillHeal: resolved.onKillHeal },
    { area: 1, rate: 1, damage: 1, hits: 1, perHitFactor: 1, onKillHeal: 0 });
  assert.equal(resolved.manaMultiplier, 1);
  assert.equal(resolved.manaCost, 10, 'base mana cost of the active');
});

test('resolution: mana multiplier is the product of the linked supports', () => {
  const lay = { colors: ['red', 'red', 'green', 'white'], groups: [[0, 1, 2], [3]], groupOf: [0, 0, 0, 1], socketedGems: ['act', 'dmg', 'golpe', null] };
  const [resolved] = sockets.resolveSocketedSkills(lay, {
    act: inst('ciclone', 'act'), dmg: inst('dano-ampliado', 'dmg'), golpe: inst('golpe-duplo', 'golpe')
  });
  close(resolved.manaMultiplier, 1.20 * 1.30, 'product of multipliers');
  close(resolved.manaCost, 8 * 1.20 * 1.30, 'Ciclone base cost 8 scaled');
});

test('equivalence: Ciclone + the five legacy supports in one group == gem-systems.resolveSkill (sword on)', () => {
  const lay = {
    colors: ['red', 'blue', 'green', 'red', 'green', 'white'],
    groups: [[0, 1, 2, 3, 4, 5]],
    groupOf: [0, 0, 0, 0, 0, 0],
    socketedGems: ['act', 's0', 's1', 's2', 's3', 's4']
  };
  const byUid = { act: inst('ciclone', 'act') };
  gemSystems.listSupports().forEach((def, i) => { byUid['s' + i] = inst(def.id, 's' + i); });
  const [mine] = sockets.resolveSocketedSkills(lay, byUid);
  const theirs = gemSystems.resolveSkill({ swordEquipped: true, legacyGems: [true, true, true, true, true] });
  assert.equal(mine.area, theirs.area);
  close(mine.rate, theirs.rate, 'rate');
  close(mine.damage, theirs.damage, 'damage');
  assert.equal(mine.hits, theirs.hits);
  close(mine.perHitFactor, theirs.perHitFactor, 'perHitFactor');
  assert.equal(mine.onKillHeal, theirs.onKillHeal);
  assert.deepEqual([...mine.supportDefs].sort(), [...theirs.activeSupports].sort());
});

// ---------------- valeGemAPI (stateful facade) ----------------

function seededApi() {
  const api = sockets.createGemApi();
  const item = {
    id: 'item-1', slot: 'sword', baseId: 'espadas-1h-1', baseClass: 'espadas-1h', socketCount: 3,
    socketColors: ['red', 'green', 'white'], socketGroups: [[0, 1, 2]], socketedGems: [null, null, null]
  };
  api.registerItem(item);
  return { api, item };
}

test('api: registerItem keeps a valid layout and getItemSockets describes colors, groups and gems', () => {
  const { api } = seededApi();
  const snap = api.getItemSockets('item-1');
  assert.equal(snap.socketCount, 3);
  assert.deepEqual(snap.sockets.map(s => s.color), ['red', 'green', 'white']);
  assert.deepEqual(snap.sockets.map(s => s.group), [0, 0, 0]);
  assert.ok(snap.sockets.every(s => s.gem === null));
  assert.throws(() => api.getItemSockets('nope'), { name: 'TypeError', message: 'Unknown item id: nope' });
  assert.throws(() => api.registerItem({ id: 'item-1', slot: 'sword', socketCount: 1 }),
    { name: 'TypeError', message: 'Item already registered: item-1' });
});

test('api: registerItem rolls a layout for a legacy item without one', () => {
  const api = sockets.createGemApi();
  const item = { id: 'legacy-1', slot: 'body', baseId: 'armaduras-1', baseClass: 'armaduras', socketCount: 4 };
  const snap = api.registerItem(item, { random: () => 0.5 });
  assert.equal(snap.sockets.length, 4);
  assert.ok(snap.sockets.every(s => sockets.SOCKET_COLORS.includes(s.color)));
});

test('api: full flow — addGem, socket into a matching socket, unsocket back to the inventory', () => {
  const { api } = seededApi();
  const gem = api.addGem('ciclone', { uid: 'g-cic' });
  assert.equal(gem.name, 'Ciclone');
  assert.deepEqual(api.getGemInventory().map(g => g.uid), ['g-cic']);
  const after = api.socketGem('item-1', 0, 'g-cic'); // socket 0 is red, Ciclone is red
  assert.equal(after.sockets[0].gem.uid, 'g-cic');
  assert.deepEqual(api.getGemInventory(), [], 'socketed gem leaves the inventory');
  const back = api.unsocketGem('item-1', 0);
  assert.equal(back.sockets[0].gem, null);
  assert.deepEqual(api.getGemInventory().map(g => g.uid), ['g-cic'], 'unsocketed gem returns to the inventory');
  // white socket (index 2) accepts any color, e.g. the green projectile gem
  api.addGem('flecha-do-vendaval', { uid: 'g-fl' });
  assert.equal(api.socketGem('item-1', 2, 'g-fl').sockets[2].gem.uid, 'g-fl');
});

test('api: stable errors — wrong color, already socketed, unknown ids, empty unsocket', () => {
  const { api } = seededApi();
  api.addGem('ciclone', { uid: 'g1' });
  api.addGem('flecha-do-vendaval', { uid: 'g2' });
  assert.throws(() => api.socketGem('item-1', 1, 'g1'),
    { name: 'TypeError', message: 'Gem color red does not fit green socket' });
  api.socketGem('item-1', 0, 'g1');
  assert.throws(() => api.socketGem('item-1', 2, 'g1'),
    { name: 'TypeError', message: 'Gem already socketed: g1' });
  assert.throws(() => api.socketGem('item-1', 0, 'ghost'),
    { name: 'TypeError', message: 'Unknown gem instance id: ghost' });
  assert.throws(() => api.socketGem('ghost-item', 0, 'g2'),
    { name: 'TypeError', message: 'Unknown item id: ghost-item' });
  assert.throws(() => api.unsocketGem('item-1', 1),
    { name: 'TypeError', message: 'Socket is empty: 1' });
  assert.throws(() => api.addGem('ciclone', { uid: 'g1' }),
    { name: 'TypeError', message: 'Duplicate gem instance id: g1' });
});

test('api: resolveItem resolves the item actives with their linked supports', () => {
  const api = sockets.createGemApi();
  const item = {
    id: 'sword-6', slot: 'sword', socketCount: 3,
    socketColors: ['red', 'red', 'green'], socketGroups: [[0, 1], [2]], socketedGems: [null, null, null]
  };
  api.registerItem(item);
  api.addGem('ciclone', { uid: 'a' });
  api.addGem('dano-ampliado', { uid: 's' });
  api.socketGem('sword-6', 0, 'a');
  api.socketGem('sword-6', 1, 's');
  const [resolved] = api.resolveItem('sword-6');
  close(resolved.damage, 1.4, 'linked damage support applies through the api');
  assert.equal(api.getItemSockets('sword-6').sockets[2].group, 1);
});

test('api: grantCharacterXp gives 10% only to SOCKETED gems and reports level-ups', () => {
  const { api } = seededApi();
  api.addGem('ciclone', { uid: 'sock' });
  api.addGem('ciclone', { uid: 'bag' });
  api.socketGem('item-1', 0, 'sock'); // red socket
  const ups = api.grantCharacterXp(1000); // share = 100 xp; level 1->2 costs 80
  assert.deepEqual(ups.map(u => [u.gemUid, u.fromLevel, u.toLevel]), [['sock', 1, 2]]);
  const sockGem = api.getItemSockets('item-1').sockets[0].gem;
  assert.equal(sockGem.level, 2);
  assert.equal(sockGem.xp, 20, '100 - 80 leftover');
  const bagGem = api.getGemInventory().find(g => g.uid === 'bag');
  assert.equal(bagGem.level, 1, 'unsocketed gem gained nothing');
  assert.equal(bagGem.xp, 0);
});
