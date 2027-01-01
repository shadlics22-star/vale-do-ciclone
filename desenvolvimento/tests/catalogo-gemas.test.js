'use strict';

// Catalogo de Gemas v1 (APROVADO pelo dono em 31/12/2026): 24 ativas
// (8/cor), 3 gemas de aura e 20 suportes, so com mecanicas que o motor
// ja prova. Este arquivo e ADITIVO: prova o catalogo (defs validas,
// socket/cor), a resolucao (effect mesclado em socket-systems) e o
// efeito RESOLVENDO — nos modulos donos de cada familia (combat, aura,
// summon) e no loop real do jogo (mesmo harness VM das frentes de
// fiacao), com pelo menos uma gema nova encaixada e usada em combate.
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
const treeData = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/poe1-passive-tree-3.29.1.json'), 'utf8'));

const close = (actual, expected, label) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, label + ': expected ' + expected + ', got ' + actual);

// ---------------------------------------------------------------------
// Catalogo: contagem e ids do documento de design aprovado
// ---------------------------------------------------------------------

const NOVAS_ATIVAS = {
  red: ['terremoto-da-cratera', 'rugido-do-vale', 'chamado-de-sangue', 'sede-de-sangue', 'lamina-hemorragica', 'postura-da-trincheira', 'cravos-de-ferro'],
  green: ['chuva-de-flechas', 'flecha-envenenada', 'armadilha-de-laco', 'mina-de-cinzas', 'passo-do-vendaval', 'danca-das-laminas', 'tiro-certeiro'],
  blue: ['raio-do-oraculo', 'geada-do-vale', 'marca-do-julgamento', 'maldicao-pele-fragil', 'maldicao-passos-lentos', 'levantar-servo', 'totem-arcano']
};
const NOVOS_SUPORTES = ['projeteis-multiplos', 'critico-ampliado', 'vida-roubada', 'mana-roubada', 'dano-de-caos', 'conversao-de-fogo', 'afiamento-cruel', 'toque-venenoso', 'elementos-despertos', 'duracao-ampliada', 'servo-feroz', 'concentracao'];

test('catalogo v1: 24 ativas (8 por cor), 20 suportes, 3 auras — ids do design aprovado', () => {
  const actives = gemItems.listActives();
  assert.equal(actives.length, 24);
  for (const color of ['red', 'green', 'blue']) {
    assert.equal(actives.filter(d => d.color === color).length, 8, color + ' tem 8 ativas');
    for (const id of NOVAS_ATIVAS[color]) {
      assert.equal(gemItems.getGemDef(id).color, color, id + ' e ' + color);
      assert.equal(gemItems.getGemDef(id).kind, 'active');
    }
  }
  assert.equal(gemItems.listSupports().length, 20);
  for (const id of NOVOS_SUPORTES) assert.equal(gemItems.getGemDef(id).kind, 'support', id);
  assert.deepEqual(gemItems.listAuras().map(d => d.id), ['ira-da-cratera', 'guarda-de-pedra', 'clareza']);
  assert.equal(gemItems.listGems().length, 24 + 20 + 3);
});

test('catalogo v1: toda def e valida no schema vigente (base completa, custo coerente)', () => {
  for (const def of gemItems.listActives()) {
    for (const key of ['area', 'rate', 'damage', 'hits', 'perHitFactor', 'onKillHeal']) {
      assert.ok(Number.isFinite(def.base[key]) && def.base[key] >= 0, def.id + '.base.' + key);
    }
    assert.ok(def.manaCost >= 5 && def.manaCost <= 12, def.id + ' manaCost ' + def.manaCost);
    assert.ok(Array.isArray(def.tags) && def.tags.length > 0, def.id + ' tem tags');
  }
  for (const def of gemItems.listAuras()) {
    assert.ok(def.reservation > 0 && def.reservation < 1, def.id + ' reserva e fracao');
    assert.ok(def.modifiers && typeof def.modifiers === 'object', def.id + ' modifiers no formato do aura-systems');
  }
  // instancia de QUALQUER def do catalogo nasce valida, inclusive auras
  for (const def of gemItems.listGems()) {
    const inst = gemItems.createGemInstance(def.id, { uid: 't-' + def.id });
    assert.equal(inst.kind, def.kind, def.id + ' kind preservado na instancia');
    assert.equal(inst.color, def.color);
  }
});

test('catalogo v1: regra de cor do socket vale pra cada gema nova (branco aceita tudo)', () => {
  const wrong = { red: 'green', green: 'blue', blue: 'red' };
  for (const def of gemItems.listGems()) {
    assert.equal(socketSystems.canSocketGem(def.color, def), true, def.id + ' encaixa na propria cor');
    assert.equal(socketSystems.canSocketGem('white', def), true, def.id + ' encaixa no branco');
    assert.equal(socketSystems.canSocketGem(wrong[def.color], def), false, def.id + ' NAO encaixa em ' + wrong[def.color]);
  }
  // encaixe real num layout: gema verde em socket vermelho lanca erro estavel
  const lay = { colors: ['red'], groups: [[0]], groupOf: [0], socketedGems: [null] };
  const inst = gemItems.createGemInstance('chuva-de-flechas', { uid: 'g1' });
  assert.throws(() => socketSystems.socketGem(lay, 0, inst), /does not fit/);
  const lay2 = { colors: ['green'], groups: [[0]], groupOf: [0], socketedGems: [null] };
  assert.deepEqual([...socketSystems.socketGem(lay2, 0, inst)], ['g1']);
});

// ---------------------------------------------------------------------
// Resolucao (socket-systems): o effect mesclado que o loop executa
// ---------------------------------------------------------------------

const LAY = (colors, uids) => ({ colors, groups: [uids.map((_, i) => i)], groupOf: uids.map(() => 0), socketedGems: uids });
const BY = pairs => Object.fromEntries(pairs.map(([uid, defId]) => [uid, gemItems.createGemInstance(defId, { uid })]));
const resolve1 = (colors, pairs) => socketSystems.resolveSocketedSkills(LAY(colors, pairs.map(p => p[0])), BY(pairs))[0];

test('resolucao: legada sem effect NAO ganha o campo (forma resolvida intocada)', () => {
  const r = resolve1(['red'], [['a', 'ciclone']]);
  assert.equal('effect' in r, false);
  assert.equal('projectiles' in r, false);
  assert.equal('durationFactor' in r, false);
});

test('resolucao: projeteis da ativa + suporte somam; dano do suporte compoe', () => {
  const r = resolve1(['green', 'green'], [['a', 'chuva-de-flechas'], ['b', 'projeteis-multiplos']]);
  assert.equal(r.projectiles, 4, '2 da Chuva + 2 do suporte');
  close(r.damage, 0.8 * 0.9, 'dano 0.8 com -10% do Projéteis Múltiplos');
  assert.equal(r.effect.projectiles, 2, 'o effect guarda os projeteis da def');
});

test('resolucao: critico, leech, conversao e ganho-extra viram effect executavel', () => {
  const tiro = resolve1(['green'], [['a', 'tiro-certeiro']]);
  assert.deepEqual(tiro.effect.crit, { chance: 0.25, multiplier: 0.5 });
  close(tiro.effect.accuracyDamageScale, 0.0015, 'escala de precisao do Tiro Certeiro');
  const leech = resolve1(['red', 'red', 'blue'], [['a', 'ciclone'], ['b', 'vida-roubada'], ['c', 'mana-roubada']]);
  assert.deepEqual(leech.effect.leech, { life: 0.02, mana: 0.015 });
  const conv = resolve1(['red', 'red', 'blue'], [['a', 'ciclone'], ['b', 'conversao-de-fogo'], ['c', 'dano-de-caos']]);
  assert.deepEqual(conv.effect.conversion, { physical: { fire: 0.4 } });
  assert.deepEqual(conv.effect.gainAsExtra, { physical: { chaos: 0.25 } });
  const crit = resolve1(['red', 'green'], [['a', 'ciclone'], ['b', 'critico-ampliado']]);
  assert.deepEqual(crit.effect.crit, { chance: 0.12, multiplier: 0.35 });
});

test('resolucao: restricoes novas valem (Servo Feroz so no servo; Projeteis so em projetil)', () => {
  const servo = resolve1(['blue', 'blue'], [['a', 'levantar-servo'], ['b', 'servo-feroz']]);
  assert.deepEqual(servo.supportDefs, ['servo-feroz']);
  close(servo.damage, 1.45, 'Servo Feroz escala o dano resolvido que o castSummon usa');
  const melee = resolve1(['red', 'blue'], [['a', 'ciclone'], ['b', 'servo-feroz']]);
  assert.deepEqual(melee.supportDefs, [], 'servo-feroz nao ajuda skill sem a tag servo');
  const semProj = resolve1(['red', 'green'], [['a', 'ciclone'], ['b', 'projeteis-multiplos']]);
  assert.deepEqual(semProj.supportDefs, [], 'projeteis-multiplos exige a tag projetil');
});

test('resolucao: duracao ampliada vira durationFactor; ailmentChance vira ailmentBonus', () => {
  const r = resolve1(['blue', 'blue'], [['a', 'marca-do-julgamento'], ['b', 'duracao-ampliada']]);
  close(r.durationFactor, 1.45, 'durationFactor');
  const af = resolve1(['red', 'red'], [['a', 'ciclone'], ['b', 'afiamento-cruel']]);
  assert.deepEqual(af.effect.ailmentBonus, { bleeding: 0.35 });
});

// ---------------------------------------------------------------------
// Familias: o contrato de chaves e o MESMO do aggregateEffects
// ---------------------------------------------------------------------

test('familias de gema usam exatamente as chaves das familias de passiva', () => {
  const KEYS = {
    warcries: ['cooldownRecovery', 'duration', 'effect'],
    brands: ['attachmentRange', 'damage', 'duration'],
    retaliation: ['cooldownRecovery', 'damage'],
    rage: ['effect', 'gainPerHit', 'lossSlower', 'maxStacks']
  };
  for (const id of ['rugido-do-vale', 'chamado-de-sangue', 'sede-de-sangue', 'postura-da-trincheira', 'marca-do-julgamento']) {
    const fam = gemItems.getGemDef(id).effect.family;
    assert.ok(fam, id + ' alimenta uma familia');
    for (const [family, provided] of Object.entries(fam)) {
      assert.deepEqual(Object.keys(provided).sort(), KEYS[family], id + ' -> ' + family + ' nas chaves da passiva');
    }
  }
});

// ---------------------------------------------------------------------
// Simulacao de combate nos modulos donos de cada familia
// ---------------------------------------------------------------------

test('simulacao: conversao do Raio do Oraculo zera o fisico e entrega raio (combat-systems)', () => {
  const fx = gemItems.getGemDef('raio-do-oraculo').effect;
  const out = combat.convertComponents({ physical: 100, fire: 0, cold: 0, lightning: 0, chaos: 0 }, fx.conversion, undefined);
  assert.equal(out.physical, 0);
  assert.equal(out.lightning, 100);
  const hit = combat.calculateDamage({ attributes: { strength: 10, dexterity: 10, intelligence: 16 }, damage: { physical: 40 } }, undefined, { conversion: fx.conversion, rolls: { critical: 1 } });
  assert.equal(hit.components.physical, 0);
  assert.ok(hit.components.lightning > 0, 'o golpe calculado sai como raio');
});

test('simulacao: sangramento da Lamina Hemorragica drena vida no tick (combat-systems)', () => {
  const fx = gemItems.getGemDef('lamina-hemorragica').effect.ailment;
  assert.equal(fx.type, 'bleeding');
  const alvo = combat.createCombatant({ attributes: { strength: 10, dexterity: 10, intelligence: 10 }, resources: { life: { current: 1000, max: 1000 } } });
  // magnitude do loop: dano fisico do golpe x fracao de DoT x dotScale da gema
  const comAilment = combat.applyAilment(alvo, 'bleeding', 4, 100 * 0.5 * fx.dotScale);
  const ticked = combat.tickCombatant(comAilment, 2);
  assert.ok(ticked.resources.life.current < 1000 - 100, '2 s de sangramento escalado drenam > 100 de vida: ' + ticked.resources.life.current);
});

test('simulacao: empalar dos Cravos de Ferro — pilha de 10% do fisico x (1+efeito) estoura em dano', () => {
  const imp = gemItems.getGemDef('cravos-de-ferro').effect.impale;
  const stackValue = 200 * 0.10 * (1 + imp.effect); // formula documentada do loop
  close(stackValue, 30, 'pilha dos Cravos sobre golpe fisico de 200');
  const alvo = combat.createCombatant({ attributes: { strength: 10, dexterity: 10, intelligence: 10 }, resources: { life: { current: 500, max: 500 } } });
  const burst = combat.resolveHit(alvo, { physical: stackValue }, { evaded: false, blocked: false });
  assert.ok(burst.outcome.dealt > 20, 'o estouro da pilha causa dano real: ' + burst.outcome.dealt);
});

test('simulacao: Levantar Servo conjura entidade que fere o alvo (summon-systems)', () => {
  const spec = gemItems.getGemDef('levantar-servo').effect.summon;
  let st = summons.createState();
  const res = summons.summon(st, spec.type, { maxLife: spec.life, damage: { [spec.element]: spec.dmg }, interval: spec.interval, duration: spec.duration, radius: spec.radius, x: 0, y: 0 });
  assert.ok(res.entity, 'o servo nasce');
  st = res.state;
  const tick = summons.tick(st, 1.1, [{ id: 'm1', x: 10, y: 0, hp: 100 }]);
  const dmg = tick.events.filter(e => e.type === 'damage');
  assert.equal(dmg.length, 1, 'o servo ataca no intervalo dele');
  assert.equal(dmg[0].amount, spec.dmg, 'dano do servo e o da spec da gema');
  // Mina de Cinzas: dano de FOGO em area na detonacao
  const mina = gemItems.getGemDef('mina-de-cinzas').effect.summon;
  let st2 = summons.createState();
  const r2 = summons.summon(st2, mina.type, { maxLife: mina.life, damage: { [mina.element]: mina.dmg }, interval: mina.interval, duration: mina.duration, radius: mina.radius, blastRadius: mina.blast, x: 0, y: 0 });
  const tick2 = summons.tick(r2.state, 0.1, [{ id: 'm2', x: 5, y: 0, hp: 100 }]);
  const blast = tick2.events.filter(e => e.type === 'damage');
  assert.equal(blast.length, 1);
  assert.equal(blast[0].damage.fire, mina.dmg, 'a mina detona em fogo, nao fisico');
});

test('simulacao: gemas de aura reservam mana de verdade e entregam os modificadores (aura-systems)', () => {
  const defs = gemItems.listAuras().map(d => ({ id: d.id, reservation: { type: 'percent', value: d.reservation }, activationCost: d.activationCost, modifiers: d.modifiers }));
  let st = auras.createAuraState({ mana: { max: 100, current: 100 }, auras: defs, activeAuraIds: [] });
  const on = auras.activateAura(st, 'guarda-de-pedra');
  assert.equal(on.ok, true);
  st = on.state;
  const summary = auras.getManaSummary(st);
  close(summary.reserved, 35, 'Guarda de Pedra reserva 35% de 100');
  close(summary.spendable, 65, 'o teto gastavel cai pela reserva');
  const mods = auras.getAuraModifiers(st);
  assert.equal(mods.defense.armorFlat, 10, 'armadura plana da Guarda');
  close(mods.defense.armorIncreased, 0.25, 'armadura increased da Guarda');
  const ira = auras.activateAura(st, 'ira-da-cratera');
  assert.equal(ira.ok, true, 'Ira cabe junto (35% + 25% <= 100%)');
  close(auras.getAuraModifiers(ira.state).damage.increased.fire, 0.25, 'Ira da Cratera: +25% de dano de fogo');
});

test('simulacao: as duas maldicoes de gema compoem no mesmo alvo (aura-systems)', () => {
  const pele = gemItems.getGemDef('maldicao-pele-fragil').effect.curse;
  const passos = gemItems.getGemDef('maldicao-passos-lentos').effect.curse;
  let target = auras.createTargetState({});
  target = auras.applyCurse(target, pele);
  target = auras.applyCurse(target, passos);
  const mods = auras.getCurseModifiers(target);
  close(mods.damageTakenMultiplier, 1.3, 'Pele Fragil: +30% de dano sofrido');
  close(mods.actionSpeedMultiplier, 0.7, 'Passos Lentos: -30% de velocidade de acao');
  close(mods.damageDealtMultiplier, 0.75, 'Passos Lentos: -25% de dano causado');
  assert.equal(mods.armorFlat, -6, 'Pele Fragil tira armadura');
});

// ---------------------------------------------------------------------
// Loop real (harness VM): gemas novas encaixadas e usadas em combate
// ---------------------------------------------------------------------

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const inlineRaw = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('class ValeScene'));
assert.ok(inlineRaw, 'game inline script exists');
const inline = inlineRaw;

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
  const window={SAVE_ENABLED:!!options.saves,ValeCombatSystems:combat,ValeSummonSystems:summons,ValeAuraSystems:auras,ValePassiveSystems:passives,ValePassiveTreeView:treeView,ValePassiveTreeData:treeData,ValeEquipmentBases:bases,ValeGemSystems:gemModule,ValeGemItems:gemItems,ValeSocketSystems:socketSystems,ValeCharacterClasses:classes,addEventListener(){}};
  const ctx={window,document,localStorage,Phaser,Math:gameMath,Map,Set,Array,Object,Number,String,JSON,Date,console,
    setTimeout,clearTimeout,navigator:{clipboard:{writeText:async()=>{}}}};
  vm.runInNewContext(inline,ctx,{filename:'index.html:inline'});
  return {get,store,localStorage,flushTimers,window,run:code=>vm.runInContext(code,ctx)};
}

const exportSave = game => { game.get('#saveExport').click(); return JSON.parse(game.get('#saveJson').value); };
const importSave = (game, save) => { game.get('#saveJson').value = JSON.stringify(save); game.get('#saveImport').click(); };
const MON = hp => ({ x: 165, y: 112, hp, max: 10000, speed: 0, damage: 0, hit: 999, phase: 0, tough: false, flash: 0 });
const gemInst = (uid, defId) => ({ uid, defId, level: 1, xp: 0, quality: 0 });
const ALL6 = ['red', 'red', 'red', 'red', 'red', 'red'];

function socketedSwordGame(options, { colors = ALL6, socketed, gemsState, monsters = [], mana = 50 }) {
  const game = browser(null, { saves: true, ...options });
  const s = exportSave(game);
  const sword = s.gear.find(g => g.id === 'base-0');
  sword.socketColors = colors; sword.socketGroups = [[0, 1, 2, 3, 4, 5]]; sword.socketedGems = socketed;
  s.gemState = gemsState;
  s.combat.mana = mana; s.hp = 100; s.respawn = 0; s.attackTimer = 5; s.manualTimer = 0; // attackTimer precisa ficar na faixa que o validSave aceita (5, como nos cenarios das outras frentes)
  s.world.player = { x: 165, y: 112 }; s.world.monsters = monsters;
  importSave(game, s);
  return game;
}
const monsterHp = game => exportSave(game).world.monsters[0].hp;
const ticks = (game, n) => { for (let i = 0; i < n; i++) game.window.valePhaserHooks.update(0.05); };

test('loop: Cravos de Ferro empala no swing e a pilha ESTOURA no golpe seguinte', () => {
  const game = socketedSwordGame({ random: () => 0 }, {
    socketed: ['gem-1', null, null, null, null, null],
    gemsState: { gems: [gemInst('gem-1', 'cravos-de-ferro')], inventory: [], nextGemSeq: 2 },
    monsters: [MON(10000)]
  });
  const hp0 = monsterHp(game);
  game.window.valePhaserHooks.pointer();
  const hp1 = monsterHp(game);
  const d1 = hp0 - hp1;
  assert.ok(d1 > 0, 'o primeiro golpe fere');
  ticks(game, 12); // 0.6 s: limpa o manualTimer
  const hpMid = monsterHp(game);
  game.window.valePhaserHooks.pointer();
  const d2 = hpMid - monsterHp(game);
  assert.ok(d2 > d1 * 1.05, 'o segundo golpe cobra a pilha de empalar: ' + d1 + ' -> ' + d2);
});

test('loop: Raio do Oraculo converte o golpe em raio e ignora a armadura (vs Ciclone fisico)', () => {
  const mk = defId => socketedSwordGame({ random: () => 0.5 }, {
    colors: defId === 'raio-do-oraculo' ? ['blue', 'red', 'red', 'red', 'red', 'red'] : ALL6,
    socketed: ['gem-1', null, null, null, null, null],
    gemsState: { gems: [gemInst('gem-1', defId)], inventory: [], nextGemSeq: 2 },
    monsters: [MON(10000)]
  });
  const gFis = mk('ciclone'); const hpF0 = monsterHp(gFis);
  gFis.window.valePhaserHooks.pointer();
  const dealtFis = hpF0 - monsterHp(gFis);
  const gRaio = mk('raio-do-oraculo'); const hpR0 = monsterHp(gRaio);
  gRaio.window.valePhaserHooks.pointer();
  const dealtRaio = hpR0 - monsterHp(gRaio);
  assert.ok(dealtRaio > dealtFis, 'raio (sem reducao de armadura) fere mais que o fisico: ' + dealtRaio + ' > ' + dealtFis);
});

test('loop: Rugido do Vale dispara o grito sozinho e os ataques exercidos batem +30%', () => {
  const game = socketedSwordGame({ random: () => 0.5 }, {
    socketed: ['gem-1', null, null, null, null, null],
    gemsState: { gems: [gemInst('gem-1', 'rugido-do-vale')], inventory: [], nextGemSeq: 2 },
    monsters: [MON(10000)]
  });
  const hp0 = monsterHp(game);
  game.window.valePhaserHooks.pointer();
  const d1 = hp0 - monsterHp(game);
  assert.ok(d1 > 0);
  ticks(game, 80); // 4 s: o grito automatico dispara aos ~3 s (recarga da familia)
  const hpMid = monsterHp(game);
  game.window.valePhaserHooks.pointer();
  const d2 = hpMid - monsterHp(game);
  assert.ok(d2 > d1 * 1.2, 'golpe exercido pelo grito da gema: ' + d1 + ' -> ' + d2);
});

test('loop: Sede de Sangue liga a Furia — cada golpe bate mais que o anterior', () => {
  const game = socketedSwordGame({ random: () => 0.5 }, {
    socketed: ['gem-1', null, null, null, null, null],
    gemsState: { gems: [gemInst('gem-1', 'sede-de-sangue')], inventory: [], nextGemSeq: 2 },
    monsters: [MON(10000)]
  });
  const deltas = [];
  let prev = monsterHp(game);
  for (let i = 0; i < 3; i++) {
    game.window.valePhaserHooks.pointer();
    const now = monsterHp(game);
    deltas.push(prev - now); prev = now;
    ticks(game, 12);
    prev = monsterHp(game);
  }
  assert.ok(deltas[0] > 0, 'o primeiro golpe fere');
  assert.ok(deltas[1] > deltas[0], 'com 1 pilha de Furia bate mais: ' + deltas.join(' -> '));
  assert.ok(deltas[2] > deltas[1], 'com 2 pilhas bate mais ainda: ' + deltas.join(' -> '));
});

test('loop: Marca do Julgamento marca no swing e a marca fere sozinha a cada segundo', () => {
  const game = socketedSwordGame({ random: () => 0.5 }, {
    colors: ['blue', 'red', 'red', 'red', 'red', 'red'],
    socketed: ['gem-1', null, null, null, null, null],
    gemsState: { gems: [gemInst('gem-1', 'marca-do-julgamento')], inventory: [], nextGemSeq: 2 },
    monsters: [MON(10000)]
  });
  game.window.valePhaserHooks.pointer();
  const hpAfterSwing = monsterHp(game);
  assert.ok(hpAfterSwing < 10000, 'o golpe da Marca fere');
  ticks(game, 60); // 3 s sem nenhum swing (attackTimer em 5 no save)
  const drop = hpAfterSwing - monsterHp(game);
  assert.ok(drop >= 10, 'a marca tica dano de raio sozinha: -' + drop + ' em 3 s');
});

test('loop: botao de maldicao lanca a Pele Fragil da gema e o swing seguinte cobra +30%', () => {
  const game = socketedSwordGame({ random: () => 0.5 }, {
    colors: ['red', 'blue', 'red', 'red', 'red', 'red'],
    socketed: ['gem-1', 'gem-2', null, null, null, null],
    gemsState: { gems: [gemInst('gem-1', 'ciclone'), gemInst('gem-2', 'maldicao-pele-fragil')], inventory: [], nextGemSeq: 3 },
    monsters: [MON(10000)]
  });
  const hp0 = monsterHp(game);
  game.window.valePhaserHooks.pointer();
  const d1 = hp0 - monsterHp(game);
  ticks(game, 12);
  game.get('#curseButton').click();
  const hpMid = monsterHp(game);
  game.window.valePhaserHooks.pointer();
  const d2 = hpMid - monsterHp(game);
  assert.ok(d2 > d1 * 1.2, 'alvo com Pele Fragil sofre o golpe amplificado: ' + d1 + ' -> ' + d2);
});

test('loop: Levantar Servo + Servo Feroz — o botao conjura o servo DA GEMA, que fere sozinho', () => {
  const mk = withGem => socketedSwordGame({ random: () => 0.5 }, {
    colors: ['blue', 'blue', 'red', 'red', 'red', 'red'],
    socketed: withGem ? ['gem-1', 'gem-2', null, null, null, null] : [null, null, null, null, null, null],
    gemsState: withGem
      ? { gems: [gemInst('gem-1', 'levantar-servo'), gemInst('gem-2', 'servo-feroz')], inventory: [], nextGemSeq: 3 }
      : { gems: [], inventory: [], nextGemSeq: 1 },
    monsters: [MON(10000)]
  });
  const gGem = mk(true);
  gGem.get('#summonMinion').click();
  ticks(gGem, 40); // 2 s: o servo ataca no intervalo de 1 s, sem swing do jogador
  const dropGem = 10000 - monsterHp(gGem);
  const gLeg = mk(false);
  gLeg.get('#summonMinion').click();
  ticks(gLeg, 40);
  const dropLeg = 10000 - monsterHp(gLeg);
  assert.ok(dropGem >= 30, 'servo da gema (dano 9 x 1.45 do Servo Feroz) fere >= 30 em 2 s: ' + dropGem);
  assert.ok(dropLeg < dropGem, 'o servo legado fere menos que o da gema: ' + dropLeg + ' < ' + dropGem);
});

test('loop: Guarda de Pedra encaixada liga junto no botao de aura e a armadura sobe', () => {
  const armorOf = game => { const m = /Armadura (\d+)/.exec(game.get('#defenseSummary').textContent); return m ? Number(m[1]) : NaN; };
  const mk = withGem => socketedSwordGame({ random: () => 0.5 }, {
    socketed: withGem ? ['gem-1', null, null, null, null, null] : [null, null, null, null, null, null],
    gemsState: withGem
      ? { gems: [gemInst('gem-1', 'guarda-de-pedra')], inventory: [], nextGemSeq: 2 }
      : { gems: [], inventory: [], nextGemSeq: 1 },
    monsters: []
  });
  const gGem = mk(true); const beforeGem = armorOf(gGem);
  gGem.get('#auraToggle').click();
  const gainGem = armorOf(gGem) - beforeGem;
  const gLeg = mk(false); const beforeLeg = armorOf(gLeg);
  gLeg.get('#auraToggle').click();
  const gainLeg = armorOf(gLeg) - beforeLeg;
  assert.ok(gainLeg >= 4, 'controle: a aura legada da +4 de armadura (' + gainLeg + ')');
  assert.ok(gainGem >= gainLeg + 8, 'com a Guarda de Pedra a armadura sobe muito mais: +' + gainGem + ' vs +' + gainLeg);
});
