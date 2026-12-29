'use strict';

// Etapa 2, Fase 7 — sistemas proprios NO LOOP (mesmo harness VM das
// Fases 3-6): pocoes do console compradas/usadas/craftadas com o gold e
// os materiais reais, monstros conjuradores com magia suprimivel,
// ailments de monstro no jogador (persistentes), warcry, rage,
// retaliacao, brands, projeteis, dano sofrido avancado e recoup — com a
// equivalencia legada pinada (sem a passiva/consumo, nada muda).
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
const inline = inlineRaw.replace("(function(){'use strict';", "'use strict';").replace(/\}\)\(\);\s*$/, '');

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
  for (const [id] of nodeDefs) state = passives.allocateNode(tree, state, id);
  game.window.__f7tree = tree; game.window.__f7state = state;
  game.run('PASSIVE_TREE = window.__f7tree; passiveTreeState = window.__f7state;');
}

function loneMonster(game, overrides = {}) {
  const m = { runtimeId: 'monster-test', x: 180, y: 112, hp: 100000, max: 100000, speed: 0, damage: 4, hit: 999, phase: 0, tough: false, flash: 0, ...overrides };
  game.run('worldBossSpawned = true; monsters = [' + JSON.stringify(m) + ']; attackTimer = 999;');
  return m;
}
const updates = (game, n, dt = .05) => { for (let i = 0; i < n; i++) game.window.valePhaserHooks.update(dt); };
const vitals = game => { const c = game.window.valePassiveAPI.getCombatant(); return c.resources.life.current + c.resources.energyShield.current; };
const playerHp = game => game.window.valePassiveAPI.getCombatant().resources.life.current;
const monsterHp = game => game.run('monsters[0].hp');

test('boot legado: saves desligados, pocoes zeradas, combatente sem campos da Fase 7', () => {
  const game = browser();
  assert.equal(game.store.size, 0);
  const potions = game.window.valePotionAPI.getState();
  assert.deepEqual(JSON.parse(JSON.stringify(potions.basicas)), { vida: 0, mana: 0 });
  assert.deepEqual(JSON.parse(JSON.stringify(potions.especiais)), []);
  const c = game.window.valePassiveAPI.getCombatant();
  assert.equal('damageTakenAs' in c, false);
  assert.equal('damageTaken' in c, false);
  assert.deepEqual(c.ailments, []);
});

test('pocoes: comprar basica com gold, usar e ver o PV subir; craftar e usar a Furia', () => {
  const game = browser();
  const api = game.window.valePotionAPI;
  game.run('gold = 50; hp = 10;');
  const hpMax = game.window.valeLandscapeAPI.getHud().hpMax;
  assert.equal(api.buyBasica('vida'), true);
  assert.equal(api.getState().gold, 25);
  assert.equal(api.getState().basicas.vida, 1);
  assert.equal(api.buyBasica('vida'), true);
  assert.equal(api.buyBasica('vida'), false); // sem gold pra terceira
  assert.equal(api.useBasica('vida'), true);
  assert.ok(Math.abs(playerHp(game) - (10 + hpMax * 0.30)) < 0.01, 'vida basica restaura 30% do maximo');
  assert.equal(api.getState().basicas.vida, 1);
  // Craft da Furia: 2 ossos + 1 minerio (materiais de monstro).
  game.run('progression.mats.ore = 1; potionWorkshop.bone = 2;');
  assert.equal(api.craft('furia'), true);
  assert.deepEqual(JSON.parse(JSON.stringify(api.getState().especiais)), [{ id: 'furia', count: 1 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(api.getState().mats)), { herb: 0, ore: 0, bone: 0 });
  assert.equal(api.useEspecial(0), true);
  assert.equal(api.getState().buffs.length, 1);
  assert.equal(api.getState().buffs[0].id, 'furia');
  assert.deepEqual(JSON.parse(JSON.stringify(api.getState().especiais)), []);
  assert.equal(game.store.size, 0); // nada foi parar no localStorage
});

test('pocoes: passiva de frasco escala a recuperacao da basica', () => {
  const game = browser();
  installTree(game, [['frasco', { flasks: { lifeRecovery: 1 } }]]);
  const api = game.window.valePotionAPI;
  game.run('gold = 25; hp = 10;');
  const hpMax = game.window.valeLandscapeAPI.getHud().hpMax;
  assert.equal(api.buyBasica('vida'), true);
  assert.equal(api.useBasica('vida'), true);
  assert.ok(Math.abs(playerHp(game) - (10 + hpMax * 0.60)) < 0.01, 'lifeRecovery 100% dobra a restauracao');
});

function casterRun(random, tree) {
  const game = browser(null, { random });
  if (tree) installTree(game, tree);
  game.run('worldMapId = "cinzas";');
  loneMonster(game, { caster: { element: 'fire', name: 'Xamã das Cinzas' }, castT: 0, castInterval: 2.4 });
  const before = vitals(game);
  updates(game, 1);
  return { game, drop: before - vitals(game) };
}

test('conjurador: magia acerta o jogador pelo pipeline de spell', () => {
  const { drop } = casterRun(() => .99, null);
  assert.ok(drop > 5 && drop < 12, 'dano de magia esperado ~8,8; veio ' + drop);
});

test('conjurador: supressao do jogador age sobre a magia (consumidor da Fase 6)', () => {
  const plain = casterRun(() => .99, null);
  const suppressed = casterRun(() => .99, [['sup', { suppression: { chance: 1, prevented: 0 } }]]);
  assert.ok(suppressed.drop > 2 && suppressed.drop < plain.drop * 0.75, 'suprimida cai ~pela metade: ' + suppressed.drop + ' vs ' + plain.drop);
});

test('conjurador: ailment de monstro fica no jogador e o DoT corre no tick', () => {
  const { game } = casterRun(() => 0, null);
  const ailments = game.window.valePassiveAPI.getCombatant().ailments;
  assert.ok(ailments.some(a => a.type === 'burning'), 'jogador queimando: ' + JSON.stringify(ailments));
  const v1 = vitals(game);
  updates(game, 30); // 1,5 s de DoT (o cast seguinte so vem aos 2,4 s)
  assert.ok(vitals(game) < v1 - 1, 'o burning continua drenando');
});

test('warcry: o grito aumenta o dano dos ataques exercidos', () => {
  const game = browser();
  installTree(game, [['grito', { warcries: { effect: 0.25, duration: 0, cooldownRecovery: 0 } }]]);
  loneMonster(game, { x: 180, y: 112 });
  game.run('attackTimer = 0.3;');
  updates(game, 50); // 2,5 s — antes do primeiro grito (recarga inicial 3 s)
  const hp1 = monsterHp(game);
  updates(game, 20); // t = 3,5 s — o grito ja saiu
  const hp2 = monsterHp(game);
  updates(game, 50); // janela pos-grito, com ataques exercidos
  const hp3 = monsterHp(game);
  const before = 100000 - hp1, after = hp2 - hp3;
  assert.ok(before > 0 && after > before * 1.1, 'dano pos-grito maior: ' + after + ' vs ' + before);
});

test('rage: pilhas de acerto degeneram a vida; sem a passiva, nada acontece', () => {
  const withRage = browser();
  installTree(withRage, [['furia', { rage: { gainPerHit: 1 } }]]);
  loneMonster(withRage, { x: 180, y: 112 });
  withRage.run('attackTimer = 0.3;');
  const hp0 = playerHp(withRage);
  updates(withRage, 100); // 5 s de acertos acumulando pilhas
  assert.ok(playerHp(withRage) < hp0 - 0.5, 'degeneracao do rage drena: ' + hp0 + ' -> ' + playerHp(withRage));
  const legacy = browser();
  loneMonster(legacy, { x: 180, y: 112 });
  legacy.run('attackTimer = 0.3;');
  const hpL = playerHp(legacy);
  updates(legacy, 100);
  assert.equal(playerHp(legacy), hpL);
});

test('retaliacao: bloquear um golpe devolve dano ao agressor; sem a passiva, nao devolve', () => {
  const game = browser();
  installTree(game, [['muralha', { block: 1 }], ['revide', { retaliation: { damage: 0.5 } }]]);
  loneMonster(game, { x: 180, y: 112, hit: 0, damage: 4 });
  updates(game, 2);
  assert.ok(monsterHp(game) < 99995, 'o agressor sofreu a retaliacao: ' + monsterHp(game));
  const legacy = browser();
  installTree(legacy, [['muralha', { block: 1 }]]);
  loneMonster(legacy, { x: 180, y: 112, hit: 0, damage: 4 });
  updates(legacy, 2);
  assert.equal(monsterHp(legacy), 100000);
});

test('brands: a rajada marca e a marca drena o alvo; projeteis adicionais dobram os acertos', () => {
  const game = browser();
  installTree(game, [['marca', { brands: { damage: 0.1 } }]]);
  loneMonster(game, { x: 185, y: 112 });
  game.run('arcaneStrike();');
  const hp1 = monsterHp(game);
  assert.ok(hp1 < 100000, 'a rajada acertou');
  updates(game, 50); // 2,5 s: dois ticks da marca
  assert.ok(monsterHp(game) < hp1 - 5, 'a marca drenou: ' + hp1 + ' -> ' + monsterHp(game));
  const legacy = browser();
  loneMonster(legacy, { x: 185, y: 112 });
  legacy.run('arcaneStrike();');
  const hpL = monsterHp(legacy);
  updates(legacy, 50);
  assert.equal(monsterHp(legacy), hpL);
  const proj = browser();
  installTree(proj, [['dobro', { projectiles: { count: 1 } }]]);
  loneMonster(proj, { x: 185, y: 112 });
  proj.run('arcaneStrike();');
  assert.ok(100000 - monsterHp(proj) > (100000 - hpL) * 1.8, 'dois projeteis, ~dobro de dano');
});

test('dano sofrido avancado no loop: taken as desvia dano da armadura pra resistencia', () => {
  const melee = tree => {
    const game = browser();
    installTree(game, tree);
    loneMonster(game, { x: 180, y: 112, hit: 0, damage: 20 });
    const before = vitals(game);
    updates(game, 1);
    return before - vitals(game);
  };
  const armored = melee([['placa', { armor: 50 }]]);
  const converted = melee([['placa', { armor: 50 }], ['desvio', { damageTakenAs: { physical: { fire: 0.5 } } }]]);
  assert.ok(converted > armored + 0.3, 'metade vira fogo sem resistencia e o total sobe: ' + converted + ' vs ' + armored);
});

test('recoup: parte do dano sofrido volta como vida ao longo dos segundos', () => {
  const game = browser();
  installTree(game, [['retorno', { recoup: { life: 0.5 } }]]);
  loneMonster(game, { x: 180, y: 112, hit: 0, damage: 20 });
  updates(game, 1);
  const rightAfter = playerHp(game);
  updates(game, 20); // 1 s de fluxo de recoup (janela de 4 s)
  assert.ok(playerHp(game) > rightAfter + 0.5, 'o recoup devolveu vida: ' + rightAfter + ' -> ' + playerHp(game));
});
