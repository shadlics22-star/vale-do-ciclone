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
const classes = require('../character-classes.js');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('class ValeScene'));
assert.ok(inline, 'game inline script exists');

// Saves desligados (decisão do Vini, 28/12/2026): "Nenhum save deveria ser
// feito por enquanto." A página nasce com SAVE_ENABLED=false e NÃO lê nem
// escreve save algum; o código de save fica preservado atrás da chave. Este
// harness segue o padrão dos demais testes de página: a chave é ligada
// injetando window.SAVE_ENABLED=true via { saves: true } — sem isso, o boot
// roda exatamente como o jogo publicado (saves desligados).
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
  const window={SAVE_ENABLED:!!options.saves,ValeCombatSystems:combat,ValeSummonSystems:summons,ValeAuraSystems:auras,ValePassiveSystems:passives,ValeEquipmentBases:bases,addEventListener(){}};
  if(!options.noClasses) window.ValeCharacterClasses=classes;
  const ctx={window,document,localStorage,Phaser,Math:gameMath,Map,Set,Array,Object,Number,String,JSON,Date,console,
    setTimeout,clearTimeout,navigator:{clipboard:{writeText:async()=>{}}}};
  vm.runInNewContext(inline,ctx,{filename:'index.html:inline'});
  return {get,store,localStorage,flushTimers,window};
}

// Produces a real stored save (class game) using a donor page with the key ON.
function makeStoredSave() {
  const donor = browser(null, { saves: true });
  donor.window.valeCharacterAPI.newGameWithClass('barbaro');
  donor.flushTimers();
  const raw = donor.store.get('valeCicloneSave');
  assert.ok(raw, 'donor with saves on writes a stored save');
  return raw;
}

test('the shipped page defaults to saves off (SAVE_ENABLED is false without injection)', () => {
  assert.match(html, /const SAVE_ENABLED=window\.SAVE_ENABLED===true;/);
});

test('boot with saves off ignores an existing stored save and opens class selection', () => {
  const raw = makeStoredSave();
  const game = browser({ valeCicloneSave: raw });
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), null, 'stored class is NOT loaded');
  assert.equal(game.window.valePassiveAPI.getPassiveTree().rootId, 'origin', 'fresh legacy demo tree, not the saved class tree');
  assert.equal(game.get('#classSelect').hidden, false, 'class selection opens as for a brand-new game');
  game.get('#hit').click();
  game.flushTimers();
  assert.equal(game.store.get('valeCicloneSave'), raw, 'stored save stays byte-for-byte identical (not loaded, not overwritten, not deleted)');
  assert.equal(game.store.size, 1, 'no backup or side keys are created');
});

test('playing with saves off writes nothing at all', () => {
  const game = browser();
  game.window.valeCharacterAPI.newGameWithClass('barbaro');
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), 'barbaro', 'the session itself plays normally');
  game.get('#hit').click();
  game.flushTimers();
  assert.equal(game.store.size, 0, 'localStorage receives no key during the whole session');
});

test('transfer controls are hidden and export/import refuse while saves are off', () => {
  const raw = makeStoredSave();
  const game = browser({ valeCicloneSave: raw });
  assert.equal(game.get('#saveTransfer').hidden, true, 'the "Transferir progresso" block is hidden');
  game.get('#saveExport').click();
  assert.equal(game.get('#saveJson').value, '', 'export produces nothing');
  assert.match(game.get('#saveStatus').textContent, /Saves desligados por enquanto: nada para exportar\./);
  game.get('#saveJson').value = raw;
  game.get('#saveImport').click();
  assert.match(game.get('#saveStatus').textContent, /Saves desligados por enquanto: importação indisponível\./);
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), null, 'import does not apply the save');
  game.flushTimers();
  assert.equal(game.store.get('valeCicloneSave'), raw, 'stored save untouched by the refused import');
});

test('status line announces that saves are off', () => {
  const game = browser();
  assert.match(game.get('#saveStatus').textContent, /Saves desligados por enquanto · o progresso vale só nesta sessão\./);
});

test('the same stored save loads normally when the key is on (the gate is the key, not a broken loader)', () => {
  const raw = makeStoredSave();
  const game = browser({ valeCicloneSave: raw }, { saves: true });
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), 'barbaro', 'with the key on, the save is restored');
  assert.equal(game.get('#classSelect').hidden, true, 'no forced class selection when a save is restored');
  assert.equal(game.get('#saveTransfer').hidden, false, 'transfer controls are visible again with the key on');
});
