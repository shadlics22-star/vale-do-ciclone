'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const combat = require('../combat-systems.js');
const summons = require('../summon-systems.js');
const auras = require('../aura-systems.js');
const passives = require('../passive-systems.js');
const bases = require('../equipment-bases.js');
const gemModule = require('../gem-systems.js');
const gemItems = require('../gem-items.js');
const socketSystems = require('../socket-systems.js');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('class ValeScene'));
assert.ok(inline, 'game inline script exists');

// Fase 6B wiring suite: gem-items.js + socket-systems.js plugged into the
// real game. valeGemAPI now runs over the game's own state/save; the save
// (still version 3, no bump) persists socketColors/socketGroups/
// socketedGems per item plus the gem inventory (gemState). Legacy saves
// without any of it load with the 6A idempotent defaults.
function browser(seed = null, options = {}) {
  const elements = new Map();
  class Element {
    constructor(sel) { this.sel=sel; this.style={}; this.dataset={}; this.attrs={}; this.listeners={}; this.textContent=''; this.children=[]; this._innerHTML=''; this.innerHTML=''; this.value=''; this.disabled=false; this.className=''; this.hidden=false; this._classes=new Set(['hidden']); }
    get innerHTML(){return this._innerHTML} set innerHTML(value){this._innerHTML=value;if(value==='')this.children=[]}
    get classList(){ return {add:(x)=>this._classes.add(x),remove:(x)=>this._classes.delete(x),contains:(x)=>this._classes.has(x),toggle:(x,v)=>{const on=v===undefined?!this._classes.has(x):v;on?this._classes.add(x):this._classes.delete(x);return on;}}; }
    addEventListener(k,fn){(this.listeners[k] ||= []).push(fn)}
    click(){if(this.onclick)this.onclick();for(const f of this.listeners.click||[])f({target:this});}
    setAttribute(k,v){this.attrs[k]=String(v)} getAttribute(k){return this.attrs[k]??null}
    appendChild(child){this.children.push(child)} focus(){} select(){}
  }
  const get = sel => { if(!elements.has(sel)) elements.set(sel,new Element(sel)); return elements.get(sel); };
  const store = new Map(); const initial=seed instanceof Map?seed:(seed?Object.entries(seed):[]); for(const [k,v] of initial)store.set(k,v);
  const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{store.set(k,String(v))},removeItem:k=>store.delete(k)};
  const gameMath=Object.create(Math); gameMath.random=options.random||(()=>.99);
  const timers=new Map();let timerId=0;const setTimeout=(fn)=>{const id=++timerId;timers.set(id,fn);return id};const clearTimeout=id=>timers.delete(id);
  const flushTimers=()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn()}};
  class Scene { constructor(){} }
  const Phaser={Scene,CANVAS:'CANVAS',Scale:{NONE:'NONE'},Game:class{constructor(){}}};
  const document={querySelector:get,querySelectorAll:()=>[],createElement:()=>new Element('created'),getElementById:get};
  const window={SAVE_ENABLED:!!options.saves,ValeCombatSystems:combat,ValeSummonSystems:summons,ValeAuraSystems:auras,ValePassiveSystems:passives,ValeEquipmentBases:bases,ValeGemSystems:gemModule,addEventListener(){}};
  if(!options.noGemItems) window.ValeGemItems=gemItems;
  if(!options.noSockets) window.ValeSocketSystems=socketSystems;
  const ctx={window,document,localStorage,Phaser,Math:gameMath,Map,Set,Array,Object,Number,String,JSON,Date,console,
    setTimeout,clearTimeout,navigator:{clipboard:{writeText:async()=>{}}}};
  vm.runInNewContext(inline,ctx,{filename:'index.html:inline'});
  return {get,store,localStorage,flushTimers,window};
}

const exportSave = game => { game.get('#saveExport').click(); return JSON.parse(game.get('#saveJson').value); };
const importSave = (game, save) => { game.get('#saveJson').value = JSON.stringify(save); game.get('#saveImport').click(); };
const layoutsOf = save => Object.fromEntries(save.gear.map(g => [g.id, { c: g.socketColors, g: g.socketGroups, s: g.socketedGems }]));

test('gem-items.js and socket-systems.js are loaded by the page in dependency order', () => {
  const equip = html.indexOf('src="./equipment-bases.js"');
  const items = html.indexOf('src="./gem-items.js"');
  const sockets = html.indexOf('src="./socket-systems.js"');
  assert.ok(items > equip, 'gem-items after equipment-bases');
  assert.ok(sockets > items, 'socket-systems after gem-items (it resolves ValeGemItems at load)');
  assert.ok(sockets < html.indexOf('class ValeScene'), 'both before the game script');
});

test('fresh boot: valeGemAPI runs over the real gear and the save persists layouts + gemState (still v3)', () => {
  const game = browser(null,{saves:true});
  const api = game.window.valeGemAPI;
  assert.ok(api, 'valeGemAPI published');
  for (const m of ['socketGem', 'unsocketGem', 'getItemSockets', 'getGemInventory', 'resolveItem', 'grantCharacterXp']) {
    assert.equal(typeof api[m], 'function', 'contract method ' + m);
  }
  const sword = api.getItemSockets('base-0');
  assert.equal(sword.socketCount, 6);
  assert.equal(sword.sockets.length, 6);
  for (const s of sword.sockets) {
    assert.ok(['red', 'green', 'blue', 'white'].includes(s.color), 'socket color rolled');
    assert.ok(Number.isInteger(s.group), 'socket has a link group');
    assert.equal(s.gem, null);
  }
  assert.deepEqual(api.getGemInventory(), [], 'gem bag starts empty');
  const save = exportSave(game);
  assert.equal(save.version, 3, 'no save version bump');
  assert.deepEqual(save.gemState, { gems: [], inventory: [], nextGemSeq: 1 });
  for (const g of save.gear) {
    assert.equal(g.socketColors.length, g.socketCount, g.id + ' colors');
    assert.equal(g.socketedGems.length, g.socketCount, g.id + ' socketed');
    assert.deepEqual(g.socketedGems, Array(g.socketCount).fill(null));
    const flat = g.socketGroups.flat().slice().sort((a, b) => a - b);
    assert.deepEqual(flat, Array.from({ length: g.socketCount }, (_, i) => i), g.id + ' groups partition the sockets');
  }
});

test('legacy save without layouts or gemState loads, gains layouts once, and they are idempotent', () => {
  const first = browser(null,{saves:true});
  const withLayouts = exportSave(first);
  const legacy = JSON.parse(JSON.stringify(withLayouts));
  delete legacy.gemState;
  for (const g of legacy.gear) { delete g.socketColors; delete g.socketGroups; delete g.socketedGems; }

  const second = browser(null,{saves:true});
  importSave(second, legacy);
  assert.doesNotMatch(second.get('#saveStatus').textContent, /recusada/i, 'legacy save accepted');
  const reloaded = exportSave(second);
  assert.ok(reloaded.gemState, 'gemState written after legacy load');
  for (const g of reloaded.gear) assert.ok(Array.isArray(g.socketColors), g.id + ' gained a layout');

  const third = browser(null,{saves:true});
  importSave(third, reloaded);
  assert.deepEqual(layoutsOf(exportSave(third)), layoutsOf(reloaded), 'persisted layouts survive a reload byte-for-byte (no re-roll)');
});

test('corrupt gem wiring in a save is rejected and the current game is untouched', () => {
  const game = browser(null,{saves:true});
  const good = exportSave(game);
  const sword = good.gear.find(g => g.id === 'base-0');
  sword.socketColors = ['red', 'red', 'red', 'red', 'red', 'red'];
  sword.socketGroups = [[0, 1, 2, 3, 4, 5]];
  sword.socketedGems = ['gem-1', null, null, null, null, null];

  const bothPlaces = JSON.parse(JSON.stringify(good));
  bothPlaces.gemState = { gems: [{ uid: 'gem-1', defId: 'ciclone', level: 1, xp: 0, quality: 0 }], inventory: ['gem-1'], nextGemSeq: 2 };
  importSave(game, bothPlaces);
  assert.match(game.get('#saveStatus').textContent, /recusada/i, 'gem socketed AND in the bag is refused');
  assert.deepEqual(exportSave(game).gemState, { gems: [], inventory: [], nextGemSeq: 1 }, 'state untouched after refusal');

  const noState = JSON.parse(JSON.stringify(good));
  delete noState.gemState;
  importSave(game, noState);
  assert.match(game.get('#saveStatus').textContent, /recusada/i, 'socketed gem without gemState is refused');

  const badDef = JSON.parse(JSON.stringify(good));
  badDef.gemState = { gems: [{ uid: 'gem-1', defId: 'gema-inventada', level: 1, xp: 0, quality: 0 }], inventory: [], nextGemSeq: 2 };
  importSave(game, badDef);
  assert.match(game.get('#saveStatus').textContent, /recusada/i, 'unknown gem def is refused');
});

const MON = hp => ({ x: 165, y: 112, hp, max: 10000, speed: 0, damage: 0, hit: 999, phase: 0, tough: false, flash: 0 });
function scenario(game, monsters, extra = {}) {
  const s = exportSave(game);
  s.hp = 100; s.respawn = 0; s.attackTimer = 5; s.manualTimer = 0;
  s.world.player = { x: 165, y: 112 };
  s.world.monsters = monsters;
  Object.assign(s, extra);
  importSave(game, s);
  return game;
}

test('item drops are generated with a full socket layout and registered in the API', () => {
  const game = scenario(browser(null,{saves:true, random:()=>.9}), [MON(34)]); // Fase 3: 0.9 acerta (chance 0.925; 0.99 erraria sempre) e a armadura do monstro (10) reduz o swing legado de 35.1 para ~34.1 — 34 HP morre num swing, como os 35 morriam no legado
  game.window.valePhaserHooks.pointer(); // first kill always drops an item
  game.window.valePhaserHooks.update(0.016); // one tick filters the corpse so the save stays valid
  const save = exportSave(game);
  const drop = save.gear.find(g => g.id.startsWith('drop-'));
  assert.ok(drop, 'a drop entered the gear list');
  assert.equal(drop.socketColors.length, drop.socketCount, 'colors generated at creation, not only on load');
  assert.equal(drop.socketedGems.length, drop.socketCount);
  assert.deepEqual(drop.socketedGems, Array(drop.socketCount).fill(null));
  assert.deepEqual(drop.socketGroups.flat().slice().sort((a, b) => a - b), Array.from({ length: drop.socketCount }, (_, i) => i));
  assert.equal(game.window.valeGemAPI.getItemSockets(drop.id).socketCount, drop.socketCount, 'drop is registered in valeGemAPI');
  assert.deepEqual(save.gemState.gems, [], 'no gem dropped on a 0.9 roll (6% chance missed)');
});

test('boss kills always drop a gem into the gem bag', () => {
  const game = browser(null,{saves:true, random:()=>.9}); // Fase 3: 0.9 acerta o chefe (chance 0.913); 0.99 erraria sempre (teto 0.95)
  const s = exportSave(game);
  s.hp = 100; s.respawn = 0; s.attackTimer = 5; s.manualTimer = 0;
  s.world.player = { x: 165, y: 112 };
  s.world.monsters = [{ ...MON(32), boss: true }]; // Fase 3: a armadura do chefe (25) reduz o swing de 35.1 para ~32.8 — 32 HP morre num swing
  s.world.bossSpawned = true;
  importSave(game, s);
  game.window.valePhaserHooks.pointer();
  game.window.valePhaserHooks.update(0.016);
  const save = exportSave(game);
  assert.equal(save.gemState.gems.length, 1, 'exactly one gem from the boss');
  // [catalogo-v1] ajuste minimo documentado no DEVLOG: o pool de suportes
  // cresceu de 8 para 20 com o catalogo aprovado; a semantica do sorteio
  // (uniforme no pool) nao mudou — floor(0.9 x 20) = 18 -> servo-feroz.
  assert.equal(save.gemState.gems[0].defId, 'servo-feroz', 'deterministic roll: 0.9 -> support #18');
  assert.deepEqual(save.gemState.inventory, [save.gemState.gems[0].uid], 'the gem waits in the gem bag');
  assert.equal(game.window.valeGemAPI.getGemInventory().length, 1);
});

test('normal kills drop gems at the documented chance (roll forced to 0)', () => {
  const game = scenario(browser(null,{saves:true, random: () => 0 }), [MON(35)]);
  game.window.valePhaserHooks.pointer();
  game.window.valePhaserHooks.update(0.016);
  const save = exportSave(game);
  assert.equal(save.gemState.gems.length, 1);
  assert.equal(save.gemState.gems[0].defId, 'ciclone', 'roll 0 -> active pool, first active');
  assert.deepEqual(save.gemState.inventory, [save.gemState.gems[0].uid]);
});

test('destroying an item returns its socketed gems to the gem bag — gems are never deleted', () => {
  const game = browser(null,{saves:true, random:()=>.9}); // Fase 3: 0.9 acerta (chance 0.925); 0.99 erraria sempre
  const s = exportSave(game);
  const sword = s.gear.find(g => g.id === 'base-0');
  sword.socketColors = ['red', 'red', 'red', 'red', 'red', 'red'];
  sword.socketGroups = [[0, 1, 2, 3, 4, 5]];
  sword.socketedGems = ['gem-1', null, null, null, null, null];
  s.gemState = { gems: [{ uid: 'gem-1', defId: 'ciclone', level: 1, xp: 0, quality: 0 }], inventory: [], nextGemSeq: 2 };
  s.world.player = { x: 165, y: 112 };
  s.world.monsters = [MON(18)]; // the socketed bare Ciclone (19 damage) is what swings now; Fase 3: a armadura (10) reduz o golpe para ~18.05, entao 18 HP morre num swing
  importSave(game, s);
  assert.deepEqual(game.window.valeGemAPI.getGemInventory(), [], 'gem starts socketed, not in the bag');

  // One kill first: the drop takes the gear list to 11 items, above the
  // save format's 10-item floor, so destroying the sword stays valid.
  game.window.valePhaserHooks.pointer();
  game.window.valePhaserHooks.update(0.016);
  game.get('#tabGear').click();
  game.get('#equipDestroy').click();

  const after = exportSave(game);
  assert.ok(!after.gear.some(g => g.id === 'base-0'), 'sword destroyed');
  assert.deepEqual(after.gemState.gems.map(g => g.uid), ['gem-1'], 'the gem instance still exists');
  assert.deepEqual(after.gemState.inventory, ['gem-1'], 'and it is back in the gem bag');
  assert.equal(game.window.valeGemAPI.getGemInventory()[0].defId, 'ciclone');
});

function craftBagItem(save, overrides = {}) {
  const item = { id: 'craft-1', name: 'Item de Teste', effect: '', short: 'Teste', on: false, dmg: 0, hp: 0, move: 0,
    slot: 'head', slotKey: 'head', rarity: 'common', socketCount: 0, baseId: 'elmos-1', baseClass: 'elmos',
    strength: 0, dexterity: 0, intelligence: 0, armor: 0, evasion: 0, mana: 0, energyShield: 0, blockChance: 0,
    fireRes: 0, coldRes: 0, lightningRes: 0, chaosRes: 0, ...overrides };
  save.gear.push(item); save.inventory.push(item.id);
  return item;
}

test('sell price formula: item level (base minLevel) x rarity x sockets, pinned values', () => {
  const game = browser(null,{saves:true});
  const s = exportSave(game);
  craftBagItem(s, { id: 'craft-weak', rarity: 'common', baseId: 'elmos-1', socketCount: 1 });
  craftBagItem(s, { id: 'craft-mid', rarity: 'rare', baseId: 'espadas-1h-2', socketCount: 4, slot: 'sword', slotKey: 'sword', baseClass: 'espadas-1h' });
  craftBagItem(s, { id: 'craft-strong', rarity: 'epic', baseId: 'armaduras-3', socketCount: 6, slot: 'body', slotKey: 'body', baseClass: 'armaduras' });
  importSave(game, s);
  const shop = game.window.valeShopAPI;
  // (4 + 6*minLevel) * rarityMult * (1 + 0.10*sockets); minLevel: tier1=1, tier2=4, tier3=8
  assert.equal(shop.getSellPrice('craft-weak'), 11, 'common tier 1, 1 socket: 10 * 1 * 1.1');
  assert.equal(shop.getSellPrice('craft-mid'), 157, 'rare tier 2, 4 sockets: 28 * 4 * 1.4 = 156.8 -> 157');
  assert.equal(shop.getSellPrice('craft-strong'), 749, 'epic tier 3, 6 sockets: 52 * 9 * 1.6 = 748.8 -> 749');
  assert.ok(shop.getSellPrice('craft-strong') > 50 * shop.getSellPrice('craft-weak'), 'top item is worth orders of magnitude more');
  assert.throws(() => shop.getSellPrice('nope'), /Unknown item id/);
});

test('selling a bag item credits gold, removes the item and returns its socketed gems first', () => {
  const game = browser(null,{saves:true});
  const s = exportSave(game);
  craftBagItem(s, { id: 'craft-gem', rarity: 'rare', baseId: 'elmos-2', socketCount: 2,
    socketColors: ['red', 'red'], socketGroups: [[0, 1]], socketedGems: ['gem-9', null] });
  s.gemState = { gems: [{ uid: 'gem-9', defId: 'dano-ampliado', level: 3, xp: 10, quality: 0 }], inventory: [], nextGemSeq: 10 };
  importSave(game, s);
  const price = game.window.valeShopAPI.sellItem('craft-gem');
  assert.equal(price, 134, 'rare tier 2 (minLevel 4), 2 sockets: 28 * 4 * 1.2 = 134.4 -> 134');
  const after = exportSave(game);
  assert.equal(after.gold, price, 'gold credited in the same operation (gold already lived in the save)');
  assert.ok(!after.gear.some(g => g.id === 'craft-gem'), 'item left the bag');
  assert.deepEqual(after.gemState.gems.map(g => g.uid), ['gem-9'], 'the socketed gem was NOT sold or deleted');
  assert.deepEqual(after.gemState.inventory, ['gem-9'], 'and it returned to the gem bag before the sale');
  assert.throws(() => game.window.valeShopAPI.sellItem('base-0'), /equipped/, 'equipped items must be unequipped first');
  assert.throws(() => game.window.valeShopAPI.sellItem('craft-gem'), /Unknown item id/, 'already sold');
});

test('selling respects the 10-item floor of the save format', () => {
  const game = browser(null,{saves:true});
  const s = exportSave(game);
  const ring = s.gear.find(g => g.id === 'base-9');
  ring.on = false; s.inventory = ['base-9']; s.selectedBagId = 'base-9';
  importSave(game, s);
  assert.throws(() => game.window.valeShopAPI.sellItem('base-9'), /at least 10/);
});

test('bag UI sells the selected item and shows the price on the button', () => {
  const game = browser(null,{saves:true});
  const s = exportSave(game);
  craftBagItem(s, { id: 'craft-ui', rarity: 'common', baseId: 'elmos-1', socketCount: 1 });
  importSave(game, s);
  game.get('#tabInventory').click();
  game.get('#baggrid').children[0].click();
  assert.equal(game.get('#bagSell').disabled, false);
  assert.equal(game.get('#bagSell').textContent, 'Vender · 11 ouro');
  game.get('#bagSell').click();
  assert.match(game.get('#feedback').textContent, /vendido por 11 ouro/);
  assert.equal(exportSave(game).gold, 11);
});

test('compareItems (pure): per-attribute deltas and the three verdicts', () => {
  const api = browser().window.valeCompareAPI;
  const strong = api.compareItems({ id: 'a', dmg: 10, hp: 0 }, { id: 'b', dmg: 4, hp: 8 });
  assert.equal(strong.deltas.dmg, 6);
  assert.equal(strong.deltas.hp, -8);
  assert.equal(strong.deltas.socketCount, 0);
  assert.equal(strong.against, 'b');
  assert.equal(strong.verdict, 'mais forte', 'score 30 vs 16');
  assert.equal(api.compareItems({ id: 'a', dmg: 1 }, { id: 'b', dmg: 4, hp: 8 }).verdict, 'mais fraco');
  const even = api.compareItems({ id: 'a', dmg: 4, hp: 8 }, { id: 'b', dmg: 4, hp: 8 });
  assert.equal(even.verdict, 'equivalente');
  assert.ok(Object.values(even.deltas).every(d => d === 0), 'identical items: every delta is zero');
  const fresh = api.compareItems({ id: 'a', armor: 10, socketCount: 3 }, null);
  assert.equal(fresh.verdict, 'novo', 'empty slot: everything is new, no comparison');
  assert.equal(fresh.against, null);
  assert.equal(fresh.deltas.armor, 10);
  assert.equal(fresh.deltas.socketCount, 3);
});

test('compare(itemId): empty slot, ring targets the weakest equipped ring', () => {
  const game = browser(null,{saves:true});
  const s = exportSave(game);
  craftBagItem(s, { id: 'craft-off', slot: 'offhand', slotKey: 'offhand', baseId: 'escudos-1', baseClass: 'escudos', armor: 10 });
  craftBagItem(s, { id: 'craft-ring', slot: 'ring', slotKey: 'ring1', baseId: 'aneis-1', baseClass: 'aneis', dmg: 5 });
  importSave(game, s);
  const cmp = game.window.valeCompareAPI;
  const off = cmp.compare('craft-off');
  assert.equal(off.targetSlot, 'offhand');
  assert.equal(off.verdict, 'novo', 'no offhand equipped at boot');
  assert.equal(off.deltas.armor, 10);
  // base-8 (ring1, +4 hp -> score 2) is weaker than base-9 (ring2, +1 dmg -> score 3)
  const ring = cmp.compare('craft-ring');
  assert.equal(ring.targetSlot, 'ring1');
  assert.equal(ring.against, 'base-8');
  assert.equal(ring.deltas.dmg, 5);
  assert.equal(ring.verdict, 'mais forte');
  assert.throws(() => cmp.compare('nope'), /Unknown item id/);
});

test('compare: a two-handed candidate folds the disabled offhand into deltas and verdict', () => {
  const game = browser(null,{saves:true});
  const s = exportSave(game);
  const shield = { id: 'craft-shield', name: 'Escudo de Teste', effect: '', short: 'Escudo', on: true, dmg: 0, hp: 0, move: 0,
    slot: 'offhand', slotKey: 'offhand', rarity: 'common', socketCount: 0, baseId: 'escudos-1', baseClass: 'escudos',
    strength: 0, dexterity: 0, intelligence: 0, armor: 20, evasion: 0, mana: 0, energyShield: 0, blockChance: 0.25,
    fireRes: 0, coldRes: 0, lightningRes: 0, chaosRes: 0 };
  s.gear.push(shield); // equipped offhand: score 20*.3 + .25*50 = 18.5
  craftBagItem(s, { id: 'craft-2h', slot: 'sword', slotKey: 'sword', baseId: 'espadas-2h-3', baseClass: 'espadas-2h', hands: 2, dmg: 12, socketCount: 3 });
  importSave(game, s);
  const r = game.window.valeCompareAPI.compare('craft-2h');
  assert.equal(r.against, 'base-0');
  assert.equal(r.deltas.dmg, 8, '12 - 4 of the current sword');
  assert.equal(r.deltas.armor, -20, 'the shield armor is LOST: folded into the deltas');
  assert.equal(r.deltas.blockChance, -0.25);
  assert.equal(r.deltas.socketCount, -3, '3 - 6 of the Ciclone sword');
  assert.equal(r.verdict, 'mais fraco', 'score 42 - 24 (sword) - 18.5 (offhand) = -0.5; without the fold it would read stronger');
  assert.ok(r.notes.some(n => n.includes('duas mãos')));
});

test('compare: an offhand candidate is inactive while a two-handed weapon is equipped', () => {
  const game = browser(null,{saves:true});
  const s = exportSave(game);
  s.gear.find(g => g.id === 'base-0').hands = 2; // the equipped sword becomes two-handed
  const shield = { id: 'craft-shield', name: 'Escudo de Teste', effect: '', short: 'Escudo', on: true, dmg: 0, hp: 0, move: 0,
    slot: 'offhand', slotKey: 'offhand', rarity: 'common', socketCount: 0, baseId: 'escudos-1', baseClass: 'escudos',
    strength: 0, dexterity: 0, intelligence: 0, armor: 20, evasion: 0, mana: 0, energyShield: 0, blockChance: 0.25,
    fireRes: 0, coldRes: 0, lightningRes: 0, chaosRes: 0 };
  s.gear.push(shield);
  craftBagItem(s, { id: 'craft-off2', slot: 'offhand', slotKey: 'offhand', baseId: 'escudos-2', baseClass: 'escudos', armor: 30 });
  importSave(game, s);
  const r = game.window.valeCompareAPI.compare('craft-off2');
  assert.equal(r.inactive, true);
  assert.equal(r.deltas.armor, 10, 'raw item deltas stay honest (+10 armor over the shield)');
  assert.equal(r.verdict, 'mais fraco', 'but it contributes 0 while the 2H sword is equipped');
  assert.ok(r.notes.some(n => n.includes('Inativo')));
});

const ALL_RED6 = ['red', 'red', 'red', 'red', 'red', 'red'];
function socketedSwordSave(game, { colors = ALL_RED6, groups = [[0, 1, 2, 3, 4, 5]], socketed, gemsState, mana = 50, hp = 100, monsters = [] }) {
  const s = exportSave(game);
  const sword = s.gear.find(g => g.id === 'base-0');
  sword.socketColors = colors; sword.socketGroups = groups; sword.socketedGems = socketed;
  s.gemState = gemsState;
  s.combat.mana = mana; s.hp = hp; s.respawn = 0; s.attackTimer = 5; s.manualTimer = 0;
  s.world.player = { x: 165, y: 112 }; s.world.monsters = monsters;
  importSave(game, s);
  return game;
}
const gemInst = (uid, defId, extra = {}) => ({ uid, defId, level: 1, xp: 0, quality: 0, ...extra });

test('a socketed active takes over the skill: bare Ciclone resolves at base, unsocketing restores the legacy row', () => {
  const game = socketedSwordSave(browser(null,{saves:true}), {
    socketed: ['gem-1', null, null, null, null, null],
    gemsState: { gems: [gemInst('gem-1', 'ciclone')], inventory: [], nextGemSeq: 2 }
  });
  // The legacy row is all-on in this save, yet the numbers are the bare base:
  assert.equal(String(game.get('#damage').textContent), '19', 'no x1.4 from the legacy row');
  assert.equal(game.get('#area').textContent, '1,00×');
  assert.equal(game.get('#atk').textContent, '1,0/s');
  game.window.valeGemAPI.unsocketGem('base-0', 0);
  game.window.valePhaserHooks.pointer(); // any swing refreshes the HUD
  assert.equal(String(game.get('#damage').textContent), '27', 'legacy row is back: 19 x 1.4');
  assert.equal(game.get('#area').textContent, '1,25×');
  assert.equal(game.get('#atk').textContent, '1,3/s');
});

test('socketed Ciclone + the five legacy supports in one group equals the legacy row, pays multiplied mana and heals on kill', () => {
  const game = socketedSwordSave(browser(null,{saves:true, random:()=>.9}), { // Fase 3: 0.9 acerta (chance 0.925); 0.99 erraria sempre
    colors: ['red', 'blue', 'green', 'red', 'green', 'red'],
    socketed: ['gem-1', 'gem-2', 'gem-3', 'gem-4', 'gem-5', 'gem-6'],
    gemsState: { gems: [gemInst('gem-1', 'ciclone'), gemInst('gem-2', 'area-ampliada'), gemInst('gem-3', 'ritmo-acelerado'), gemInst('gem-4', 'dano-ampliado'), gemInst('gem-5', 'golpe-duplo'), gemInst('gem-6', 'cura-por-abate')], inventory: [], nextGemSeq: 7 },
    hp: 50, monsters: [MON(34)] // Fase 3: armadura 10 reduz o swing de 35.1 para ~34.1 — 34 HP morre num swing
  });
  assert.equal(String(game.get('#damage').textContent), '27');
  assert.equal(game.get('#area').textContent, '1,25×');
  assert.equal(game.get('#atk').textContent, '1,3/s');
  game.window.valePhaserHooks.pointer();
  const after = exportSave(game);
  assert.equal(after.kills, 1);
  // mana cost = 8 (Ciclone) x 1.10 x 1.10 x 1.20 x 1.30 x 1.00 = 15.1008
  assert.ok(Math.abs(after.combat.mana - (50 - 15.1008)) < 0.001, 'mana paid with the product of the linked support multipliers: ' + after.combat.mana);
  assert.equal(after.hp, 53, 'on-kill heal +3 now comes from the socketed group');
});

test('the socketed skill is mana-gated: not enough mana, no swing', () => {
  const game = socketedSwordSave(browser(null,{saves:true}), {
    colors: ['red', 'blue', 'green', 'red', 'green', 'red'],
    socketed: ['gem-1', 'gem-2', 'gem-3', 'gem-4', 'gem-5', 'gem-6'],
    gemsState: { gems: [gemInst('gem-1', 'ciclone'), gemInst('gem-2', 'area-ampliada'), gemInst('gem-3', 'ritmo-acelerado'), gemInst('gem-4', 'dano-ampliado'), gemInst('gem-5', 'golpe-duplo'), gemInst('gem-6', 'cura-por-abate')], inventory: [], nextGemSeq: 7 },
    mana: 10, monsters: [MON(35)]
  });
  game.window.valePhaserHooks.pointer();
  assert.match(game.get('#feedback').textContent, /Mana insuficiente/);
  const after = exportSave(game);
  assert.equal(after.kills, 0);
  assert.equal(after.world.monsters[0].hp, 35, 'the monster was never hit');
  assert.equal(after.combat.mana, 10, 'no mana was spent');
});

test('socketed gems gain 10% of character xp from kills and level up in the loop', () => {
  const leveled = socketedSwordSave(browser(null,{saves:true, random:()=>.9}), { // Fase 3: 0.9 acerta (chance 0.925); 0.99 erraria sempre
    socketed: ['gem-1', null, null, null, null, null],
    gemsState: { gems: [gemInst('gem-1', 'ciclone', { xp: 79 })], inventory: [], nextGemSeq: 2 },
    monsters: [MON(18)] // bare Ciclone swing = 19 damage; Fase 3: a armadura (10) reduz para ~18.05 — 18 HP morre num swing
  });
  leveled.window.valePhaserHooks.pointer();
  const gem = leveled.window.valeGemAPI.getItemSockets('base-0').sockets[0].gem;
  assert.equal(gem.level, 2, '79 + floor(10 * 0.10) = 80 xp -> level 2');
  assert.equal(gem.xp, 0);
  assert.equal(exportSave(leveled).gemState.gems[0].level, 2, 'the level-up is persisted');

  const fresh = socketedSwordSave(browser(null,{saves:true, random:()=>.9}), {
    socketed: ['gem-1', null, null, null, null, null],
    gemsState: { gems: [gemInst('gem-1', 'ciclone')], inventory: [], nextGemSeq: 2 },
    monsters: [MON(18)]
  });
  fresh.window.valePhaserHooks.pointer();
  const gem2 = fresh.window.valeGemAPI.getItemSockets('base-0').sockets[0].gem;
  assert.equal(gem2.level, 1);
  assert.equal(gem2.xp, 1, 'one normal kill (10 xp) feeds exactly 1 xp to the socketed gem');
});

test('legacy save in the full build: identical numbers and free swings (transition rule)', () => {
  const game = browser(null,{saves:true, random:()=>.9}); // Fase 3: 0.9 acerta (chance 0.925); 0.99 erraria sempre
  const s = exportSave(game);
  delete s.gemState;
  for (const g of s.gear) { delete g.socketColors; delete g.socketGroups; delete g.socketedGems; }
  s.hp = 50; s.respawn = 0; s.attackTimer = 5; s.manualTimer = 0;
  s.world.player = { x: 165, y: 112 }; s.world.monsters = [MON(34)]; // Fase 3: armadura 10 reduz o swing legado de 35.1 para ~34.1 — 34 HP morre num swing
  importSave(game, s);
  assert.equal(String(game.get('#damage').textContent), '27');
  game.window.valePhaserHooks.pointer();
  const after = exportSave(game);
  assert.equal(after.kills, 1);
  assert.equal(after.combat.mana, 50, 'no active socketed -> swings cost no mana, as always');
  assert.equal(after.hp, 53, 'legacy heal +3 unchanged');
});

test('without the new modules the game boots and saves exactly as before (fallback)', () => {
  const game = browser(null,{saves:true, noGemItems: true, noSockets: true });
  assert.equal(game.window.valeGemAPI, null);
  const save = exportSave(game);
  assert.equal(save.version, 3);
  assert.ok(!('gemState' in save), 'no gemState key without the modules');
  assert.ok(!('socketColors' in save.gear[0]), 'no layout fields without the modules');
});

