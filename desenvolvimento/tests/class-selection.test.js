'use strict';
// Class selection screen (interface/selecao-classe): the page-level contract
// and the screen itself must CONSUME the class catalog from
// ValeCharacterClasses through window.valeCharacterAPI.getCharacterClasses().
// No class data (names, attributes, titles) may be duplicated in the screen.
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
const classes = require('../character-classes.js');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('class ValeScene'));
assert.ok(inline, 'game inline script exists');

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
  const gameMath=Object.create(Math); gameMath.random=()=>.99;
  const timers=new Map();let timerId=0;const setTimeout=(fn)=>{const id=++timerId;timers.set(id,fn);return id};const clearTimeout=id=>timers.delete(id);
  const flushTimers=()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn()}};
  class Scene { constructor(){} }
  const Phaser={Scene,CANVAS:'CANVAS',Scale:{NONE:'NONE'},Game:class{constructor(){}}};
  const document={querySelector:get,querySelectorAll:()=>[],createElement:()=>new Element('created'),getElementById:get};
  const window={ValeCombatSystems:combat,ValeSummonSystems:summons,ValeAuraSystems:auras,ValePassiveSystems:passives,ValeEquipmentBases:bases,addEventListener(){}};
  if(!options.noClasses) window.ValeCharacterClasses=classes;
  const ctx={window,document,localStorage,Phaser,Math:gameMath,Map,Set,Array,Object,Number,String,JSON,Date,console,
    setTimeout,clearTimeout,navigator:{clipboard:{writeText:async()=>{}}}};
  vm.runInNewContext(inline,ctx,{filename:'index.html:inline'});
  return {get,store,localStorage,flushTimers,window};
}

test('valeCharacterAPI exposes a read-only catalog getter for the screen', () => {
  const game = browser();
  const api = game.window.valeCharacterAPI;
  assert.equal(typeof api.getCharacterClasses, 'function');
  const defs = api.getCharacterClasses();
  assert.deepEqual(defs.map(d => d.id), ['barbaro', 'feiticeira', 'paladino', 'espadachim', 'andarilho', 'necromante']);
  assert.deepEqual(defs.map(d => d.displayName), ['Bárbaro', 'Feiticeira', 'Paladino', 'Espadachim', 'Andarilho', 'Necromante']);
  for (const def of defs) {
    const total = def.baseAttributes.strength + def.baseAttributes.dexterity + def.baseAttributes.intelligence;
    assert.equal(total, classes.ATTRIBUTE_BUDGET, def.id + ' spends exactly the 30-point budget');
    assert.ok(def.title.length > 0, def.id + ' carries its flavor title');
  }
  const barbaro = defs[0];
  assert.deepEqual({ ...barbaro.baseAttributes }, { strength: 16, dexterity: 8, intelligence: 6 });
});

test('the catalog handed to the screen is the frozen registry itself', () => {
  const game = browser();
  const defs = game.window.valeCharacterAPI.getCharacterClasses();
  assert.ok(Object.isFrozen(defs));
  assert.ok(Object.isFrozen(defs[0]));
  assert.ok(Object.isFrozen(defs[0].baseAttributes));
  try { defs[0].baseAttributes.strength = 99; } catch (e) { /* frozen in strict mode */ }
  assert.equal(game.window.valeCharacterAPI.getCharacterClasses()[0].baseAttributes.strength, 16);
  assert.equal(defs[0], classes.listClasses()[0], 'same frozen registry objects, not copies');
});

test('getCharacterClasses degrades to an empty list without the classes module', () => {
  const game = browser(null, { noClasses: true });
  assert.deepEqual([...game.window.valeCharacterAPI.getCharacterClasses()], [], 'empty list (spread: the fallback [] is born in the page realm)');
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), null);
});
