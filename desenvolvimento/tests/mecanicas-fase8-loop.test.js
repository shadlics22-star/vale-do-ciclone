'use strict';

// Etapa 2, Fase 8 — KEYSTONES NO LOOP (mesmo harness VM das Fases 3-7):
// arvore autorada com nos { keystones: { <id>: true } } e o comportamento
// observavel de cada consumidor — Mind Over Matter cobrando mana,
// Avatar of Fire cortando o dano do swing, Iron Reflexes convertendo
// evasao em armadura, Blood Magic pagando com vida, Eldritch Battery
// pagando com o escudo, o dreno do The Agnostic, as mortalhas do Ghost
// Dance, o dano direto nulo do Ancestral Bond (+1 totem), a curse que
// nao expira do Hex Master, a reserva do Supreme Ego, o Point Blank
// variando com a distancia e o Vaal Pact bloqueando a pocao de vida —
// com a equivalencia legada pinada (sem keystone, nada muda).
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
  game.window.__f8tree = tree; game.window.__f8state = state;
  game.run('PASSIVE_TREE = window.__f8tree; passiveTreeState = window.__f8state;');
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

const playerMana = game => game.window.valePassiveAPI.getCombatant().resources.mana.current;
const playerShield = game => game.window.valePassiveAPI.getCombatant().resources.energyShield.current;
const gStats = game => game.window.valePassiveAPI.getStats();

test('boot legado: sem keystone alocada, combatente e stats nao ganham campos da Fase 8', () => {
  const game = browser();
  assert.equal(game.store.size, 0, 'localStorage vazio com saves desligados');
  const c = game.window.valePassiveAPI.getCombatant();
  assert.equal('keystones' in c, false);
  const s = gStats(game);
  assert.equal('spellDodgeChance' in s, false);
  assert.ok(s.manaMax > 0 && s.defense.evasion > 0);
});

test('Mind Over Matter: o golpe do monstro cobra 40% da mana', () => {
  const game = browser();
  installTree(game, [['mom', { keystones: { mindOverMatter: true } }]]);
  loneMonster(game, { damage: 10, hit: 0 }); // hit: 0 = o timer de ataque dele vencido: golpe imediato
  game.run('energyShield = 0;');
  const mana0 = playerMana(game), hp0 = playerHp(game);
  updates(game, 2); // 0,1 s: um golpe so (o proximo so vem no intervalo dele)
  const mana1 = playerMana(game), hp1 = playerHp(game);
  assert.ok(hp1 < hp0, 'a vida caiu com o golpe');
  assert.ok(mana0 - mana1 > 3 && mana0 - mana1 < 5, `mana cobrada ~4 (40% de 10), foi ${mana0 - mana1}`);
  assert.ok(hp0 - hp1 > 5 && hp0 - hp1 < 7, `vida perdeu ~6, foi ${hp0 - hp1}`);
});

test('Avatar of Fire: o swing causa cerca de metade do dano (so a metade de fogo passa)', () => {
  const plain = browser();
  loneMonster(plain);
  const hp0 = monsterHp(plain);
  plain.run('swing(false)');
  const lossPlain = hp0 - monsterHp(plain);
  assert.ok(lossPlain > 0, 'swing legado acerta');
  const game = browser();
  installTree(game, [['aof', { keystones: { avatarOfFire: true } }]]);
  loneMonster(game);
  const hpA = monsterHp(game);
  game.run('swing(false)');
  const lossAof = hpA - monsterHp(game);
  assert.ok(lossAof > 0, 'o fogo convertido ainda fere');
  assert.ok(lossAof < lossPlain * 0.68, `AoF ${lossAof} << legado ${lossPlain} (fisico zera, metade vira fogo)`);
});

test('Iron Reflexes: a evasao final vira armadura e a evasao zera', () => {
  const plain = browser();
  const s0 = gStats(plain);
  const game = browser();
  installTree(game, [['ir', { keystones: { ironReflexes: true } }]]);
  const s1 = gStats(game);
  assert.equal(s1.defense.evasion, 0);
  assert.ok(Math.abs(s1.defense.armor - (s0.defense.armor + s0.defense.evasion)) < 1e-9,
    `armadura ${s1.defense.armor} = ${s0.defense.armor} + evasao ${s0.defense.evasion}`);
});

test('Blood Magic: mana maxima zero, vida +10% e a aura passa a reservar vida', () => {
  const plain = browser();
  const s0 = gStats(plain);
  const game = browser();
  installTree(game, [['bm', { keystones: { bloodMagic: true } }]]);
  const s1 = gStats(game);
  assert.equal(s1.manaMax, 0);
  assert.ok(Math.abs(s1.hpmax - s0.hpmax * 1.1) < 1.5, `hpmax ${s1.hpmax} ~ 1,1 x ${s0.hpmax}`);
  const hp0 = playerHp(game);
  game.run('toggleAura()');
  assert.ok(Math.abs(playerHp(game) - (hp0 - 3)) < 0.6, `ativar a aura pagou 3 de VIDA: ${playerHp(game)} vs ${hp0}`);
  assert.equal(playerMana(game), 0, 'mana segue zerada');
  const hp1 = playerHp(game);
  game.run('monsters = []; arcaneStrike()'); // campo vazio: sem abates (a gema cura por abate e sujaria a medida)
  assert.ok(Math.abs(playerHp(game) - (hp1 - 12)) < 0.6, `a rajada pagou 12 de vida: ${playerHp(game)} vs ${hp1}`);
});

test('Eldritch Battery: a skill paga o escudo antes da mana', () => {
  const game = browser();
  installTree(game, [['eb', { keystones: { eldritchBattery: true } }]]);
  const shield0 = playerShield(game), mana0 = playerMana(game);
  assert.ok(shield0 > 0, 'escudo cheio no boot');
  game.run('arcaneStrike()');
  assert.equal(playerShield(game), 0, 'o escudo pagou a primeira parte do custo (12)');
  assert.ok(Math.abs(playerMana(game) - (mana0 - (12 - shield0))) < 0.01,
    `mana pagou so o resto: ${playerMana(game)} vs ${mana0 - (12 - shield0)}`);
});

test('The Agnostic: a mana drena pra vida enquanto a vida nao esta cheia', () => {
  const game = browser();
  installTree(game, [['ag', { keystones: { theAgnostic: true } }]]);
  loneMonster(game, { damage: 0 });
  game.run('hp = 10; mana = 50;');
  updates(game, 20); // 1 s: dreno de 20% da mana maxima (50) = 10
  assert.ok(playerHp(game) > 16, `vida subiu pelo dreno: ${playerHp(game)}`);
  assert.ok(playerMana(game) < 45, `mana caiu pelo dreno: ${playerMana(game)}`);
});

test('Ghost Dance: mortalhas sobem a cada 2 s ate 3 e o teto do escudo e a evasao', () => {
  const game = browser();
  installTree(game, [['gd', { keystones: { ghostDance: true } }]]);
  loneMonster(game, { damage: 0 }); // campo estavel: sem golpes de spawns naturais consumindo mortalhas
  const s = gStats(game);
  assert.ok(s.shieldMax <= s.defense.evasion, 'teto do escudo limitado pela evasao');
  assert.equal(game.run('ghostShrouds'), 0);
  updates(game, 50); // 2,5 s
  assert.equal(game.run('ghostShrouds'), 1);
  updates(game, 100); // +5 s
  assert.equal(game.run('ghostShrouds'), 3);
});

test('Ancestral Bond: dano direto nulo e +1 totem', () => {
  const plain = browser();
  const totem0 = plain.run('characterSummonLimits().totem');
  const game = browser();
  installTree(game, [['ab', { keystones: { ancestralBond: true } }]]);
  assert.equal(game.run('characterSummonLimits().totem'), totem0 + 1);
  loneMonster(game);
  const hp0 = monsterHp(game);
  game.run('swing(false)');
  assert.equal(monsterHp(game), hp0, 'o swing nao fere com o Vinculo Ancestral');
});

test('Hex Master: a curse nao expira enquanto o monstro vive (e o controle expira)', () => {
  const curseNode = ['c1', { curses: { limit: 1, effect: 0.2 } }];
  const plain = browser();
  installTree(plain, [curseNode]);
  loneMonster(plain);
  plain.run('castCurse()');
  assert.equal(plain.run('curseByMonster.size'), 1);
  updates(plain, 240); // 12 s > duracao base de 6 s
  assert.equal(plain.run('curseByMonster.size'), 0, 'sem a keystone, a curse expira');
  const game = browser();
  installTree(game, [curseNode, ['hm', { keystones: { hexMaster: true } }]]);
  loneMonster(game);
  game.run('castCurse()');
  assert.equal(game.run('curseByMonster.size'), 1);
  updates(game, 240);
  assert.equal(game.run('curseByMonster.size'), 1, 'com Hex Master, a curse persiste');
});

test('Supreme Ego: a reserva da aura sobe 40% e o efeito escala com o reservado', () => {
  const plain = browser();
  const res0 = plain.run('auraDef().reservation.value');
  const eff0 = plain.run('auraDef().modifiers.damage.increased.physical');
  const game = browser();
  installTree(game, [['se', { keystones: { supremeEgo: true } }]]);
  const res1 = game.run('auraDef().reservation.value');
  assert.ok(Math.abs(res1 - res0 * 1.4) < 0.01, `reserva ${res1} = ${res0} x 1,4`);
  const eff1 = game.run('auraDef().modifiers.damage.increased.physical');
  assert.ok(eff1 > eff0 * 1.1, `efeito da aura escalou: ${eff1} > ${eff0}`);
});

test('Point Blank: o projetil fere mais de perto do que de longe', () => {
  const game = browser();
  installTree(game, [['pb', { keystones: { pointBlank: true } }]]);
  // Stub documentado do contexto: a gema de projetil real (Flecha do
  // Vendaval) nao esta equipada neste cenario; o que se mede e o
  // consumidor do Point Blank no swing, nao a gema.
  game.run("playerHitContext = () => ({ sources: ['attack', 'projectile'], tags: ['attack', 'projectile'], weaponTypes: [], contexts: [], ailmentElement: null, activeSkillId: 'stub' });");
  const near = { runtimeId: 'monster-near', x: 175, y: 110, hp: 100000, max: 100000, speed: 0, damage: 0, hit: 999, phase: 0, tough: false, flash: 0 };
  const far = { runtimeId: 'monster-far', x: 200, y: 125, hp: 100000, max: 100000, speed: 0, damage: 0, hit: 999, phase: 0, tough: false, flash: 0 };
  game.run('worldBossSpawned = true; monsters = [' + JSON.stringify(near) + ', ' + JSON.stringify(far) + ']; attackTimer = 999;');
  game.run('swing(false)');
  const lossNear = 100000 - game.run('monsters[0].hp');
  const lossFar = 100000 - game.run('monsters[1].hp');
  assert.ok(lossNear > 0 && lossFar > 0, `ambos atingidos: ${lossNear} / ${lossFar}`);
  assert.ok(lossNear > lossFar * 1.25, `perto ${lossNear} >> longe ${lossFar}`);
});

test('Vaal Pact: a pocao de vida nao funciona (o controle funciona)', () => {
  const plain = browser();
  plain.run('gold = 50; hp = 10;');
  assert.equal(plain.window.valePotionAPI.buyBasica('vida'), true);
  assert.equal(plain.window.valePotionAPI.useBasica('vida'), true);
  const game = browser();
  installTree(game, [['vp', { keystones: { vaalPact: true } }]]);
  game.run('gold = 50; hp = 10;');
  assert.equal(game.window.valePotionAPI.buyBasica('vida'), true);
  assert.equal(game.window.valePotionAPI.useBasica('vida'), false, 'Vaal Pact bloqueia a recuperacao de vida da pocao');
});
