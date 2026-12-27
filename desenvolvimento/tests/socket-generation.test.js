'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const sockets = require('../socket-systems.js');
const equip = require('../equipment-bases.js');

// Deterministic PRNG (mulberry32) so distribution tests never flake.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const seq = values => { let i = 0; return () => values[Math.min(i++, values.length - 1)]; };

test('affinity table: pure FOR bases, pure INT bases, hybrids and neutral armour', () => {
  assert.deepEqual(sockets.affinityForClass('machados-2h'), { red: 2, green: 0, blue: 0 });
  assert.deepEqual(sockets.affinityForClass('varinhas'), { red: 0, green: 0, blue: 2 });
  assert.deepEqual(sockets.affinityForClass('espadas-1h'), { red: 2, green: 1, blue: 0 });
  assert.deepEqual(sockets.affinityForClass('cetros'), { red: 1, green: 0, blue: 2 });
  assert.deepEqual(sockets.affinityForClass('elmos'), { red: 1, green: 1, blue: 1 });
  assert.equal(sockets.affinityForClass('nao-existe'), null);
});

test('requirements and weights follow the documented model (req + 20 floor)', () => {
  // tier-1 one-hand sword: FOR primary 20, DES secondary 10, INT 0
  const req = sockets.requirementsFor(sockets.affinityForClass('espadas-1h'), 1);
  assert.deepEqual(req, { red: 20, green: 10, blue: 0 });
  assert.deepEqual(sockets.colorWeights(req), { red: 40, green: 30, blue: 20 });
  // tier-3 pure FOR: requirement 40 -> weight 60 vs 20/20 floor
  const req3 = sockets.requirementsFor(sockets.affinityForClass('machados-2h'), 3);
  assert.deepEqual(req3, { red: 40, green: 0, blue: 0 });
  assert.deepEqual(sockets.colorWeights(req3), { red: 60, green: 20, blue: 20 });
});

test('item affinity resolves from baseId via the equipment catalog', () => {
  const wand = { id: 'drop-1', slot: 'sword', baseId: 'varinhas-2', baseClass: 'varinhas', socketCount: 2 };
  assert.deepEqual(sockets.requirementsForItem(wand, equip.getBaseDef('varinhas-2')), { red: 0, green: 0, blue: 30 });
  const axe = { id: 'drop-2', slot: 'sword', baseId: 'machados-1h-1', baseClass: 'machados-1h', socketCount: 3 };
  assert.deepEqual(sockets.affinityForItem(axe), { red: 2, green: 0, blue: 0 });
});

test('white socket: exactly the documented 1% roll, checked before colors', () => {
  const weights = { red: 40, green: 30, blue: 20 };
  assert.equal(sockets.rollSocketColor(weights, () => 0.009), 'white');
  assert.equal(sockets.rollSocketColor(weights, () => 0.01), 'red', '0.01 is NOT white (strict <) and lands on red');
  assert.equal(sockets.WHITE_SOCKET_CHANCE, 0.01);
});

test('color roll: deterministic sequence hits each weighted band', () => {
  const weights = { red: 40, green: 30, blue: 20 }; // total 90: red <40, green <70, blue else
  const random = seq([0.5, 0.10, 0.5, 0.50, 0.5, 0.99]); // pairs: (white-check, color-roll)
  assert.equal(sockets.rollSocketColor(weights, random), 'red', 'roll 9 < 40');
  assert.equal(sockets.rollSocketColor(weights, random), 'green', 'roll 45 in [40,70)');
  assert.equal(sockets.rollSocketColor(weights, random), 'blue', 'roll 89.1 in [70,90)');
});

test('color distribution over a seeded run matches the weights (wide bands)', () => {
  const random = mulberry32(42);
  const weights = sockets.colorWeights(sockets.requirementsFor(sockets.affinityForClass('espadas-1h'), 1));
  const counts = { red: 0, green: 0, blue: 0, white: 0 };
  const N = 20000;
  for (let i = 0; i < N; i++) counts[sockets.rollSocketColor(weights, random)]++;
  // expected: white 1%, of the rest R 44.4% / G 33.3% / B 22.2%
  assert.ok(counts.white / N > 0.005 && counts.white / N < 0.016, 'white ~1%: ' + counts.white / N);
  assert.ok(counts.red / N > 0.41 && counts.red / N < 0.47, 'red ~44%: ' + counts.red / N);
  assert.ok(counts.green / N > 0.30 && counts.green / N < 0.36, 'green ~33%: ' + counts.green / N);
  assert.ok(counts.blue / N > 0.19 && counts.blue / N < 0.25, 'blue ~22%: ' + counts.blue / N);
});

test('links: random extremes give one full group vs all singletons', () => {
  assert.deepEqual(sockets.rollLinkGroups(6, () => 0), [[0, 1, 2, 3, 4, 5]], 'every link roll succeeds');
  assert.deepEqual(sockets.rollLinkGroups(6, () => 0.999), [[0], [1], [2], [3], [4], [5]], 'every link roll fails');
  assert.deepEqual(sockets.rollLinkGroups(0, () => 0), []);
  assert.deepEqual(sockets.rollLinkGroups(1, () => 0), [[0]]);
  assert.throws(() => sockets.rollLinkGroups(-1), { name: 'RangeError' });
});

test('links: full 6-link is rare under the documented chances (seeded census)', () => {
  const random = mulberry32(7);
  const N = 20000;
  let sixLinks = 0, anyLink = 0;
  for (let i = 0; i < N; i++) {
    const groups = sockets.rollLinkGroups(6, random);
    if (groups.length === 1) sixLinks++;
    if (groups.some(g => g.length > 1)) anyLink++;
  }
  // model: 0.55*0.45*0.35*0.25*0.15 ~= 0.32%
  assert.ok(sixLinks / N > 0.001 && sixLinks / N < 0.007, '6-link ~0.32%: ' + sixLinks / N);
  assert.ok(anyLink / N > 0.9, 'most 6-socket items have at least one link: ' + anyLink / N);
});

test('layout roll: colors and groups cover exactly socketCount sockets', () => {
  const item = { id: 'drop-9', slot: 'body', baseId: 'armaduras-2', baseClass: 'armaduras', socketCount: 6 };
  const layout = sockets.rollSocketLayout(item, { random: mulberry32(3) });
  assert.equal(layout.socketCount, 6);
  assert.equal(layout.colors.length, 6);
  assert.ok(layout.colors.every(c => sockets.SOCKET_COLORS.includes(c)));
  assert.deepEqual(layout.groups.flat().slice().sort((a, b) => a - b), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(layout.groupOf.length, 6);
});

test('legacy: item with socketCount but no layout gains a valid one, idempotently', () => {
  const item = { id: 'drop-5', slot: 'head', baseId: 'elmos-1', baseClass: 'elmos', socketCount: 3 };
  const first = sockets.attachSocketLayout(item, { random: mulberry32(11) });
  assert.equal(first.generated, true);
  assert.equal(item.socketColors.length, 3);
  assert.equal(item.socketedGems.length, 3);
  assert.ok(sockets.isValidLayout(item));
  const snapshot = JSON.stringify([item.socketColors, item.socketGroups, item.socketedGems]);
  const second = sockets.attachSocketLayout(item, { random: mulberry32(99) });
  assert.equal(second.generated, false, 'second attach does not reroll');
  assert.equal(JSON.stringify([item.socketColors, item.socketGroups, item.socketedGems]), snapshot);
});

test('legacy: base-0 keeps 6 sockets; 0-socket jewellery gets empty arrays; no-count item derives the slot minimum', () => {
  const sword = { id: 'base-0', slot: 'sword' };
  assert.equal(sockets.socketCountOf(sword), 6);
  const layout = sockets.attachSocketLayout(sword, { random: mulberry32(1) });
  assert.equal(layout.item.socketColors.length, 6);
  const belt = { id: 'base-6', slot: 'waist', socketCount: 0 };
  sockets.attachSocketLayout(belt, { random: mulberry32(1) });
  assert.deepEqual(belt.socketColors, []);
  assert.deepEqual(belt.socketGroups, []);
  assert.deepEqual(belt.socketedGems, []);
  const noCount = { id: 'drop-x', slot: 'body', baseId: 'armaduras-1', baseClass: 'armaduras' };
  assert.equal(sockets.socketCountOf(noCount), 1, 'falls back to the base minimum, mirroring defaultSocketCount');
});

test('legacy: a corrupt persisted layout is regenerated and its gems detached, never deleted silently', () => {
  const item = {
    id: 'drop-7', slot: 'body', socketCount: 3,
    socketColors: ['red', 'purple'], // wrong length + invalid color
    socketGroups: [[0, 1, 2]],
    socketedGems: ['gem-a', null, 'gem-b']
  };
  const { layout, generated, detached } = sockets.ensureSocketLayout(item, { random: mulberry32(5) });
  assert.equal(generated, true);
  assert.deepEqual(detached, ['gem-a', 'gem-b']);
  assert.deepEqual(layout.socketedGems, [null, null, null]);
});
