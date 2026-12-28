'use strict';
// Etapa 2, Fase 4 (parte B) — o LOOP: o contexto do golpe no index.html.
// Cobre: bucket de magia subindo a Rajada Arcana e NÃO o Ciclone (e o de
// ataque ao contrário), attackSpeed na taxa do swing, castSpeed no
// intervalo do lacaio, área de efeito em stats(), conversão físico→fogo
// mudando a mitigação (armadura vs resistência) e bloqueio qualificado
// que só existe com o escudo empunhado.
//
// Harness: o mesmo da Fase 3 (IIFE removida, módulos reais na janela).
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

// Instala uma árvore customizada (raiz + cadeia a-b-c-d) como a árvore do
// personagem e devolve um alocador pros nós da cadeia.
function installTree(game, nodeDefs) {
  const nodes = [{ id: 'root', modifiers: {} }];
  const connections = [];
  let prev = 'root';
  for (const [id, modifiers] of nodeDefs) { nodes.push({ id, modifiers }); connections.push([prev, id]); prev = id; }
  const tree = passives.createTree({ rootId: 'root', nodes, connections });
  let state = passives.createState(tree, { startingPoints: nodeDefs.length });
  game.window.__f4tree = tree; game.window.__f4state = state;
  game.run('PASSIVE_TREE = window.__f4tree; passiveTreeState = window.__f4state;');
  return { alloc(id) { state = passives.allocateNode(tree, state, id); game.window.__f4state = state; game.run('passiveTreeState = window.__f4state;'); } };
}

function loneMonster(game, overrides = {}) {
  const m = { runtimeId: 'monster-test', x: 165, y: 112, hp: 100000, max: 100000, speed: 0, damage: 4, hit: 999, phase: 0, tough: false, flash: 0, ...overrides };
  game.run('monsters = [' + JSON.stringify(m) + ']; attackTimer = 999;');
  return m;
}
const hpOf = game => game.run('monsters[0].hp');

test('a. dano com magias sobe a Rajada Arcana e NÃO muda o Ciclone; dano com ataques faz o inverso', () => {
  const game = browser(null, { random: () => .5 });
  const t = installTree(game, [
    ['magia', { qualified: { spell: { damage: { increased: { physical: .5, fire: .5, cold: .5, lightning: .5, chaos: .5 } } } } }],
    ['ataque', { qualified: { attack: { damage: { increased: { physical: .5, fire: .5, cold: .5, lightning: .5, chaos: .5 } } } } }]
  ]);
  loneMonster(game);
  const swingBase = (() => { const h0 = hpOf(game); game.run('swing(false)'); return h0 - hpOf(game); })();
  const arcBase = (() => { const h0 = hpOf(game); game.run('arcaneStrike()'); return h0 - hpOf(game); })();
  assert.ok(swingBase > 0 && arcBase > 0, 'controle: os dois golpes causam dano');
  t.alloc('magia');
  const swingSpell = (() => { const h0 = hpOf(game); game.run('swing(false)'); return h0 - hpOf(game); })();
  const arcSpell = (() => { const h0 = hpOf(game); game.run('arcaneStrike()'); return h0 - hpOf(game); })();
  assert.equal(swingSpell, swingBase, 'bucket de magia NÃO toca o ataque (Ciclone)');
  assert.ok(Math.abs(arcSpell / arcBase - 1.5) < 0.02, 'Rajada sobe ~50%: ' + arcBase + ' -> ' + arcSpell);
  t.alloc('ataque');
  const swingBoth = (() => { const h0 = hpOf(game); game.run('swing(false)'); return h0 - hpOf(game); })();
  const arcBoth = (() => { const h0 = hpOf(game); game.run('arcaneStrike()'); return h0 - hpOf(game); })();
  assert.ok(Math.abs(swingBoth / swingBase - 1.5) < 0.02, 'Ciclone sobe ~50% com o bucket de ataque: ' + swingBase + ' -> ' + swingBoth);
  assert.equal(arcBoth, arcSpell, 'bucket de ataque NÃO toca a Rajada');
});

test('b. attackSpeed compõe a taxa do swing; castSpeed encurta o intervalo do lacaio; área escala stats().area', () => {
  const game = browser(null, { random: () => .5 });
  const t = installTree(game, [
    ['veloz', { attackSpeed: .5 }],
    ['conjura', { castSpeed: .25, area: { ofEffect: 1 } }]
  ]);
  const rate0 = game.run('stats().rate');
  const area0 = game.run('stats().area');
  t.alloc('veloz');
  const rate1 = game.run('stats().rate');
  assert.ok(Math.abs(rate1 / rate0 - 1.5) < 1e-9, 'taxa x1.5 com +50% attackSpeed: ' + rate0 + ' -> ' + rate1);
  t.alloc('conjura');
  assert.ok(Math.abs(game.run('stats().area') / area0 - 2) < 1e-9, 'área dobra com +100% de área de efeito');
  game.run("castSummon('minion')");
  const interval = game.run('summonState.entities[0].interval');
  assert.ok(Math.abs(interval - 0.8) < 1e-9, 'intervalo do lacaio 1s / 1.25 = 0.8s: ' + interval);
});

test('c. conversão físico→fogo troca a mitigação: escapa da armadura, sofre a resistência a fogo', () => {
  const game = browser(null, { random: () => .5 });
  const t = installTree(game, [['converte', { conversion: { physical: { fire: 1 } } }]]);
  loneMonster(game); // mapa vale: resistências 0, armadura 10
  const dealtPhysical = (() => { const h0 = hpOf(game); game.run('swing(false)'); return h0 - hpOf(game); })();
  t.alloc('converte');
  const dealtFireVale = (() => { const h0 = hpOf(game); game.run('swing(false)'); return h0 - hpOf(game); })();
  assert.ok(dealtFireVale > dealtPhysical, 'convertido não sofre armadura: ' + dealtPhysical + ' -> ' + dealtFireVale);
  game.run('worldMapId = "cinzas"');
  loneMonster(game); // cinzas: resistência a fogo .30
  const dealtFireCinzas = (() => { const h0 = hpOf(game); game.run('swing(false)'); return h0 - hpOf(game); })();
  assert.ok(Math.abs(dealtFireCinzas / dealtFireVale - 0.7) < 0.02, 'a parte convertida sofre os 30% de resistência a fogo: ' + dealtFireVale + ' -> ' + dealtFireCinzas);
});

test('d. bloqueio qualificado de escudo só existe com o escudo empunhado', () => {
  const game = browser(null, { random: () => .5 });
  const t = installTree(game, [['guarda', { qualified: { shield: { block: .1 } } }]]);
  t.alloc('guarda');
  const semEscudo = game.run('stats().defense.blockChance');
  assert.equal(semEscudo, 0, 'sem escudo equipado, o bucket não compõe');
  game.run("gear.push({id:'escudo-teste',name:'Escudo de Teste',short:'Escudo',on:true,slot:'offhand',slotKey:'offhand',baseClass:'escudos',rarity:'common',socketCount:0,dmg:0,hp:0,move:0,strength:0,dexterity:0,intelligence:0,armor:0,evasion:0,mana:0,energyShield:0,blockChance:0,fireRes:0,coldRes:0,lightningRes:0,chaosRes:0,effect:''})");
  const comEscudo = game.run('stats().defense.blockChance');
  assert.ok(Math.abs(comEscudo - 0.1) < 1e-12, 'com escudo, +10% de bloqueio: ' + comEscudo);
});

test('e. contexto do golpe: tags das gemas, arma e empunhadura', () => {
  const game = browser(null, { random: () => .5 });
  const ctx = game.run("JSON.stringify(playerHitContext('swing'))");
  const parsed = JSON.parse(ctx);
  assert.deepEqual(parsed.sources, ['attack', 'melee', 'area'], 'Ciclone legado: attack/melee/area');
  assert.equal(parsed.weapon, 'sword', 'espada inicial é sword');
  assert.deepEqual(parsed.contexts, ['oneHanded']);
  const arc = JSON.parse(game.run("JSON.stringify(playerHitContext('arcane'))"));
  assert.deepEqual(arc.sources, ['spell', 'area'], 'Rajada: spell/area');
});
