'use strict';

// Etapa 2, Fase 6 — eixos medios NO LOOP (harness VM das Fases 3-5):
// custo de mana modificado por bucket lido pelos gastos reais, supressao
// fiada de stats() ate o playerCombatant, cargas com tetos/pisos das
// passivas, expiracao por temporizador, ganho de carga por BLOQUEIO (fonte
// nova), maldicao com efeito/duracao escalados, duracao de invocacao
// escalada e ganhos on kill — com a equivalencia legada pinada partida a
// partida (sem passiva dos eixos novos, os mesmos numeros de hoje).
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
  game.window.__f6tree = tree; game.window.__f6state = state;
  game.run('PASSIVE_TREE = window.__f6tree; passiveTreeState = window.__f6state;');
  return { alloc(id) { state = passives.allocateNode(tree, state, id); game.window.__f6state = state; game.run('passiveTreeState = window.__f6state;'); } };
}

function loneMonster(game, overrides = {}) {
  const m = { runtimeId: 'monster-test', x: 165, y: 112, hp: 100000, max: 100000, speed: 0, damage: 4, hit: 999, phase: 0, tough: false, flash: 0, ...overrides };
  game.run('monsters = [' + JSON.stringify(m) + ']; attackTimer = 999;');
  return m;
}
const updates = (game, n, dt = .05) => { for (let i = 0; i < n; i++) game.window.valePhaserHooks.update(dt); };

test('boot: saves desligados (localStorage vazio) e custo/stats legados sem passivas novas', () => {
  const game = browser();
  assert.equal(game.store.size, 0);
  assert.equal(game.run('stats().accuracy'), 50);
  assert.equal(game.run('skillManaCost(12)'), 12);
  assert.equal(game.run("skillManaCost(8, { sources: ['spell'], curse: true })"), 8);
  assert.equal(game.run('playerCombatant().defense.spellSuppression'), 0);
});

test('equivalencia legada: arvore vazia instalada produz a mesma partida que nenhuma arvore', () => {
  const play = withTree => {
    const game = browser(null, { random: () => .42 });
    if (withTree) installTree(game, [['a', { maxLife: 5 }]]).alloc('a');
    loneMonster(game, { hp: 100, max: 100 });
    game.get('#hit').click();
    return { monsterHp: game.run('monsters[0].hp'), mana: game.run('mana'), hp: game.run('hp') };
  };
  assert.deepEqual(play(true), play(false));
});

test('custo de mana: flat -> increased -> eficiencia (global, qualificada e de maldicao)', () => {
  const game = browser();
  const tree = installTree(game, [['a', { manaCost: { flat: -2, efficiency: .5 } }]]);
  tree.alloc('a');
  assert.ok(Math.abs(game.run('skillManaCost(12)') - 10 / 1.5) < 1e-9, 'custo com flat+eficiencia: ' + game.run('skillManaCost(12)'));

  const qGame = browser();
  installTree(qGame, [['a', { qualified: { spell: { costEfficiency: .25 } } }]]).alloc('a');
  assert.ok(Math.abs(qGame.run("skillManaCost(12, { sources: ['spell'] })") - 9.6) < 1e-9);
  assert.equal(qGame.run("skillManaCost(12, { sources: ['attack'] })"), 12, 'contexto que nao casa nao ganha a eficiencia');

  const cGame = browser();
  installTree(cGame, [['a', { manaCost: { curseEfficiency: .25 } }]]).alloc('a');
  assert.ok(Math.abs(cGame.run("skillManaCost(8, { sources: ['spell'], curse: true })") - 6.4) < 1e-9);
  assert.equal(cGame.run("skillManaCost(8, { sources: ['spell'] })"), 8, 'sem a flag de maldicao, a eficiencia de maldicao nao entra');
});

test('custo modificado vale no gasto real: invocar lacaio com 100% de eficiencia custa metade', () => {
  const game = browser();
  installTree(game, [['a', { manaCost: { efficiency: 1 } }]]).alloc('a');
  const before = game.run('mana');
  game.run("castSummon('minion')");
  assert.equal(game.run('summonState.entities.length'), 1);
  assert.equal(game.run('mana'), before - 5, 'custo 10 -> 5 com eficiencia 1');
});

test('supressao no loop: stats -> playerCombatant -> resolveHit suprime a magia pela metade', () => {
  const game = browser();
  installTree(game, [['a', { suppression: { chance: 1 } }]]).alloc('a');
  assert.equal(game.run('playerCombatant().defense.spellSuppression'), 1);
  const outcome = game.run("COMBAT.resolveHit(playerCombatant(), { fire: 100 }, { spell: true, evaded: false, blocked: false, rolls: { suppression: 0, critical: 1 } }).outcome");
  assert.equal(outcome.suppressed, true);
  assert.equal(outcome.byType.fire, 50);
  const attack = game.run("COMBAT.resolveHit(playerCombatant(), { fire: 100 }, { evaded: false, blocked: false, rolls: { suppression: 0, critical: 1 } }).outcome");
  assert.equal(attack.suppressed, undefined);
  assert.equal(attack.byType.fire, 100);
});

test('cargas: tetos e pisos das passivas valem no estado vivo apos o refresh', () => {
  const game = browser();
  installTree(game, [['a', { charges: { max: { power: 1 }, min: { frenzy: 1 } } }]]).alloc('a');
  game.run('refresh()');
  assert.equal(game.run('playerChargeState.chargeLimits.power'), 4);
  assert.equal(game.run('playerChargeState.charges.frenzy'), 1, 'piso de frenesi aplicado');
});

test('cargas: ganho por bloqueio (fonte nova) e expiracao por temporizador ate o piso', () => {
  const game = browser(null, { random: () => 0 });
  installTree(game, [['a', { block: 1, charges: { gainOn: { block: { endurance: 1 } }, min: { frenzy: 1 } } }]]).alloc('a');
  loneMonster(game, { hp: 100000, max: 100000, damage: 4, hit: 0 });
  assert.equal(game.run('playerChargeState.charges.endurance'), 0);
  updates(game, 3);
  assert.ok(game.run('playerChargeState.charges.endurance') >= 1, 'bloquear gerou carga de resistencia');
  assert.ok(game.run('playerChargeState.charges.frenzy') >= 1, 'piso de frenesi mantido');

  game.run("playerChargeState = COMBAT.addCharge(playerChargeState, 'power', 1); playerChargeTimers.power = .01;");
  assert.equal(game.run('playerChargeState.charges.power'), 1);
  updates(game, 2);
  assert.equal(game.run('playerChargeState.charges.power'), 0, 'carga de poder expirou ate o piso 0');
});

test('maldicao no loop: efeito e duracao escalados pelos buckets, custo com eficiencia de maldicao', () => {
  const game = browser();
  installTree(game, [['a', { curses: { effect: .5 }, duration: { skill: .5 }, manaCost: { curseEfficiency: .25 } }]]).alloc('a');
  loneMonster(game, { hp: 100000, max: 100000 });
  const manaBefore = game.run('mana');
  game.get('#curseButton').click();
  const stored = game.run("curseByMonster.get('monster-test').curses[0]");
  assert.ok(stored, 'maldicao aplicada');
  assert.equal(stored.duration, game.run('CURSE_DEF.duration') * 1.5, 'duracao 8 -> 12 com duration.skill .5');
  const baseTaken = game.run('CURSE_DEF.effects.damageTakenMultiplier');
  assert.ok(Math.abs(stored.effects.damageTakenMultiplier - (1 + (baseTaken - 1) * 1.5)) < 1e-9, 'efeito escalado por curses.effect');
  assert.ok(Math.abs(game.run('mana') - (manaBefore - 6.4)) < 1e-9, 'custo 8 -> 6.4 com curseEfficiency .25');
});

test('duracao de invocacao escala com duration.skill e ganhos on kill curam no abate', () => {
  const killWith = withGains => {
    const game = browser(null, { random: () => 0 });
    installTree(game, [['a', withGains ? { duration: { skill: .5 }, gains: { lifeOnKill: 15 } } : { duration: { skill: .5 } }]]).alloc('a');
    game.run("castSummon('minion')");
    assert.equal(game.run('summonState.entities[0].duration'), 45, 'duracao do lacaio 30 -> 45');
    loneMonster(game, { hp: 1, max: 1 });
    game.run('hp = 50');
    game.get('#hit').click();
    assert.ok(game.run('monsters[0].hp') <= 0, 'monstro abatido (sai do array no proximo tick)');
    return game.run('hp');
  };
  // O controle (sem o bucket de ganhos) fecha em 53: 50 + 3 do leech flat
  // legado do applyLifeLeech. Com lifeOnKill 15, fecha em 68 — o delta de
  // 15 e exatamente o bucket novo, sem tocar o legado.
  assert.equal(killWith(false), 53);
  assert.equal(killWith(true), 68);
});
