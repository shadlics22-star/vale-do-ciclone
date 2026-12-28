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
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('class ValeScene'));
assert.ok(inline, 'game inline script exists');

// Same fake-browser harness as tests/equipamentos-sockets.test.js, with the
// equipment-bases module loaded (as the real page does via <script src>).
// The game script is an IIFE, so tests observe it through the DOM
// (#defenseSummary, #damage, #eqgrid) and through save export/import.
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
  const store = new Map(); const initial=seed instanceof Map?seed:(seed?Object.entries(seed):[]); for(const [k,v] of initial instanceof Map?initial:initial)store.set(k,v);
  const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{store.set(k,String(v))},removeItem:k=>store.delete(k)};
  const gameMath=Object.create(Math); if(typeof options.random==='function') gameMath.random=options.random;
  const timers=new Map();let timerId=0;const setTimeout=(fn)=>{const id=++timerId;timers.set(id,fn);return id};const clearTimeout=id=>timers.delete(id);
  const flushTimers=()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn()}};
  class Scene { constructor(){} }
  const Phaser={Scene,CANVAS:'CANVAS',Scale:{NONE:'NONE'},Game:class{constructor(){}}};
  const document={querySelector:get,querySelectorAll:()=>[],createElement:()=>new Element('created'),getElementById:get};
  const window={SAVE_ENABLED:!!options.saves,ValeCombatSystems:combat,ValeSummonSystems:summons,ValeAuraSystems:auras,ValePassiveSystems:passives,ValeEquipmentBases:bases,addEventListener(){}};
  const ctx={window,document,localStorage,Phaser,Math:gameMath,Map,Set,Array,Object,Number,String,JSON,Date,console,
    setTimeout,clearTimeout,navigator:{clipboard:{writeText:async()=>{}}}};
  vm.runInNewContext(inline,ctx,{filename:'index.html:inline'});
  return {get,store,localStorage,flushTimers,window};
}

function exportSave(game) {
  game.get('#saveExport').click();
  return JSON.parse(game.get('#saveJson').value);
}

function importSave(game, save) {
  game.get('#saveJson').value = JSON.stringify(save);
  game.get('#saveImport').click();
}

function freshSave() { return exportSave(browser(null,{saves:true})); }

// Same kill-pipeline driver as the sockets suite: seeded monsters at the
// player's feet with 0.1 HP, manual swings collect the drops.
function collectDrops(targetDrops, maxIterations = 800) {
  const game = browser(null,{saves:true});
  const seen = new Map();
  const collect = () => {
    const s = exportSave(game);
    for (const g of s.gear) if (g.id.startsWith('drop-')) seen.set(g.id, g);
    return s;
  };
  collect();
  for (let i = 0; i < maxIterations && seen.size < targetDrops; i++) {
    const s = collect();
    s.hp = 100; s.respawn = 0; s.attackTimer = 5; s.manualTimer = 0;
    s.world.player = { x: 165, y: 112 };
    s.world.monsters = s.world.monsters.map(m => ({ ...m, x: 165, y: 112, hp: .1, max: 10000 }));
    game.get('#saveJson').value = JSON.stringify(s);
    game.get('#saveImport').click();
    game.window.valePhaserHooks.pointer();
    for (let t = 0; t < 12; t++) game.window.valePhaserHooks.update(.05);
  }
  collect();
  return { game, drops: [...seen.values()] };
}

const ZEROES = { strength:0, dexterity:0, intelligence:0, armor:0, evasion:0, mana:0, energyShield:0, blockChance:0, fireRes:0, coldRes:0, lightningRes:0, chaosRes:0 };
function crafted(item) {
  return { effect:'', on:true, dmg:0, hp:0, move:0, socketCount:2, rarity:'common', ...ZEROES, ...item };
}
function unequipInSave(save, id) {
  const g = save.gear.find(x => x.id === id);
  g.on = false;
  if (!save.inventory.includes(id)) save.inventory.push(id);
}
function defenseSummary(game) { return game.get('#defenseSummary').textContent; }
function playerDamage(game) { return Number(game.get('#damage').textContent); }
function offhandButton(game) {
  return game.get('#eqgrid').children.find(c => c.textContent.includes('Secundário'));
}
const SHIELD = () => crafted({ id:'test-shield', name:'Broquel da Encosta', short:'Broquel Enc.', slot:'offhand', slotKey:'offhand', armor:10, blockChance:.07, baseId:'escudos-2', baseClass:'escudos', hands:'offhand' });

test('drops from the real kill pipeline only come from the catalog', () => {
  const { drops } = collectDrops(160);
  assert.ok(drops.length >= 140, 'large drop sample, got ' + drops.length);
  const handsSeen = new Set();
  for (const d of drops) {
    const def = bases.getBaseDef(d.baseId);
    assert.ok(def, d.id + ' baseId resolves in the catalog: ' + d.baseId);
    assert.ok(def.droppable, d.id + ' base is droppable (special base never drops)');
    assert.equal(d.slot, def.slot, d.id + ' slot matches its base');
    assert.equal(d.baseClass, def.classId, d.id + ' baseClass matches its base');
    assert.ok(d.name.startsWith(def.name + ' '), d.id + ' name is built from the base name: ' + d.name);
    assert.ok(Number.isInteger(d.socketCount) && d.socketCount >= def.sockets[0] && d.socketCount <= def.sockets[1],
      d.id + ' socketCount within the base range');
    if (def.hands !== null) assert.equal(d.hands, def.hands, d.id + ' hands matches its base');
    if (def.requiresBow) assert.equal(d.requiresBow, true, d.id + ' quiver carries requiresBow');
    handsSeen.add(d.hands === undefined ? 'none' : String(d.hands));
  }
  assert.ok(handsSeen.has('1'), 'sample includes one-hand weapons');
  assert.ok(handsSeen.has('2'), 'sample includes two-hand weapons');
  assert.ok(handsSeen.has('offhand'), 'sample includes off-hand items');
});

test('equipping a two-hand weapon disables the offhand in stats; one-hand reactivates it', () => {
  // One-hand (the starting Ciclone sword) + shield: shield counts.
  const saveA = freshSave();
  saveA.gear.push(SHIELD());
  const gameA = browser(null,{saves:true});
  importSave(gameA, saveA);
  assert.match(defenseSummary(gameA), /Armadura 10/, 'shield armor counts with a one-hand weapon');
  assert.match(defenseSummary(gameA), /Bloqueio 7%/, 'shield block counts');
  assert.ok(!offhandButton(gameA).textContent.includes('inativo'), 'offhand not flagged inactive');

  // Two-hand weapon + same shield: shield stops counting but stays equipped.
  const saveB = freshSave();
  unequipInSave(saveB, 'base-0');
  saveB.gear.push(SHIELD());
  saveB.gear.push(crafted({ id:'test-2h', name:'Espadão do Vale', short:'Espadão Vale', slot:'sword', slotKey:'sword', dmg:9, baseId:'espadas-2h-1', baseClass:'espadas-2h', hands:2 }));
  const gameB = browser(null,{saves:true});
  importSave(gameB, saveB);
  assert.match(defenseSummary(gameB), /Armadura 0/, 'shield armor no longer counts with a two-hand weapon');
  assert.match(defenseSummary(gameB), /Bloqueio 0%/, 'shield block no longer counts');
  assert.ok(offhandButton(gameB).textContent.includes('inativo'), 'offhand slot is flagged inactive in the gear grid');
  const shieldAfter = exportSave(gameB).gear.find(g => g.id === 'test-shield');
  assert.equal(shieldAfter.on, true, 'shield stays equipped (not unequipped) while disabled');
  assert.equal(shieldAfter.slotKey, 'offhand', 'shield stays in the offhand slot');

  // Swap back to a one-hand weapon in the same session: shield counts again.
  const saveC = exportSave(gameB);
  unequipInSave(saveC, 'test-2h');
  const base0 = saveC.gear.find(g => g.id === 'base-0');
  base0.on = true;
  saveC.inventory = saveC.inventory.filter(id => id !== 'base-0');
  importSave(gameB, saveC);
  assert.match(defenseSummary(gameB), /Armadura 10/, 'shield armor counts again with a one-hand weapon');
  assert.ok(!offhandButton(gameB).textContent.includes('inativo'), 'inactive flag cleared');
});

test('quiver only counts with a bow equipped, and bow + quiver works', () => {
  const quiver = () => crafted({ id:'test-quiver', name:'Aljava do Caçador', short:'Aljava Caç.', slot:'offhand', slotKey:'offhand', dmg:5, baseId:'aljavas-2', baseClass:'aljavas', hands:'offhand', requiresBow:true });
  const bow = () => crafted({ id:'test-bow', name:'Arco do Caçador do Vale', short:'Arco Caçador', slot:'sword', slotKey:'sword', dmg:8, baseId:'arcos-2', baseClass:'arcos', hands:2 });

  const plainDamage = playerDamage(browser(null,{saves:true}));

  // Quiver + sword (not a bow): quiver damage must not count.
  const saveQ = freshSave();
  saveQ.gear.push(quiver());
  const gameQ = browser(null,{saves:true});
  importSave(gameQ, saveQ);
  assert.equal(playerDamage(gameQ), plainDamage, 'quiver damage does not count without a bow');

  // Bow without quiver vs bow with quiver: the quiver adds its damage, and
  // the offhand is not flagged disabled (bow + quiver is the valid pairing).
  const saveBowOnly = freshSave();
  unequipInSave(saveBowOnly, 'base-0');
  saveBowOnly.gear.push(bow());
  const gameBow = browser(null,{saves:true});
  importSave(gameBow, saveBowOnly);
  const bowOnlyDamage = playerDamage(gameBow);

  const saveBowQuiver = freshSave();
  unequipInSave(saveBowQuiver, 'base-0');
  saveBowQuiver.gear.push(bow());
  saveBowQuiver.gear.push(quiver());
  const gameBQ = browser(null,{saves:true});
  importSave(gameBQ, saveBowQuiver);
  assert.ok(playerDamage(gameBQ) > bowOnlyDamage, 'quiver damage counts once a bow is equipped');
  assert.ok(!offhandButton(gameBQ).textContent.includes('inativo'), 'bow + quiver: offhand not flagged inactive');
});

test('save round trip preserves baseId, hands, baseClass and requiresBow', () => {
  const { game, drops } = collectDrops(10, 120);
  assert.ok(drops.length > 0, 'sample has drops');
  assert.ok(drops.some(d => d.baseId), 'sample drops carry baseId');
  const before = exportSave(game);
  const loaded = browser({ valeCicloneSave: JSON.stringify(before) },{saves:true});
  const after = exportSave(loaded);
  assert.deepEqual(after.gear, before.gear, 'gear identical after reload, new fields included');
  const sample = after.gear.find(g => g.id.startsWith('drop-'));
  const def = bases.getBaseDef(sample.baseId);
  assert.ok(def && sample.baseClass === def.classId, 'reloaded drop still resolves in the catalog');
});

test('legacy save without the new fields loads valid with defaults derived from type', () => {
  const { game } = collectDrops(6, 120);
  const save = exportSave(game);
  for (const g of save.gear) { delete g.baseId; delete g.baseClass; delete g.hands; delete g.requiresBow; }
  const loaded = browser({ valeCicloneSave: JSON.stringify(save) },{saves:true});
  const after = exportSave(loaded);
  assert.equal(after.version, 3, 'still a v3 save');
  assert.equal(after.gear.length, save.gear.length, 'all items survived the legacy load');
  const swordBase = after.gear.find(g => g.id === 'base-0');
  assert.equal(swordBase.baseId, 'espada-ciclone', 'Ciclone sword default base');
  assert.equal(swordBase.hands, 1, 'sword default hands derived from type');
  const dropSword = after.gear.find(g => g.id.startsWith('drop-') && g.slot === 'sword');
  if (dropSword) assert.equal(dropSword.hands, 1, 'legacy weapon drop defaults to one hand');
  const armor = after.gear.find(g => g.id === 'base-2');
  assert.equal(armor.baseId, 'armaduras-1', 'armor default base derived from slot');
  assert.equal(armor.hands, undefined, 'armor gains no hands field');
});
