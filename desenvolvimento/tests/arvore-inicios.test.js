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

// Class starts in the game (Fase 5, item A): when the save carries a classId,
// the passive tree offered to the character is the shared class tree and the
// state is anchored on that class's start node. Legacy saves (no classId)
// keep the demo tree and behave exactly as before. A class save that still
// carries a legacy demo passive block (the pre-Fase-5 shape written by the
// Fase 4 plumbing) is converted on load: allocations are refunded as unspent
// points on the class start, so no earned point is lost.
// window.valePassiveAPI is the systems surface the Passive Tree screen (Caio)
// consumes: treeForClass / getPassiveTree / getPassiveState / getClassStart.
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

const exportSave = game => { game.get('#saveExport').click(); return JSON.parse(game.get('#saveJson').value); };
const importSave = (game, save) => { game.get('#saveJson').value = JSON.stringify(save); game.get('#saveImport').click(); };
// [interface/arvore-passiva] The button grid is gone: allocation in the UI
// now goes through the tree screen's hook (valeTreeUI.toggleNode), which is
// exactly the handler the screen's Alocar/Remover buttons call. The helper
// keeps the old call shape so the scenarios below read unchanged.
const passiveButton = (game, nodeId) => ({ click: () => game.window.valeTreeUI.toggleNode(nodeId) });
// Etapa 3 Parte A: the first step out of a class start is a real dataset
// neighbour of that start (the old sector nodes live only in the demo tree).
const firstStep = startId => {
  const tree = passives.createClassTree();
  const out = [];
  for (const [a, b] of tree.connections) {
    if (a === startId) out.push(b);
    if (b === startId) out.push(a);
  }
  return out.sort().find(id => id !== 'hub');
};

test('legacy game offers the demo tree anchored on origin, with no class in the passive state', () => {
  const game = browser(null,{saves:true});
  const api = game.window.valePassiveAPI;
  assert.equal(typeof api.treeForClass, 'function');
  assert.equal(api.getPassiveTree().rootId, 'origin');
  assert.equal(api.treeForClass(null).rootId, 'origin');
  assert.deepEqual(api.getPassiveState().allocatedIds, ['origin']);
  assert.ok(!('classId' in api.getPassiveState()));
  assert.equal(api.getClassStart('barbaro'), 'start-barbaro', 'the class tree is queryable through the API');
  assert.equal(api.treeForClass('barbaro').rootId, 'hub');
  const s = exportSave(game);
  assert.deepEqual(s.passiveTree, { version: 1, allocatedIds: ['origin'], unspentPoints: 0, totalPoints: 0 });
});

test('newGameWithClass starts the character on its class start in the shared tree', () => {
  const game = browser(null,{saves:true});
  game.window.valeCharacterAPI.newGameWithClass('barbaro');
  const api = game.window.valePassiveAPI;
  assert.equal(api.getPassiveTree().rootId, 'hub');
  assert.deepEqual(api.getPassiveState().allocatedIds, ['start-barbaro']);
  assert.equal(api.getPassiveState().classId, 'barbaro');
  assert.equal(api.getClassStart('barbaro'), 'start-barbaro');
  const s = exportSave(game);
  assert.equal(s.classId, 'barbaro');
  assert.deepEqual(s.passiveTree, { version: 2, classId: 'barbaro', allocatedIds: ['start-barbaro'], unspentPoints: 0, totalPoints: 0 });
  const stored = JSON.parse(game.store.get('valeCicloneSave'));
  assert.equal(stored.passiveTree.version, 2, 'the immediate save already writes the class passive block');
});

test('allocation in the grid walks from the class start and refuses foreign branches and start removal', () => {
  const game = browser(null,{saves:true});
  game.window.valeCharacterAPI.newGameWithClass('barbaro');
  const s = exportSave(game);
  s.progression.points = 2;
  s.passiveTree = { version: 2, classId: 'barbaro', allocatedIds: ['start-barbaro'], unspentPoints: 2, totalPoints: 2 };
  importSave(game, s);
  assert.match(game.get('#saveStatus').textContent, /Save validado e importado/);
  const step = firstStep('start-barbaro');
  const foreign = firstStep('start-feiticeira');
  passiveButton(game, step).click();
  assert.equal(game.get('#passiveStatus').textContent, 'Árvore atualizada');
  let state = game.window.valePassiveAPI.getPassiveState();
  assert.deepEqual(state.allocatedIds, ['start-barbaro', step].sort());
  assert.equal(state.unspentPoints, 1);
  passiveButton(game, foreign).click();
  assert.equal(game.get('#passiveStatus').textContent, 'O nó precisa estar conectado à rede alocada',
    'a node reachable only from the Feiticeira start is refused for a Bárbaro');
  assert.deepEqual(game.window.valePassiveAPI.getPassiveState().allocatedIds, ['start-barbaro', step].sort());
  passiveButton(game, 'start-barbaro').click();
  assert.equal(game.get('#passiveStatus').textContent, 'O nó inicial da classe não pode ser removido');
  const out = exportSave(game);
  assert.deepEqual(out.passiveTree.allocatedIds, ['start-barbaro', step].sort());
  assert.equal(out.progression.points, 1, 'game points stay in sync with the passive state');
});

test('class allocations survive a full reload through the stored save', () => {
  const game = browser(null,{saves:true});
  game.window.valeCharacterAPI.newGameWithClass('necromante');
  const s = exportSave(game);
  s.progression.points = 1;
  s.passiveTree = { version: 2, classId: 'necromante', allocatedIds: ['start-necromante'], unspentPoints: 1, totalPoints: 1 };
  importSave(game, s);
  const step = firstStep('start-necromante');
  passiveButton(game, step).click();
  game.flushTimers();
  const stored = JSON.parse(game.store.get('valeCicloneSave'));
  assert.deepEqual(stored.passiveTree.allocatedIds, ['start-necromante', step].sort());
  const reloaded = browser({ valeCicloneSave: JSON.stringify(stored) },{saves:true});
  assert.equal(reloaded.window.valeCharacterAPI.getCharacterClassId(), 'necromante');
  assert.equal(reloaded.window.valePassiveAPI.getPassiveTree().rootId, 'hub');
  assert.deepEqual(reloaded.window.valePassiveAPI.getPassiveState().allocatedIds, ['start-necromante', step].sort());
});

test('a class save carrying a legacy demo passive block is converted with points refunded', () => {
  const game = browser(null,{saves:true});
  const s = exportSave(game);
  s.classId = 'paladino';
  s.progression.points = 1;
  s.passiveTree = { version: 1, allocatedIds: ['origin', 'vigor'], unspentPoints: 1, totalPoints: 2 };
  importSave(game, s);
  assert.match(game.get('#saveStatus').textContent, /Save validado e importado/);
  const api = game.window.valePassiveAPI;
  assert.equal(api.getPassiveTree().rootId, 'hub');
  assert.deepEqual(api.getPassiveState().allocatedIds, ['start-paladino']);
  assert.equal(api.getPassiveState().unspentPoints, 2, 'the point spent on the demo node returns as unspent');
  const out = exportSave(game);
  assert.deepEqual(out.passiveTree, { version: 2, classId: 'paladino', allocatedIds: ['start-paladino'], unspentPoints: 2, totalPoints: 2 });
  assert.equal(out.progression.points, 2, 'progression points follow the refunded state');
  game.flushTimers();
  const stored = JSON.parse(game.store.get('valeCicloneSave'));
  assert.equal(stored.passiveTree.version, 2, 'autosave after conversion writes the class block, not the demo block');
});

test('importing a legacy save after a class game returns to the demo tree', () => {
  const donor = browser(null,{saves:true});
  const legacy = exportSave(donor);
  const game = browser(null,{saves:true});
  game.window.valeCharacterAPI.newGameWithClass('andarilho');
  assert.equal(game.window.valePassiveAPI.getPassiveTree().rootId, 'hub');
  importSave(game, legacy);
  assert.match(game.get('#saveStatus').textContent, /Save validado e importado/);
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), null);
  assert.equal(game.window.valePassiveAPI.getPassiveTree().rootId, 'origin');
  assert.deepEqual(game.window.valePassiveAPI.getPassiveState().allocatedIds, ['origin']);
});
