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
  const window={SAVE_ENABLED:!!options.saves,ValeCombatSystems:combat,ValeSummonSystems:summons,ValeAuraSystems:auras,ValePassiveSystems:passives,ValeEquipmentBases:bases,addEventListener(){}};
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
  assert.deepEqual(defs.map(d => d.id), ['barbaro', 'feiticeira', 'paladino', 'espadachim', 'andarilho', 'necromante', 'errante']);
  assert.deepEqual(defs.map(d => d.displayName), ['Bárbaro', 'Feiticeira', 'Paladino', 'Espadachim', 'Andarilho', 'Necromante', 'Errante']);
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

test('the screen markup exists and its code consumes the catalog without duplicating it', () => {
  for (const id of ['classSelect', 'classSelectTitle', 'classSelectNote', 'classCards', 'classConfirm', 'classClose', 'classView'])
    assert.ok(html.includes('id="' + id + '"'), 'markup has #' + id);
  const block = inline.slice(inline.indexOf('// [class-select]'), inline.indexOf('// [/class-select]'));
  assert.ok(block.includes('getCharacterClasses()'), 'screen renders from the catalog getter');
  assert.ok(block.includes('valeCharacterAPI.newGameWithClass'), 'confirmation goes through the API');
  for (const name of ['Bárbaro', 'Feiticeira', 'Paladino', 'Espadachim', 'Andarilho', 'Necromante'])
    assert.ok(!block.includes(name), 'screen code must not hardcode the class name ' + name);
  assert.ok(!/strength\s*:\s*\d/.test(block), 'screen code must not hardcode attribute values');
});

test('fresh boot opens the selection screen with the seven catalog cards', () => {
  const game = browser();
  assert.equal(game.get('#classSelect').hidden, false, 'screen is shown for a new game');
  assert.equal(game.get('#classConfirm').hidden, false, 'confirm is available in new-game mode');
  const cards = game.get('#classCards').children;
  assert.equal(cards.length, 7);
  assert.deepEqual(cards.map(c => c.dataset.classId), ['barbaro', 'feiticeira', 'paladino', 'espadachim', 'andarilho', 'necromante', 'errante']);
  assert.ok(cards[0].innerHTML.includes('Bárbaro'));
  // [paisagem] No layout aprovado a frase e os atributos vivem no painel de
  // leitura (#classDetail), nao mais dentro do cartao da lista; e o botao de
  // confirmacao mantem o rotulo do desenho ("Comecar jornada") em vez de
  // repetir o nome da classe, que ja esta no painel.
  assert.ok(game.get('#classDetail').innerHTML.includes('Força bruta do Vale'), 'flavor comes from the catalog title');
  assert.ok(game.get('#classDetail').innerHTML.includes('<b>16</b>'), 'FOR 16 rendered from baseAttributes');
  assert.ok(game.get('#classDetail').innerHTML.includes('Bárbaro'), 'first catalog class is preselected in the detail panel');
  assert.equal(game.get('#classConfirm').textContent, 'Começar jornada');
});

test('choosing the Feiticeira card and confirming starts the game with her attributes', () => {
  const game = browser();
  game.get('#classCards').children[1].click();
  // [paisagem] A classe escolhida aparece no painel de leitura; o botao de
  // confirmacao mantem o rotulo fixo aprovado ("Comecar jornada").
  assert.ok(game.get('#classDetail').innerHTML.includes('Feiticeira'), 'detail panel shows the chosen class');
  assert.equal(game.get('#classConfirm').textContent, 'Começar jornada');
  game.get('#classConfirm').click();
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), 'feiticeira');
  assert.equal(game.get('#classSelect').hidden, true, 'screen closes after confirmation');
  assert.ok(game.get('#defenseSummary').textContent.startsWith('Força 6 · Destreza 8 · Inteligência 16'));
});

test('choosing the Bárbaro card and confirming starts the game at 16/8/6', () => {
  const game = browser();
  game.get('#classCards').children[0].click();
  game.get('#classConfirm').click();
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), 'barbaro');
  assert.ok(game.get('#defenseSummary').textContent.startsWith('Força 16 · Destreza 8 · Inteligência 6'));
});

test('the selection cannot be dismissed without a class (mandatory choice)', () => {
  // [classe-obrigatoria] Decisão do dono (31/12/2026): o "Agora não" saiu —
  // escolher classe é obrigatório. O teste antigo clicava em #classClose e
  // esperava o jogo legado sem classe (10/10/10); esse comportamento acabou:
  // no modo 'new' o botão de fechar nem aparece, o fechamento sem classe é
  // recusado, e o fluxo deste teste passa a escolher uma classe e confirmar.
  const game = browser();
  assert.equal(game.get('#classClose').hidden, true, 'no dismiss button in new-game mode');
  game.get('#classClose').click();
  assert.equal(game.get('#classSelect').hidden, false, 'screen stays open: closing without a class is refused');
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), null);
  game.get('#classCards').children[0].click();
  game.get('#classConfirm').click();
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), 'barbaro');
  assert.equal(game.get('#classSelect').hidden, true, 'screen closes only after a class is confirmed');
});

test('consultation from a running game shows the current class and never forces a change', () => {
  const first = browser(null,{saves:true});
  first.window.valeCharacterAPI.newGameWithClass('paladino');
  first.get('#saveExport').click();
  const saved = first.get('#saveJson').value;
  const game = browser({ valeCicloneSave: saved },{saves:true});
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), 'paladino');
  assert.equal(game.get('#classSelect').hidden, true, 'a restored game does not open the screen');
  game.get('#classView').click();
  assert.equal(game.get('#classSelect').hidden, false, 'Ver classes opens the consultation');
  assert.equal(game.get('#classConfirm').hidden, true, 'no confirm (no forced restart) in consultation');
  const cards = game.get('#classCards').children;
  assert.equal(cards.length, 7);
  assert.ok(cards[2].classList.contains('sel'), 'current class card is highlighted');
  assert.ok(game.get('#classSelectNote').textContent.includes('atual'));
  game.get('#classClose').click();
  assert.equal(game.get('#classSelect').hidden, true);
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), 'paladino', 'class unchanged after consultation');
});

test('without the classes module the screen stays closed and the view button is inert', () => {
  const game = browser(null, { noClasses: true });
  assert.equal(game.get('#classSelect').hidden, true);
  game.get('#classView').click();
  assert.equal(game.get('#classSelect').hidden, true);
});
