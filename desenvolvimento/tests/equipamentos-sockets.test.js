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
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('class ValeScene'));
assert.ok(inline, 'game inline script exists');

// Same fake-browser harness as tests/game-integration.test.js (kept separate
// so this file does not depend on that suite's internals).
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
  const get = sel => { if(options.strictDom && /^#[A-Za-z][\w-]*$/.test(sel) && !html.includes('id="'+sel.slice(1)+'"')) return null; if(!elements.has(sel)) elements.set(sel,new Element(sel)); return elements.get(sel); };
  const store = new Map(); const initial=seed instanceof Map?seed:(seed?Object.entries(seed):[]); for(const [k,v] of initial instanceof Map?initial:initial)store.set(k,v);
  const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{if(options.failSet?.has(k))throw new Error('QuotaExceededError');store.set(k,options.corruptSet?.has(k)?String(v)+'!corrupt':String(v))},removeItem:k=>store.delete(k)};
  const gameMath=Object.create(Math); if(typeof options.random==='function') gameMath.random=options.random;
  const timers=new Map();let timerId=0;const setTimeout=(fn)=>{const id=++timerId;timers.set(id,fn);return id};const clearTimeout=id=>timers.delete(id);
  const flushTimers=()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn()}};
  class Scene { constructor(){} }
  const Phaser={Scene,CANVAS:'CANVAS',Scale:{NONE:'NONE'},Game:class{constructor(){}}};
  const document={querySelector:get,querySelectorAll:()=>[],createElement:()=>new Element('created'),getElementById:get};
  const window={SAVE_ENABLED:!!options.saves,ValeCombatSystems:options.noCombat?null:combat,ValeSummonSystems:options.noSummons?null:summons,ValeAuraSystems:options.noAuras?null:auras,ValePassiveSystems:passives,addEventListener(){}};
  const ctx={window,document,localStorage,Phaser,Math:gameMath,Map,Set,Array,Object,Number,String,JSON,Date,console,
    setTimeout,clearTimeout,navigator:{clipboard:{writeText:async()=>{}}}};
  vm.runInNewContext(inline,ctx,{filename:'index.html:inline'});
  return {get,store,localStorage,flushTimers,window,run:code=>vm.runInContext(code,ctx)};
}

// Socket ranges decided by Vini (26/12/2026): two hands/armor 1-6 (no two-hand
// or offhand item type exists yet); boots/gloves/pants/helmet 1-4; one hand
// 1-3; belt/ring/necklace have no sockets.
const RANGES = { sword: [1, 3], head: [1, 4], body: [1, 6], legs: [1, 4], hands: [1, 4], feet: [1, 4], waist: [0, 0], neck: [0, 0], ring: [0, 0] };

function exportSave(game) {
  game.get('#saveExport').click();
  return JSON.parse(game.get('#saveJson').value);
}

// Drives real kills through the world kill pipeline: every monster is seeded
// at the player's feet with 0.1 HP and a manual swing collects the drops.
// The seeded monster count varies per export, so the loop runs until the
// target sample size is reached (bounded by maxIterations) instead of
// assuming a fixed number of kills per round.
function collectDrops(targetDrops, maxIterations = 200) {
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

test('base items carry fixed socketCount values inside their type ranges', () => {
  const save = exportSave(browser(null,{saves:true}));
  const byId = new Map(save.gear.map(g => [g.id, g]));
  assert.equal(byId.get('base-0').socketCount, 6, 'the Ciclone sword keeps its 6 connected spaces');
  assert.equal(byId.get('base-2').socketCount, 4, 'armor inside 1-6');
  assert.equal(byId.get('base-6').socketCount, 0, 'belt has no sockets');
  assert.equal(byId.get('base-7').socketCount, 0, 'necklace has no sockets');
  assert.equal(byId.get('base-8').socketCount, 0, 'ring has no sockets');
  for (const g of save.gear) {
    const [min, max] = RANGES[g.slot];
    const hi = g.id === 'base-0' ? 6 : max;
    assert.ok(Number.isInteger(g.socketCount) && g.socketCount >= min && g.socketCount <= hi,
      g.id + ' (' + g.slot + ') socketCount ' + g.socketCount + ' within ' + min + '-' + hi);
  }
});

test('drops generated by the real kill pipeline always land inside the slot socket range', () => {
  const { drops } = collectDrops(60);
  assert.ok(drops.length >= 50, 'expected a large drop sample, got ' + drops.length);
  const slotsSeen = new Set(drops.map(d => d.slot));
  assert.ok(slotsSeen.size >= 6, 'sample covers several slot types: ' + [...slotsSeen].join(','));
  for (const d of drops) {
    const [min, max] = RANGES[d.slot];
    assert.ok(Number.isInteger(d.socketCount), d.id + ' has an integer socketCount');
    assert.ok(d.socketCount >= min && d.socketCount <= max,
      d.id + ' (' + d.slot + ') socketCount ' + d.socketCount + ' within ' + min + '-' + max);
    if (min === 0) assert.equal(d.socketCount, 0, d.id + ' (' + d.slot + ') never rolls sockets');
  }
});

test('socketCount survives a save -> load round trip unchanged', () => {
  const { game, drops } = collectDrops(8, 60);
  assert.ok(drops.length > 0, 'sample has drops to round-trip');
  const before = exportSave(game);
  const loaded = browser({ valeCicloneSave: JSON.stringify(before) },{saves:true});
  const after = exportSave(loaded);
  assert.deepEqual(after.gear, before.gear, 'gear (including socketCount) is identical after reload');
});

test('extended attributes of an item survive the live save -> load path', () => {
  // Dossier suspicion (equipamentos.md lacuna 5): loadGame() sanitization only
  // restored dmg/hp/move. That restore lives in the SHADOWED first loadGame
  // definition; the live path (second loadGame -> applySave) spreads the full
  // item. This test pins the live behavior: extended attributes persist.
  const save = exportSave(browser(null,{saves:true}));
  const sword = save.gear.find(g => g.id === 'base-0');
  sword.strength = 7; sword.armor = 33; sword.fireRes = .5; sword.blockChance = .1;
  const loaded = browser({ valeCicloneSave: JSON.stringify(save) },{saves:true});
  const after = exportSave(loaded);
  const item = after.gear.find(g => g.id === 'base-0');
  assert.equal(item.strength, 7);
  assert.equal(item.armor, 33);
  assert.equal(item.fireRes, .5);
  assert.equal(item.blockChance, .1);
});

test('legacy save without socketCount loads with deterministic defaults and stays valid', () => {
  const save = exportSave(browser(null,{saves:true}));
  for (const g of save.gear) delete g.socketCount;
  const loaded = browser({ valeCicloneSave: JSON.stringify(save) },{saves:true});
  const after = exportSave(loaded);
  assert.equal(after.version, 3, 'save still exports as v3');
  assert.equal(after.gear.find(g => g.id === 'base-0').socketCount, 6, 'Ciclone sword default is its 6 spaces');
  for (const g of after.gear) {
    const [min, max] = RANGES[g.slot];
    const hi = g.id === 'base-0' ? 6 : max;
    assert.ok(Number.isInteger(g.socketCount) && g.socketCount >= min && g.socketCount <= hi,
      g.id + ' defaulted inside its range');
  }
});
