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

// Seeds a run one kill away from the boss (runKills = bossAt - 1 = 4), with a
// dying monster on the player, then lets a placed trap score that kill so the
// real world kill pipeline spawns the boss of the seeded map.
function spawnBoss(mapId, unlocked) {
  const game = browser(null,{saves:true});
  game.get('#saveExport').click();
  const save = JSON.parse(game.get('#saveJson').value);
  save.world.mapId = mapId;
  save.world.choiceId = mapId;
  save.world.unlocked = unlocked;
  save.world.cleared = [];
  save.world.runKills = 4;
  save.world.bossSpawned = false;
  save.world.player = { x: 165, y: 112 };
  save.world.monsters = save.world.monsters.map((m, i) => i === 0
    ? { ...m, x: 165, y: 112, hp: .1 }
    : { ...m, x: 310, y: 200, hp: 10000, max: 10000 });
  game.get('#saveJson').value = JSON.stringify(save);
  game.get('#saveImport').click();
  game.get('#placeTrap').click();
  game.window.valePhaserHooks.update(.05);
  return game;
}

test('every map declares its own distinct bossName', () => {
  const names = [...html.matchAll(/bossName:'([^']+)'/g)].map(m => m[1]);
  assert.equal(names.length, 4, 'one bossName per map');
  assert.equal(new Set(names).size, 4, 'no two maps share a boss name');
  assert.ok(!names.includes('GUARDIÃO'), 'the old generic boss name is gone from the data');
});

test('boss spawned in Vale Esquecido is announced as Guardião do Vale', () => {
  const game = spawnBoss('vale', ['vale']);
  assert.match(game.get('#worldBossText').textContent, /Guardião do Vale/, 'boss HUD names the Vale boss');
  game.get('#saveExport').click();
  const after = JSON.parse(game.get('#saveJson').value);
  assert.ok(after.world.monsters.some(m => m.boss === true && m.hp > 0), 'a live boss is in the world');
  assert.equal(after.world.bossSpawned, true);
});

test('boss spawned in Cânion das Cinzas has a different name: Devorador das Cinzas', () => {
  const vale = spawnBoss('vale', ['vale']);
  const cinzas = spawnBoss('cinzas', ['vale', 'cinzas']);
  assert.match(cinzas.get('#worldBossText').textContent, /Devorador das Cinzas/, 'boss HUD names the Cinzas boss');
  assert.notEqual(cinzas.get('#worldBossText').textContent, vale.get('#worldBossText').textContent,
    'boss announcements differ between maps');
  cinzas.get('#saveExport').click();
  const after = JSON.parse(cinzas.get('#saveJson').value);
  const boss = after.world.monsters.find(m => m.boss === true && m.hp > 0);
  assert.ok(boss, 'a live boss is in the world');
  assert.equal(boss.max, Math.round(240 * 1.35), 'boss HP still scales with the map (hpScale 1.35)');
});
