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

// The Errante (7th class, ordered by Vini on 27/12/2026): the balanced class.
// - Attributes are perfectly equal (10/10/10) inside the same closed budget
//   of 30 every other class spends — it is the legacy baseline, now with a
//   classId of its own.
// - It starts at the CENTER of the shared passive tree: the schema forbids
//   the root itself being a class start, so start-errante is a dedicated
//   node whose only neighbor is the hub, with perfectly layered distances
//   (hub 1, every start 2, every sector node 3) — a symmetry no sector
//   start has.
// - primaryAttribute follows the existing slash-joined convention as the
//   triple hybrid ('strength/dexterity/intelligence'), the only shape the
//   class-selection screen's label helper parses into all three labels.
// - In the game it behaves like any class: newGameWithClass('errante')
//   writes classId 'errante' (game save stays version 3, no bump) and the
//   passive state anchors on start-errante; the numbers on the HUD are the
//   legacy 10/10/10 numbers, told apart from a legacy character by the
//   classId and the center anchor.

function neighborsOf(tree, nodeId) {
  const out = [];
  for (const [a, b] of tree.connections) {
    if (a === nodeId) out.push(b);
    if (b === nodeId) out.push(a);
  }
  return out.sort();
}

function distancesFrom(tree, fromId) {
  const dist = new Map([[fromId, 0]]);
  const queue = [fromId];
  while (queue.length) {
    const current = queue.shift();
    for (const next of neighborsOf(tree, current)) {
      if (!dist.has(next)) { dist.set(next, dist.get(current) + 1); queue.push(next); }
    }
  }
  return dist;
}

test('errante spends the shared budget of 30 on three perfectly equal attributes', () => {
  assert.equal(classes.ATTRIBUTE_BUDGET, 30);
  const def = classes.getClassDef('errante');
  assert.equal(def.displayName, 'Errante');
  assert.deepEqual(def.baseAttributes, { strength: 10, dexterity: 10, intelligence: 10 });
  const { strength, dexterity, intelligence } = def.baseAttributes;
  assert.equal(strength, dexterity, 'FOR equals DES');
  assert.equal(dexterity, intelligence, 'DES equals INT');
  assert.equal(strength + dexterity + intelligence, classes.ATTRIBUTE_BUDGET, 'sums to the shared budget');
  assert.equal(def.startNodeId, 'start-errante');
  assert.equal(def.startSector, 'centro');
  assert.ok(Object.isFrozen(def), 'the errante def is frozen like the others');
  const character = classes.createCharacter('errante', combat);
  assert.equal(character.classId, 'errante');
  assert.equal(character.startNodeId, 'start-errante');
  assert.deepEqual(character.combatant.attributes, { strength: 10, dexterity: 10, intelligence: 10 });
});

test('the catalog now lists seven classes, the original six untouched and in order', () => {
  const list = classes.listClasses();
  assert.equal(list.length, 7);
  assert.deepEqual(list.map(d => d.id),
    ['barbaro', 'feiticeira', 'paladino', 'espadachim', 'andarilho', 'necromante', 'errante']);
  assert.equal(new Set(list.map(d => d.startNodeId)).size, 7, 'seven distinct start nodes');
  assert.equal(new Set(list.map(d => d.startSector)).size, 7, 'seven distinct sectors');
});

test('errante anchors on the center: start-errante touches only the hub and is closest to the whole tree', () => {
  const tree = passives.createClassTree();
  assert.equal(passives.getClassStart(tree, 'errante'), 'start-errante');
  assert.deepEqual(neighborsOf(tree, 'start-errante'), ['hub'],
    'the center start has exactly one neighbor: the hub itself');
  const fromErrante = distancesFrom(tree, 'start-errante');
  assert.equal(fromErrante.size, tree.nodes.length, 'the whole tree is reachable from the center');
  assert.equal(fromErrante.get('hub'), 1);
  for (const def of classes.listClasses()) {
    if (def.id === 'errante') continue;
    assert.equal(fromErrante.get(def.startNodeId), 2, def.id + ' start is exactly two steps from the center');
    assert.ok(neighborsOf(tree, def.startNodeId).length > 1,
      def.id + ' start also touches its sector, unlike the center start');
  }
  // The center property, precisely: from start-errante the distance depends
  // only on the KIND of node — the hub at 1, every start at 2, every sector
  // node at 3 — a perfectly layered, symmetric profile. Every sector start
  // breaks that symmetry (its own sector node is closer than foreign ones).
  // Etapa B grew the shared tree to PoE scale (1,200+ nodes); the sector
  // nodes this symmetry is about are still the original five, now pinned by
  // id instead of by exclusion (documented in the DEVLOG).
  const sectorIds = ['vigor', 'steady-guard', 'quick-step', 'arcane-reserve', 'bonded-companions'];
  assert.equal(sectorIds.length, 5);
  for (const id of sectorIds) assert.equal(fromErrante.get(id), 3, id + ' is three steps from the center');
  for (const def of classes.listClasses()) {
    if (def.id === 'errante') continue;
    const dist = distancesFrom(tree, def.startNodeId);
    const sectorDistances = new Set(sectorIds.map(id => dist.get(id)));
    assert.ok(sectorDistances.size > 1, def.id + ' sees sector nodes at uneven distances (not the center)');
    assert.ok(neighborsOf(tree, def.startNodeId).length > 1, def.id + ' start has a sector frontier');
  }
  assert.deepEqual(neighborsOf(tree, 'start-errante'), ['hub'],
    'start-errante is the only start whose entire frontier is the center itself');
});

test('errante state keeps the single-free-node accounting and its start cannot be removed', () => {
  const tree = passives.createClassTree();
  const state = passives.createState(tree, { classId: 'errante', startingPoints: 1 });
  assert.deepEqual(state.allocatedIds, ['start-errante']);
  assert.equal(state.classId, 'errante');
  assert.equal(state.totalPoints, 1, 'the start node is the single free node: accounting is unchanged');
  assert.equal(state.unspentPoints, 1);
  const grown = passives.allocateNode(tree, state, 'hub');
  assert.deepEqual(grown.allocatedIds, ['hub', 'start-errante'], 'the first step out of the center is the hub');
  assert.throws(() => passives.removeNode(tree, grown, 'start-errante'),
    /class start node cannot be removed/);
  const save = passives.serializeSave(tree, state);
  assert.deepEqual(save, { version: 2, classId: 'errante', allocatedIds: ['start-errante'], unspentPoints: 1, totalPoints: 1 });
  const result = passives.validateSave(tree, save);
  assert.equal(result.valid, true);
  assert.deepEqual(result.state, state);
});

test('no primaryAttribute consumer breaks: the screen label helper renders every class, errante as all three', () => {
  // The class-selection screen (branch interface/selecao-classe) parses the
  // field exactly like this — copied semantics, labels and fallback:
  const CLASS_ATTR_LABEL = { strength: 'Força', dexterity: 'Destreza', intelligence: 'Inteligência' };
  const classPrimaryLabel = def => def.primaryAttribute.split('/').map(k => CLASS_ATTR_LABEL[k] || k).join(' / ');
  for (const def of classes.listClasses()) {
    assert.equal(typeof def.primaryAttribute, 'string', def.id + ' primaryAttribute is a string');
    for (const key of def.primaryAttribute.split('/')) {
      assert.ok(key in CLASS_ATTR_LABEL, def.id + ' uses only known attribute keys, got: ' + key);
    }
    const label = classPrimaryLabel(def);
    assert.ok(label.length > 0 && !label.includes('undefined'), def.id + ' renders a clean label');
  }
  assert.equal(classPrimaryLabel(classes.getClassDef('errante')), 'Força / Destreza / Inteligência');
  assert.equal(classPrimaryLabel(classes.getClassDef('barbaro')), 'Força');
  assert.equal(classPrimaryLabel(classes.getClassDef('paladino')), 'Força / Inteligência');
});

// --- Boot in the real page script (same harness as arvore-inicios) ---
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

test('boot: newGameWithClass errante shows 10/10/10 with classId errante anchored on the center start', () => {
  const game = browser(null,{saves:true});
  // The catalog the selection screen reads (valeCharacterAPI.getCharacterClasses
  // on the screen branch delegates to this exact list) already has seven.
  assert.equal(game.window.ValeCharacterClasses.listClasses().length, 7);
  assert.equal(game.window.valeCharacterAPI.newGameWithClass('errante'), 'errante');
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), 'errante');
  // HUD: the balanced numbers — the same the legacy character shows, but now
  // carried by a real classId.
  assert.ok(game.get('#defenseSummary').textContent.startsWith('Força 10 · Destreza 10 · Inteligência 10'));
  assert.equal(game.get('#manaText').textContent, '50 / 50');
  assert.equal(game.get('#shieldText').textContent, '5 / 5');
  const api = game.window.valePassiveAPI;
  assert.equal(api.getPassiveTree().rootId, 'hub');
  assert.equal(api.getClassStart('errante'), 'start-errante');
  assert.deepEqual(api.getPassiveState().allocatedIds, ['start-errante']);
  assert.equal(api.getPassiveState().classId, 'errante');
  const s = exportSave(game);
  assert.equal(s.version, 3, 'game save version is unchanged (no bump)');
  assert.equal(s.classId, 'errante');
  assert.deepEqual(s.passiveTree, { version: 2, classId: 'errante', allocatedIds: ['start-errante'], unspentPoints: 0, totalPoints: 0 });
  const stored = JSON.parse(game.store.get('valeCicloneSave'));
  assert.equal(stored.classId, 'errante', 'the immediate save already persists the errante');
});

test('boot: an errante save survives the full reload round-trip, distinct from a legacy character', () => {
  const game = browser(null,{saves:true});
  game.window.valeCharacterAPI.newGameWithClass('errante');
  game.flushTimers();
  const stored = JSON.parse(game.store.get('valeCicloneSave'));
  const reloaded = browser({ valeCicloneSave: JSON.stringify(stored) },{saves:true});
  assert.equal(reloaded.window.valeCharacterAPI.getCharacterClassId(), 'errante');
  assert.deepEqual(reloaded.window.valePassiveAPI.getPassiveState().allocatedIds, ['start-errante']);
  assert.ok(reloaded.get('#defenseSummary').textContent.startsWith('Força 10 · Destreza 10 · Inteligência 10'));
  // A legacy character shows the same numbers but has no class and the demo tree:
  const legacy = browser(null,{saves:true});
  assert.equal(legacy.window.valeCharacterAPI.getCharacterClassId(), null);
  assert.equal(legacy.window.valePassiveAPI.getPassiveTree().rootId, 'origin');
  assert.ok(!('classId' in exportSave(legacy)), 'legacy export still has no classId key');
});
