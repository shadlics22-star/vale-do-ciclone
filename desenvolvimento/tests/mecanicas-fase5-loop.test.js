'use strict';
// Etapa 2, Fase 5 — o LOOP: o castSummon compondo a spec das entidades a
// partir do agregado (dano/vida/cadência de lacaio mudando em jogo, os
// outros tipos intactos), os limites de armadilhas/minas vindos das
// passivas e o crítico de entidade dobrado no golpe de invocação — com a
// equivalência legada pinada (sem passiva de entidade, as specs são as
// de sempre).
//
// Harness: o mesmo das Fases 3/4 (IIFE removida, módulos reais na janela).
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
const classes = require('../character-classes.js');
const treeView = require('../passive-tree-view.js');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const inlineRaw = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('class ValeScene'));
assert.ok(inlineRaw, 'game inline script exists');
assert.ok(inlineRaw.includes("(function(){'use strict';"), 'IIFE wrapper present to strip');
const inline = inlineRaw.replace("(function(){'use strict';", "'use strict';").replace(/\}\)\(\);\s*$/, '');
assert.ok(!inline.includes('(function(){'), 'wrapper stripped');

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
  const gameMath=Object.create(Math); gameMath.random=typeof options.random==='function'?options.random:()=>.5;
  const timers=new Map();let timerId=0;const setTimeout=(fn)=>{const id=++timerId;timers.set(id,fn);return id};const clearTimeout=id=>timers.delete(id);
  const flushTimers=()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn()}};
  class Scene { constructor(){} }
  const Phaser={Scene,CANVAS:'CANVAS',Scale:{NONE:'NONE'},Game:class{constructor(){}}};
  const document={querySelector:get,querySelectorAll:()=>[],createElement:()=>new Element('created'),getElementById:get};
  const window={SAVE_ENABLED:!!options.saves,ValeCombatSystems:combat,ValeSummonSystems:summons,ValeAuraSystems:auras,ValePassiveSystems:passives,ValePassiveTreeView:treeView,ValeEquipmentBases:bases,ValeGemSystems:gemModule,ValeGemItems:gemItems,ValeSocketSystems:socketSystems,ValeCharacterClasses:classes,addEventListener(){}};
  const ctx={window,document,localStorage,Phaser,Math:gameMath,Map,Set,Array,Object,Number,String,JSON,Date,console,
    setTimeout,clearTimeout,navigator:{clipboard:{writeText:async()=>{}}}};
  vm.runInNewContext(inline,ctx,{filename:'index.html:inline'});
  return {get,store,localStorage,flushTimers,window,run:code=>vm.runInContext(code,ctx)};
}

function installTree(game, nodeDefs) {
  const nodes = [{ id: 'root', modifiers: {} }];
  const connections = [];
  let prev = 'root';
  for (const [id, modifiers] of nodeDefs) { nodes.push({ id, modifiers }); connections.push([prev, id]); prev = id; }
  const tree = passives.createTree({ rootId: 'root', nodes, connections });
  let state = passives.createState(tree, { startingPoints: nodeDefs.length });
  game.window.__f5tree = tree; game.window.__f5state = state;
  game.run('PASSIVE_TREE = window.__f5tree; passiveTreeState = window.__f5state;');
  return { alloc(id) { state = passives.allocateNode(tree, state, id); game.window.__f5state = state; game.run('passiveTreeState = window.__f5state;'); } };
}

function loneMonster(game, overrides = {}) {
  const m = { runtimeId: 'monster-test', x: 165, y: 112, hp: 100000, max: 100000, speed: 0, damage: 4, hit: 999, phase: 0, tough: false, flash: 0, ...overrides };
  game.run('monsters = [' + JSON.stringify(m) + ']; attackTimer = 999;');
  return m;
}
const entityOf = (game, i = 0) => game.run('JSON.parse(JSON.stringify(summonState.entities[' + i + ']))');

test('a. equivalência legada: sem passiva de entidade, as quatro specs são as de sempre', () => {
  const game = browser(null, { random: () => .5 });
  // a base legada do dano é a fórmula histórica sobre o dano do personagem
  const legacyDmg = base => game.run('Math.round(' + base + '*(1+(stats().dmg-10)*.05))');
  game.run("castSummon('minion')");
  const minion = entityOf(game);
  assert.equal(minion.maxLife, 55);
  assert.deepEqual(minion.damage, { physical: legacyDmg(6), fire: 0, cold: 0, lightning: 0, chaos: 0 });
  assert.equal(minion.interval, 1);
  assert.equal(minion.duration, 30);
  assert.equal(minion.radius, 110);
  assert.equal(minion.regeneration, 0);
  game.run("castSummon('totem')");
  const totem = entityOf(game, 1);
  assert.equal(totem.maxLife, 45);
  assert.equal(totem.damage.physical, legacyDmg(8));
  assert.equal(totem.interval, 1.2);
  game.run("castSummon('trap')");
  const trap = entityOf(game, 2);
  assert.equal(trap.damage.physical, legacyDmg(22));
  assert.equal(trap.radius, 42);
  game.run("castSummon('mine')");
  const mine = entityOf(game, 3);
  assert.equal(mine.damage.physical, legacyDmg(30));
  assert.equal(mine.radius, 48);
  assert.equal(mine.blastRadius, 65);
});

test('b. balde de lacaio muda vida/dano/cadência do lobo invocado — e NÃO toca o totem', () => {
  const game = browser(null, { random: () => .5 });
  const t = installTree(game, [
    ['vinculo', { entities: { minion: { damage: { increased: { physical: .5 } }, life: .2, attackSpeed: .25, regeneration: .02 } } }]
  ]);
  t.alloc('vinculo');
  const legacyDmg = game.run('Math.round(6*(1+(stats().dmg-10)*.05))');
  game.run("castSummon('minion')");
  const minion = entityOf(game);
  assert.equal(minion.damage.physical, Math.round(legacyDmg * 1.5), 'dano legado x 1.5');
  assert.equal(minion.maxLife, 66, 'vida 55 x 1.2');
  assert.ok(Math.abs(minion.interval - .8) < 1e-12, 'intervalo 1 / 1.25 = 0.8: ' + minion.interval);
  assert.equal(minion.regeneration, .02, 'regeneração chega na entidade');
  game.run("castSummon('totem')");
  const totem = entityOf(game, 1);
  assert.equal(totem.maxLife, 45, 'totem segue legado');
  assert.equal(totem.damage.physical, game.run('Math.round(8*(1+(stats().dmg-10)*.05))'));
  assert.equal(totem.interval, 1.2);
});

test('c. limites de armadilhas e minas vêm das passivas e valem no estado de invocações', () => {
  const game = browser(null, { random: () => .5 });
  const t = installTree(game, [
    ['mana-grande', { maxMana: 100000 }],
    ['armadilheiro', { minionLimits: { traps: 2, mines: 3 } }]
  ]);
  t.alloc('mana-grande');
  t.alloc('armadilheiro');
  const limits = JSON.parse(game.run('JSON.stringify(characterSummonLimits())'));
  assert.deepEqual(limits, { minion: 5, totem: 3, trap: 12, mine: 13 });
  game.run('syncSummonLimits()');
  assert.equal(game.run("SUMMON.getLimit(summonState, 'trap')"), 12);
  assert.equal(game.run("SUMMON.getLimit(summonState, 'mine')"), 13);
  // o limite vale de verdade: a 13ª armadilha não entra
  game.run("mana = 99999; for (let i = 0; i < 14; i++) castSummon('trap');");
  assert.equal(game.run("summonState.entities.filter(e => e.type === 'trap').length"), 12);
});

test('d. crítico de entidade dobra no golpe da invocação certa — e não vaza pras outras', () => {
  const game = browser(null, { random: () => .5 });
  const t = installTree(game, [
    ['instinto', { entities: { minion: { critical: { chance: 19, multiplier: .5 } } } }]
  ]);
  loneMonster(game);
  const hit = source => {
    const h0 = game.run('monsters[0].hp');
    game.run('damageMonsterById("monster-test", { fire: 100 }, ' + JSON.stringify(source) + ')');
    return h0 - game.run('monsters[0].hp');
  };
  const controlMinion = hit('minion');
  const controlTrap = hit('trap');
  t.alloc('instinto');
  const critMinion = hit('minion');
  assert.ok(critMinion > controlMinion, 'golpe de lacaio crita com o balde: ' + controlMinion + ' -> ' + critMinion);
  assert.ok(Math.abs(critMinion / controlMinion - 2) < 0.05, 'multiplicador 1.5 + 0.5 = 2x sobre o controle: ' + critMinion / controlMinion);
  const trapAfter = hit('trap');
  assert.equal(trapAfter, controlTrap, 'crítico de lacaio NÃO vaza pro golpe da armadilha');
});
