'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const combat = require('../combat-systems.js');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('class ValeScene'));
assert.ok(inline, 'game inline script exists');

function browser(seed = null, options = {}) {
  const elements = new Map();
  class Element {
    constructor(sel) { this.sel=sel; this.style={}; this.dataset={}; this.attrs={}; this.listeners={}; this.textContent=''; this.innerHTML=''; this.value=''; this.disabled=false; this.className=''; this.hidden=false; this._classes=new Set(['hidden']); }
    get classList(){ return {add:(x)=>this._classes.add(x),remove:(x)=>this._classes.delete(x),contains:(x)=>this._classes.has(x),toggle:(x,v)=>{const on=v===undefined?!this._classes.has(x):v;on?this._classes.add(x):this._classes.delete(x);return on;}}; }
    addEventListener(k,fn){(this.listeners[k] ||= []).push(fn)}
    click(){if(this.onclick)this.onclick();for(const f of this.listeners.click||[])f({target:this});}
    setAttribute(k,v){this.attrs[k]=String(v)} getAttribute(k){return this.attrs[k]??null}
    appendChild(){} focus(){} select(){}
  }
  const get = sel => { if(!elements.has(sel)) elements.set(sel,new Element(sel)); return elements.get(sel); };
  const store = new Map(); if(seed) for(const [k,v] of Object.entries(seed))store.set(k,v);
  const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{if(options.failSet?.has(k))throw new Error('QuotaExceededError');store.set(k,options.corruptSet?.has(k)?String(v)+'!corrupt':String(v))},removeItem:k=>store.delete(k)};
  const timers=new Map();let timerId=0;const setTimeout=(fn)=>{const id=++timerId;timers.set(id,fn);return id};const clearTimeout=id=>timers.delete(id);
  const flushTimers=()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn()}};
  class Scene { constructor(){} }
  const Phaser={Scene,CANVAS:'CANVAS',Scale:{NONE:'NONE'},Game:class{constructor(){}}};
  const document={querySelector:get,querySelectorAll:()=>[],createElement:()=>new Element('created'),getElementById:get};
  const window={ValeCombatSystems:combat,addEventListener(){}};
  const ctx={window,document,localStorage,Phaser,Math,Map,Set,Array,Object,Number,String,JSON,Date,console,
    setTimeout,clearTimeout,navigator:{clipboard:{writeText:async()=>{}}}};
  vm.runInNewContext(inline,ctx,{filename:'index.html:inline'});
  return {get,store,localStorage,flushTimers};
}

test('combat module is loaded before the game and the fallback is defined',()=>{
  assert.ok(html.indexOf('src="./combat-systems.js"') < html.indexOf('class ValeScene'));
  assert.match(inline,/window\.ValeCombatSystems\|\|\{/);
});

function makeV1(){
  const first=browser();first.get('#saveExport').click();const modern=JSON.parse(first.get('#saveJson').value);
  const legacy={...modern,version:1};delete legacy.combat;
  for(const item of legacy.gear)for(const k of ['strength','dexterity','intelligence','armor','evasion','mana','energyShield','blockChance','fireRes','coldRes','lightningRes','chaosRes'])delete item[k];
  return {modern,legacy,raw:JSON.stringify(legacy)};
}

test('v1 load backs up exact bytes before v2 autosave and migrates without losing legacy data',()=>{
  const {legacy,raw}=makeV1(),loaded=browser({valeCicloneSave:raw});
  const backup=loaded.store.get('valeCicloneSave.v1Backup');
  assert.equal(backup,raw,'backup is byte-for-byte original before timer fires');
  assert.match(loaded.get('#saveStatus').textContent,/backup exato/);
  loaded.flushTimers();
  const migrated=JSON.parse(loaded.store.get('valeCicloneSave'));
  assert.equal(migrated.version,2);assert.deepEqual(migrated.combat,{mana:50,energyShield:5});
  const projected={...migrated};delete projected.version;delete projected.combat;
  const newGear=['strength','dexterity','intelligence','armor','evasion','mana','energyShield','blockChance','fireRes','coldRes','lightningRes','chaosRes'];
  projected.gear=projected.gear.map(g=>Object.fromEntries(Object.entries(g).filter(([k])=>!newGear.includes(k))));
  const expected={...legacy};delete expected.version;
  assert.deepEqual(projected,expected,'all v1 fields and values remain represented after migration');
  assert.equal(loaded.store.get('valeCicloneSave.v1Backup'),raw,'later autosaves never touch backup');
});

test('arcane attack spends mana, HUD updates, and v2 save reload preserves it',()=>{
  const first=browser();
  assert.equal(first.get('#arcaneButton').disabled,false);
  first.get('#arcaneButton').click();
  assert.match(first.get('#manaText').textContent,/38 \/ 50/);
  first.get('#saveExport').click();
  const saved=first.get('#saveJson').value;
  first.get('#saveJson').value=saved;
  first.get('#saveImport').click();
  const second=browser({valeCicloneSave:first.store.get('valeCicloneSave')});
  second.get('#saveExport').click();
  assert.equal(JSON.parse(second.get('#saveJson').value).combat.mana,38);
});

test('mobile viewport and combat HUD remain responsive',()=>{
  assert.match(html,/name="viewport" content="width=device-width,initial-scale=1"/);
  assert.match(html,/@media\(max-width:360px\)/);
  assert.match(html,/\.combat-hud\{display:grid;grid-template-columns:1fr 1fr/);
  assert.match(html,/touch-action:manipulation/);
  assert.match(html,/id="manaText"/);
  assert.match(html,/id="shieldText"/);
});

test('quota/storage failure keeps v1 intact, blocks autosave, and permits session play',()=>{
  const {raw}=makeV1(),loaded=browser({valeCicloneSave:raw},{failSet:new Set(['valeCicloneSave.v1Backup'])});
  assert.equal(loaded.store.get('valeCicloneSave'),raw);
  assert.equal(loaded.store.has('valeCicloneSave.v1Backup'),false);
  assert.match(loaded.get('#saveStatus').textContent,/só nesta sessão.*backup exato.*autosave v2 bloqueado/);
  assert.equal(loaded.get('#arcaneButton').disabled,false,'game remains playable');
  loaded.get('#arcaneButton').click();
  loaded.get('#saveExport').click();loaded.get('#saveImport').click();
  assert.match(loaded.get('#saveStatus').textContent,/Importação local bloqueada/);
  loaded.flushTimers();
  assert.equal(loaded.store.get('valeCicloneSave'),raw,'no timer or action overwrites original v1');
});

test('a backup write that cannot be read back exactly blocks migration autosave',()=>{
  const {raw}=makeV1(),loaded=browser({valeCicloneSave:raw},{corruptSet:new Set(['valeCicloneSave.v1Backup'])});
  assert.notEqual(loaded.store.get('valeCicloneSave.v1Backup'),raw);
  assert.match(loaded.get('#saveStatus').textContent,/autosave v2 bloqueado/);
  loaded.flushTimers();assert.equal(loaded.store.get('valeCicloneSave'),raw);
});

test('matching preexisting backup is reused; future writes never replace it',()=>{
  const {raw}=makeV1(),loaded=browser({valeCicloneSave:raw,'valeCicloneSave.v1Backup':raw});
  assert.match(loaded.get('#saveStatus').textContent,/backup exato/);
  loaded.flushTimers();assert.equal(JSON.parse(loaded.store.get('valeCicloneSave')).version,2);
  assert.equal(loaded.store.get('valeCicloneSave.v1Backup'),raw);
});

test('different preexisting backup is never overwritten and v1 remains untouched',()=>{
  const {raw}=makeV1(),prior='existing-backup-must-survive',loaded=browser({valeCicloneSave:raw,'valeCicloneSave.v1Backup':prior});
  assert.match(loaded.get('#saveStatus').textContent,/autosave v2 bloqueado/);
  assert.equal(loaded.get('#arcaneButton').disabled,false);
  loaded.flushTimers();assert.equal(loaded.store.get('valeCicloneSave'),raw);
  assert.equal(loaded.store.get('valeCicloneSave.v1Backup'),prior);
});

test('corrupted v1 is preserved and rejected without creating or overwriting backup',()=>{
  const corrupt='{"version":1,"level":';
  const loaded=browser({valeCicloneSave:corrupt,'valeCicloneSave.v1Backup':'older-backup'});
  assert.match(loaded.get('#saveStatus').textContent,/Não foi possível ler o save/);
  loaded.flushTimers();assert.equal(loaded.store.get('valeCicloneSave'),corrupt);
  assert.equal(loaded.store.get('valeCicloneSave.v1Backup'),'older-backup');
});

test('structurally invalid save is retained and never backed up as a valid v1 migration',()=>{
  const invalid=JSON.stringify({version:1,level:1}),loaded=browser({valeCicloneSave:invalid});
  assert.match(loaded.get('#saveStatus').textContent,/inválido\/incompatível preservado/);
  loaded.flushTimers();assert.equal(loaded.store.get('valeCicloneSave'),invalid);
  assert.equal(loaded.store.has('valeCicloneSave.v1Backup'),false);
});
