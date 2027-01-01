'use strict';

// Etapa 2, Fases 1+2 (mecânicas de destravamento barato + wiring):
// - Fase 1: vocabulário novo em passive-systems (resistências + máximas,
//   Energy Shield, crítico, regeneração, bloqueio, velocidade de movimento)
//   consumido por applyPassiveEffects/stats()/playerCombatant(), e padrões
//   novos no adaptador (incl. formas combinadas e dano genérico).
// - Fase 2: reservationEfficiency/reservedMana ligados ao estado de aura,
//   minionLimits ligado ao SUMMON.createState/withLimits, flags lidas.
// Equivalência legada: sem nenhuma passiva nova, cada valor composto se
// reduz byte a byte ao comportamento anterior (crítico .05/1.5 incluso).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const passive = require('../passive-systems.js');
const combat = require('../combat-systems.js');
const summons = require('../summon-systems.js');
const auras = require('../aura-systems.js');
const adapter = require('../tools/tree-adapter.js');

function graph(nodes, connections, rootId = 'root') {
  return passive.createTree({ rootId, nodes: nodes.map(n => typeof n === 'string' ? { id: n, modifiers: {} } : n), connections });
}
function allocateAll(tree, ids) {
  let state = passive.createState(tree, { startingPoints: ids.length });
  for (const id of ids) state = passive.allocateNode(tree, state, id);
  return state;
}
const BASE_CHAR = () => ({
  attributes: { strength: 10, dexterity: 10, intelligence: 10 },
  resources: {
    life: { current: 50, max: 100 }, mana: { current: 25, max: 50 },
    energyShield: { current: 5, max: 10 }
  },
  defense: { armor: 20, evasion: 20, blockChance: 0.1, resistances: { fire: 0.1, cold: 0, lightning: 0, chaos: 0 } },
  damage: { physical: 10 },
  critical: { chance: 0.05, multiplier: 1.5 },
  regeneration: { life: 0, mana: 3, energyShield: 0.35 },
  movementSpeed: 1.15
});

// ---------- Fase 1: vocabulário ----------

test('vocabulary accepts the new buckets and rejects unknown subkeys', () => {
  const ok = graph([
    { id: 'root', modifiers: {} },
    { id: 'n', modifiers: {
      resistances: { fire: 0.12, all: 0.05 }, maxResistances: { fire: 0.01 },
      critical: { chance: 0.2, multiplier: 0.3 },
      regeneration: { flat: { life: 2 }, percent: { mana: 0.01 }, rate: { energyShield: 0.1 } },
      block: 0.04, movementSpeed: 0.03, maxEnergyShield: 15,
      increased: { maxEnergyShield: 0.1 }, energyShieldRechargeRate: 0.15
    } }
  ], [['root', 'n']]);
  assert.equal(ok.nodes[1].modifiers.resistances.fire, 0.12);
  for (const bad of [
    { resistances: { shadow: 0.1 } }, { maxResistances: { all: 0.01, holy: 0.02 } },
    { critical: { multiplierBonus: 0.2 } }, { regeneration: { burst: { life: 1 } } },
    { regeneration: { flat: { stamina: 1 } } }, { increased: { maxEnergyShield: 0.1, speed: 0.2 } },
    { blockChance: 0.04 }, { energyShield: 10 }
  ]) {
    assert.throws(() => graph([{ id: 'root', modifiers: {} }, { id: 'n', modifiers: bad }], [['root', 'n']]), /Unknown|must be an object/, JSON.stringify(bad));
  }
});

test('aggregate sums the new families, expanding "all" to elementals only', () => {
  const tree = graph([
    { id: 'root', modifiers: {} },
    { id: 'a', modifiers: { resistances: { fire: 0.1, all: 0.05 }, maxResistances: { all: 0.01 }, critical: { chance: 0.2 }, block: 0.03, movementSpeed: 0.02 } },
    { id: 'b', modifiers: { resistances: { chaos: 0.15 }, maxResistances: { chaos: 0.02 }, critical: { multiplier: 0.25 }, regeneration: { flat: { life: 1.5 }, percent: { life: 0.006 }, rate: { mana: 0.2 } }, maxEnergyShield: 12, energyShieldRechargeRate: 0.1, increased: { maxEnergyShield: 0.08 } } }
  ], [['root', 'a'], ['a', 'b']]);
  const agg = passive.aggregateEffects(tree, allocateAll(tree, ['a', 'b']));
  const close = (a, b) => Math.abs(a - b) < 1e-9;
  for (const [k, v] of Object.entries({ fire: 0.15, cold: 0.05, lightning: 0.05, chaos: 0.15 })) assert.ok(close(agg.resistances[k], v), 'resistances.' + k);
  for (const [k, v] of Object.entries({ fire: 0.01, cold: 0.01, lightning: 0.01, chaos: 0.02 })) assert.ok(close(agg.maxResistances[k], v), 'maxResistances.' + k);
  assert.deepEqual(agg.critical, { chance: 0.2, multiplier: 0.25 });
  assert.equal(agg.block, 0.03);
  assert.equal(agg.movementSpeed, 0.02);
  assert.equal(agg.maxEnergyShield, 12);
  assert.equal(agg.energyShieldRechargeRate, 0.1);
  assert.equal(agg.increased.maxEnergyShield, 0.08);
  assert.deepEqual(agg.regeneration, {
    flat: { life: 1.5, mana: 0, energyShield: 0 },
    percent: { life: 0.006, mana: 0, energyShield: 0 },
    rate: { life: 0, mana: 0.2, energyShield: 0 }
  });
});

// ---------- Fase 1: consumo em applyPassiveEffects ----------

test('applyPassiveEffects composes resistances, caps and block onto the gear values', () => {
  const tree = graph([
    { id: 'root', modifiers: {} },
    { id: 'n', modifiers: { resistances: { fire: 0.2, all: 0.1 }, maxResistances: { fire: 0.03 }, block: 0.05 } }
  ], [['root', 'n']]);
  const applied = passive.applyPassiveEffects(BASE_CHAR(), tree, allocateAll(tree, ['n']));
  assert.ok(Math.abs(applied.defense.resistances.fire - 0.4) < 1e-9);
  assert.equal(applied.defense.resistances.cold, 0.1);
  assert.equal(applied.defense.resistances.chaos, 0);
  assert.deepEqual(applied.defense.resistanceCaps, { fire: 0.78, cold: 0.75, lightning: 0.75, chaos: 0.75 });
  assert.ok(Math.abs(applied.defense.blockChance - 0.15) < 1e-9);
});

test('critical composes PoE-style: chance scales the base, multiplier adds', () => {
  const tree = graph([
    { id: 'root', modifiers: {} },
    { id: 'n', modifiers: { critical: { chance: 0.5, multiplier: 0.3 } } }
  ], [['root', 'n']]);
  const applied = passive.applyPassiveEffects(BASE_CHAR(), tree, allocateAll(tree, ['n']));
  assert.equal(applied.critical.chance, 0.05 * 1.5);
  assert.equal(applied.critical.multiplier, 1.8);
});

test('regeneration composes flat + percent-of-max, scaled by rate; ES recharge scales the base trickle', () => {
  const tree = graph([
    { id: 'root', modifiers: {} },
    { id: 'n', modifiers: {
      regeneration: { flat: { life: 2, energyShield: 1 }, percent: { life: 0.01, mana: 0.02 }, rate: { life: 0.5, mana: 0.25 } },
      energyShieldRechargeRate: 1, maxEnergyShield: 10, increased: { maxEnergyShield: 0.5 }
    } }
  ], [['root', 'n']]);
  const applied = passive.applyPassiveEffects(BASE_CHAR(), tree, allocateAll(tree, ['n']));
  assert.equal(applied.resources.energyShield.max, 30);            // (10 + 10) x 1.5
  assert.equal(applied.regeneration.life, (0 + 2 + 0.01 * 100) * 1.5);
  assert.equal(applied.regeneration.mana, (3 + 0.02 * 50) * 1.25);
  assert.equal(applied.regeneration.energyShield, 0.35 * 2 + 1);    // base x (1+recharge) + flat ES regen
});

test('energy shield max and movement speed compose; legacy equivalence holds with no new passives', () => {
  const tree = graph([
    { id: 'root', modifiers: {} },
    { id: 'n', modifiers: { maxLife: 10 } }
  ], [['root', 'n']]);
  const base = BASE_CHAR();
  const applied = passive.applyPassiveEffects(base, tree, allocateAll(tree, ['n']));
  assert.deepEqual(applied.critical, base.critical);
  assert.deepEqual(applied.regeneration, base.regeneration);
  assert.deepEqual(applied.defense.resistances, base.defense.resistances);
  assert.deepEqual(applied.defense.resistanceCaps, { fire: 0.75, cold: 0.75, lightning: 0.75, chaos: 0.75 });
  assert.equal(applied.defense.blockChance, base.defense.blockChance);
  assert.equal(applied.movementSpeed, base.movementSpeed);
  assert.equal(applied.resources.energyShield.max, base.resources.energyShield.max);
});

test('combat honours raised resistance caps and defaults to the legacy 0.75', () => {
  const capped = combat.createCombatant({ defense: { resistances: { fire: 0.9 }, resistanceCaps: { fire: 0.8 } } });
  assert.equal(capped.defense.resistances.fire, 0.8);
  const legacy = combat.createCombatant({ defense: { resistances: { fire: 0.9 } } });
  assert.equal(legacy.defense.resistances.fire, 0.75);
  const hit = combat.resolveHit(capped, { fire: 100 }, { evaded: false, blocked: false });
  assert.equal(Math.round(hit.outcome.lifeLost + hit.outcome.energyShieldLost), 20); // 100 x (1 - .8)
});

test('aura modifier application clamps resistances to the supplied caps, not 0.75', () => {
  const state = auras.createAuraState({ mana: { max: 100, current: 100 }, auras: [{ id: 'x', reservation: { type: 'percent', value: 0.25 }, modifiers: {} }], activeAuraIds: ['x'] });
  const out = auras.applyAuraModifiers({ damage: { physical: 1 }, defense: { resistances: { fire: 0.78, cold: 0, lightning: 0, chaos: 0 }, resistanceCaps: { fire: 0.8, cold: 0.75, lightning: 0.75, chaos: 0.75 } } }, state);
  assert.equal(out.defense.resistances.fire, 0.78);
  assert.equal(out.defense.resistanceCaps.fire, 0.8);
});

// ---------- Fase 1: adaptador ----------

function modifiersOf(stats) {
  const dataset = { nodes: {
    root: { out: ['n'], in: [] },
    n: { skill: true, stats, out: [], in: ['root'] }
  } };
  const { tree } = adapter.analyzeDataset(dataset);
  return tree.nodes.find(node => node.id === 'n').modifiers;
}

test('adapter maps the new family lines to the new vocabulary', () => {
  assert.deepEqual(modifiersOf(['+15% to Fire Resistance']), { resistances: { fire: 0.15 } });
  assert.deepEqual(modifiersOf(['+10% to all Elemental Resistances']), { resistances: { all: 0.1 } });
  assert.deepEqual(modifiersOf(['+13% to Chaos Resistance']), { resistances: { chaos: 0.13 } });
  assert.deepEqual(modifiersOf(['+1% to maximum Fire Resistance']), { maxResistances: { fire: 0.01 } });
  assert.deepEqual(modifiersOf(['+2% to all maximum Elemental Resistances']), { maxResistances: { all: 0.02 } });
  assert.deepEqual(modifiersOf(['+20 to maximum Energy Shield']), { maxEnergyShield: 20 });
  assert.deepEqual(modifiersOf(['5% increased maximum Energy Shield']), { increased: { maxEnergyShield: 0.05 } });
  assert.deepEqual(modifiersOf(['15% increased Energy Shield Recharge Rate']), { energyShieldRechargeRate: 0.15 });
  assert.deepEqual(modifiersOf(['20% increased Critical Strike Chance']), { critical: { chance: 0.2 } });
  assert.deepEqual(modifiersOf(['+12% to Critical Strike Multiplier']), { critical: { multiplier: 0.12 } });
  assert.deepEqual(modifiersOf(['+4% Chance to Block Attack Damage']), { block: 0.04 });
  assert.deepEqual(modifiersOf(['4% Chance to Block Spell Damage']), { block: 0.04 });
  assert.deepEqual(modifiersOf(['3% increased Movement Speed']), { movementSpeed: 0.03 });
  assert.deepEqual(modifiersOf(['Regenerate 10 Life per second']), { regeneration: { flat: { life: 10 } } });
  assert.deepEqual(modifiersOf(['Regenerate 1.6% of Life per second']), { regeneration: { percent: { life: 0.016 } } });
  assert.deepEqual(modifiersOf(['Regenerate 5 Mana per second']), { regeneration: { flat: { mana: 5 } } });
  assert.deepEqual(modifiersOf(['Regenerate 100 Energy Shield per second']), { regeneration: { flat: { energyShield: 100 } } });
  assert.deepEqual(modifiersOf(['Regenerate 1.5% of Energy Shield per second']), { regeneration: { percent: { energyShield: 0.015 } } });
  assert.deepEqual(modifiersOf(['20% increased Mana Regeneration Rate']), { regeneration: { rate: { mana: 0.2 } } });
  assert.deepEqual(modifiersOf(['15% increased Life Regeneration rate']), { regeneration: { rate: { life: 0.15 } } });
});

test('adapter maps combined forms and generic damage', () => {
  assert.deepEqual(modifiersOf(['+10 to Strength and Intelligence']), { attributes: { strength: 10, intelligence: 10 } });
  assert.deepEqual(modifiersOf(['+20 to Dexterity and Intelligence']), { attributes: { dexterity: 20, intelligence: 20 } });
  assert.deepEqual(modifiersOf(['12% increased Damage']), { damage: { flat: {}, increased: { physical: 0.12, fire: 0.12, cold: 0.12, lightning: 0.12, chaos: 0.12 }, more: {} } });
  assert.deepEqual(modifiersOf(['10% increased Elemental Damage']), { damage: { flat: {}, increased: { fire: 0.1, cold: 0.1, lightning: 0.1 }, more: {} } });
  assert.deepEqual(modifiersOf(['10% increased Evasion Rating and Armour']), { increased: { evasion: 0.1, armor: 0.1 } });
});

test('adapter still fails closed on qualified variants of the new families', () => {
  // ('+3% Chance to Block Attack Damage while holding a Shield' and
  // '20% increased Critical Strike Chance with Spells' left this fixture in
  // Etapa 2 Fase 4: qualified block/critical are mapped now, into the
  // qualified buckets — see tests/mecanicas-fase4.test.js. The temporal /
  // state conditions below stay unmapped.)
  const lines = [
    '5% increased Movement Speed while on Full Energy Shield',
    '+15% to Fire Resistance while on Low Life',
    'Regenerate 1% of Life per second while moving'
  ];
  for (const line of lines) assert.deepEqual(modifiersOf([line]), {}, line);
});

// ---------- Fase 2: wiring nas bibliotecas ----------

test('summon withLimits swaps limits and preserves live entities', () => {
  let state = summons.createState();
  for (let i = 0; i < 5; i++) state = summons.summon(state, 'minion', { x: 0, y: 0 }).state;
  assert.equal(summons.summon(state, 'minion', { x: 0, y: 0 }).entity, null, 'default limit is 5');
  const raised = summons.withLimits(state, { minion: 7, totem: 3, trap: 10, mine: 10 });
  assert.equal(raised.entities.length, 5, 'entities preserved');
  assert.equal(summons.getLimit(raised, 'minion'), 7);
  assert.ok(summons.summon(raised, 'minion', { x: 0, y: 0 }).entity, 'sixth minion fits the raised limit');
  const lowered = summons.withLimits(raised, { minion: 2, totem: 1, trap: 10, mine: 10 });
  assert.equal(lowered.entities.length, 5, 'lowering the limit never deletes entities');
  assert.equal(summons.getLimit(lowered, 'totem'), 1, 'totem limit follows limits.totem via flags.maxTotems');
});

// ---------- Fase 1+2: o loop jogável (harness de DOM falso) ----------

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('class ValeScene'));
assert.ok(inline, 'game inline script exists');
const bases = require('../equipment-bases.js');
const classes = require('../character-classes.js');

function browser(seed = null, options = {}) {
  const elements = new Map();
  class Element {
    constructor(sel) { this.sel = sel; this.style = {}; this.dataset = {}; this.attrs = {}; this.listeners = {}; this.textContent = ''; this.children = []; this._innerHTML = ''; this.innerHTML = ''; this.value = ''; this.disabled = false; this.className = ''; this.hidden = false; this._classes = new Set(['hidden']); }
    get innerHTML() { return this._innerHTML } set innerHTML(value) { this._innerHTML = value; if (value === '') this.children = [] }
    get classList() { return { add: (x) => this._classes.add(x), remove: (x) => this._classes.delete(x), contains: (x) => this._classes.has(x), toggle: (x, v) => { const on = v === undefined ? !this._classes.has(x) : v; on ? this._classes.add(x) : this._classes.delete(x); return on; } }; }
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn) }
    click() { if (this.onclick) this.onclick(); for (const f of this.listeners.click || []) f({ target: this }); }
    setAttribute(k, v) { this.attrs[k] = String(v) } getAttribute(k) { return this.attrs[k] ?? null }
    appendChild(child) { this.children.push(child) } focus() {} select() {}
  }
  const get = sel => { if (!elements.has(sel)) elements.set(sel, new Element(sel)); return elements.get(sel); };
  const store = new Map(); const initial = seed instanceof Map ? seed : (seed ? Object.entries(seed) : []); for (const [k, v] of initial) store.set(k, v);
  const localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const gameMath = Object.create(Math); gameMath.random = () => .99;
  const timers = new Map(); let timerId = 0; const setTimeout = (fn) => { const id = ++timerId; timers.set(id, fn); return id }; const clearTimeout = id => timers.delete(id);
  const flushTimers = () => { for (const [id, fn] of [...timers]) { timers.delete(id); fn() } };
  class Scene { constructor() {} }
  const Phaser = { Scene, CANVAS: 'CANVAS', Scale: { NONE: 'NONE' }, Game: class { constructor() {} } };
  const document = { querySelector: get, querySelectorAll: () => [], createElement: () => new Element('created'), getElementById: get };
  const window = { SAVE_ENABLED: !!options.saves, ValeCombatSystems: combat, ValeSummonSystems: summons, ValeAuraSystems: auras, ValePassiveSystems: passive, ValeEquipmentBases: bases, ValeCharacterClasses: classes, addEventListener() {} };
  const ctx = { window, document, localStorage, Phaser, Math: gameMath, Map, Set, Array, Object, Number, String, JSON, Date, console,
    setTimeout, clearTimeout, navigator: { clipboard: { writeText: async () => {} } } };
  vm.runInNewContext(inline, ctx, { filename: 'index.html:inline' });
  return { get, store, localStorage, flushTimers, window };
}
const exportSave = game => { game.get('#saveExport').click(); return JSON.parse(game.get('#saveJson').value); };
const importSave = (game, save) => { game.get('#saveJson').value = JSON.stringify(save); game.get('#saveImport').click(); };

// Etapa 3 Parte A: the loop tests below walk REAL paths of the new class
// tree dataset (the old authored paths — arcane-reserve/mente-clara, the
// road to Geada Profunda, the road to the Pacto — no longer exist as ids).
// Paths and expectations are computed from the tree itself via the public
// API; the invariants under test (regen follows applied intelligence, the
// flag lands in stats(), the Pacto reserves mana and raises the limit)
// are unchanged.
const classTree = passive.createClassTree();
const treeAdj = new Map(classTree.nodes.map(n => [n.id, []]));
for (const [a, b] of classTree.connections) { treeAdj.get(a).push(b); treeAdj.get(b).push(a); }
function treePath(fromId, toId) {
  const prev = new Map([[fromId, null]]);
  const queue = [fromId];
  while (queue.length) {
    const current = queue.shift();
    if (current === toId) break;
    for (const next of treeAdj.get(current)) {
      if (!prev.has(next)) { prev.set(next, current); queue.push(next); }
    }
  }
  assert.ok(prev.has(toId), toId + ' reachable from ' + fromId);
  const path = [];
  for (let at = toId; at !== null; at = prev.get(at)) path.unshift(at);
  return path;
}
function pathAggregates(classId, path) {
  let state = passive.createState(classTree, { classId, startingPoints: path.length });
  for (const id of path.slice(1)) state = passive.allocateNode(classTree, state, id);
  return passive.aggregateEffects(classTree, state);
}
function treeSave(classId, path) {
  return { version: 2, classId, allocatedIds: path, unspentPoints: 0, totalPoints: path.length - 1 };
}

test('loop: a fresh legacy character keeps the exact pre-Etapa-2 combat numbers', () => {
  const game = browser(null, { saves: true });
  const api = game.window.valePassiveAPI;
  assert.deepEqual({ ...api.getCombatant().critical }, { chance: 0.05, multiplier: 1.5 });
  const s = api.getStats();
  assert.deepEqual({ ...s.regeneration }, { life: 0, mana: 3, energyShield: 0.35 });
  assert.deepEqual({ ...s.defense.resistanceCaps }, { fire: 0.75, cold: 0.75, lightning: 0.75, chaos: 0.75 });
  assert.deepEqual({ ...s.flags }, { cannotBeFrozen: false, cannotBeStunned: false, lifeLeech: false });
  assert.equal(s.move, 1.15, 'gear movement (Botas +15%) flows through the new movementSpeed composition untouched');
  assert.equal(s.shieldMax, 5);
});

test('loop: intelligence-derived mana regeneration follows the APPLIED intelligence (correction term)', () => {
  const game = browser(null, { saves: true });
  game.window.valeCharacterAPI.newGameWithClass('feiticeira');
  const api = game.window.valePassiveAPI;
  assert.equal(api.getStats().regeneration.mana, 3.3);   // int 16: 3 + 6 x .05
  // Shortest real path to a node carrying intelligence; whatever the path
  // sums to, the regen must follow the APPLIED intelligence, not the base.
  const target = classTree.nodes
    .filter(n => n.modifiers.attributes && n.modifiers.attributes.intelligence > 0)
    .map(n => ({ id: n.id, path: treePath('start-feiticeira', n.id) }))
    .sort((a, b) => a.path.length - b.path.length)[0];
  const path = target.path;
  const intDelta = pathAggregates('feiticeira', path).attributes.intelligence;
  assert.ok(intDelta > 0, 'the walked path really grants intelligence');
  const save = exportSave(game);
  save.passiveTree = treeSave('feiticeira', path);
  save.progression.points = 0;
  importSave(game, save);
  assert.equal(api.getStats().intelligence, 16 + intDelta);
  assert.ok(Math.abs(api.getStats().regeneration.mana - (3 + (16 + intDelta - 10) * 0.05)) < 1e-9,
    'regen follows the applied intelligence — not the pre-passive 3.3');
});

test('loop: cannotBeFrozen flag is read into stats() once Geada Profunda is allocated', () => {
  const game = browser(null, { saves: true });
  game.window.valeCharacterAPI.newGameWithClass('feiticeira');
  const api = game.window.valePassiveAPI;
  assert.equal(api.getStats().flags.cannotBeFrozen, false);
  const save = exportSave(game);
  save.passiveTree = treeSave('feiticeira', treePath('start-feiticeira', 'geada-profunda'));
  save.progression.points = 0;
  importSave(game, save);
  assert.equal(api.getStats().flags.cannotBeFrozen, true);
});

test('loop: Pacto dos Muitos charges its mana reservation and raises the minion limit', () => {
  const game = browser(null, { saves: true });
  game.window.valeCharacterAPI.newGameWithClass('necromante');
  const api = game.window.valePassiveAPI;
  const path = treePath('start-necromante', 'marco-pacto-dos-muitos');
  // Parte F supersession: the inner mesh shortened the road to the
  // Pacto (10 nodes, no intelligence on it), so the pool fell to 58 and
  // the summon clicks below starved on mana at 5 — short of the limit
  // of 6 this test exists to prove (the game is unchanged: the Pacto
  // still reserves 20 and grants +1, as the aggregates show). The walk
  // therefore continues past the Pacto along its own falcão edge to
  // viagem-pagina-23, the nearest intelligence travel (+10) — every
  // expectation below is still computed from the walked path itself.
  path.push(...treePath('viagem-falcao-51', 'viagem-pagina-23'));
  const agg = pathAggregates('necromante', path);
  assert.equal(agg.reservedMana, 20, 'the Pacto itself reserves 20 mana, as always');
  // The necromancer's mana pool: base 58 + flat maxMana + 2 per intelligence,
  // all summed over the real dataset path.
  const manaMax = 58 + agg.maxMana + 2 * agg.attributes.intelligence;
  const save = exportSave(game);
  save.passiveTree = treeSave('necromante', path);
  save.progression.points = 0;
  save.combat.mana = manaMax;
  importSave(game, save);
  assert.equal(api.getStats().manaMax, manaMax);
  assert.match(game.get('#abilityState').textContent,
    new RegExp('Mana livre ' + (manaMax - 20) + '/' + manaMax), 'reservedMana 20 is really reserved');
  const eff = Math.max(0, agg.reservationEfficiency.mana) / 100;
  const auraPct = Math.round(0.25 / (1 + eff) * 100);
  assert.match(game.get('#auraToggle').textContent, new RegExp('reserva ' + auraPct + '%'),
    'reservationEfficiency from the path scales the aura reservation');
  const limit = 5 + agg.minionLimits.minions;
  for (let i = 0; i < 10; i++) game.get('#summonMinion').click();
  assert.match(game.get('#abilityState').textContent, new RegExp('minion ' + limit),
    'minion limit is 5 + ' + agg.minionLimits.minions + ' from the path (incl. the Pacto)');
});

test('loop: without the Pacto path the necromancer keeps the legacy limit and free mana', () => {
  const game = browser(null, { saves: true });
  game.window.valeCharacterAPI.newGameWithClass('necromante');
  assert.match(game.get('#abilityState').textContent, /Mana livre 58\/58/);
  for (let i = 0; i < 7; i++) game.get('#summonMinion').click();
  assert.match(game.get('#abilityState').textContent, /minion 5/, 'legacy default limit');
});

test('loop wiring is present in the page source (critical and leech read from stats)', () => {
  assert.match(inline, /critical:s\.critical\|\|\{chance:\.05,multiplier:1\.5\}/);
  assert.match(inline, /applyLifeLeech\(s,dealt\)/);
  assert.match(inline, /SUMMON\.withLimits/);
  assert.match(inline, /PASSIVE_RESERVATION_ID='reserva-passiva'/);
});
