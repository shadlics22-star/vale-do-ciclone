'use strict';
// Etapa 2, Fase 3 (parte B) — o LOOP: monstros combatentes de verdade no
// index.html. Cobre: precisao do jogador em stats(), erro por evasao,
// mitigacao pela armadura do monstro, o monstro atacando com precisao
// propria (acerto e EVADIU), morte/respawn conservador, ailment pela gema
// ativa (e a equivalencia sem gema), resistencia elementar do monstro,
// leech em pool com teto de dreno e o combatente reforçado do chefe.
//
// Harness: o mais completo da casa (classes + gemas + sockets + tela da
// arvore, como equip-sockets-screen) MAIS o `run` de game-integration.
// Como o jogo inteiro vive numa IIFE, o run so alcança os internos
// (monsters, leechPool, floating, hp...) se o script rodar sem o invólucro:
// o harness remove SO o `(function(){'use strict';` inicial e o `})();`
// final antes de avaliar — o corpo executado é o mesmo da página.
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
  const gameMath=Object.create(Math); gameMath.random=typeof options.random==='function'?options.random:()=>.99;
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

// One monster on the player's tile, alone in the world, with the player's
// auto-attack parked (attackTimer huge) so only the scripted actions hit.
function loneMonster(game, overrides = {}) {
  const m = { runtimeId: 'monster-test', x: 165, y: 112, hp: 100, max: 100, speed: 0, damage: 4, hit: 999, phase: 0, tough: false, flash: 0, ...overrides };
  game.run('monsters = [' + JSON.stringify(m) + ']; attackTimer = 999;');
  return m;
}
const updates = (game, n, dt = .05) => { for (let i = 0; i < n; i++) game.window.valePhaserHooks.update(dt); };

test('a. stats().accuracy is 50 for a fresh level-1 character (20 + 3 x dexterity 10)', () => {
  const game = browser();
  assert.equal(game.window.valePassiveAPI.getStats().accuracy, 50);
  assert.equal(game.run('stats().accuracy'), 50);
});

test('b. evasion makes a swing miss (ERROU, no damage); a landed swing is mitigated by monster armor', () => {
  let roll = .999;
  const game = browser(null, { random: () => roll });
  loneMonster(game, { hp: 100, max: 100 });
  game.get('#hit').click();
  assert.equal(game.run('monsters[0].hp'), 100, 'random .999 >= hitChance .925: the swing misses');
  assert.ok(game.run('floating.map(f=>f.text)').includes('ERROU'), 'miss is surfaced as ERROU');
  roll = 0;
  game.run('manualTimer = 0; floating.length = 0;');
  game.get('#hit').click();
  const hp = game.run('monsters[0].hp');
  const dealt = 100 - hp;
  // Raw input: rolled.total 27 x crit 1.5 (roll 0) x perHitFactor .65 x 2 hits = 52.65.
  assert.ok(dealt > 0, 'the swing lands and deals damage');
  assert.ok(dealt < 52.65, 'armor (10) mitigates below the raw total: dealt ' + dealt);
});

test('c. the monster really attacks: its own accuracy vs player evasion (hit lands / EVADIU)', () => {
  const hitGame = browser(null, { random: () => 0 });
  loneMonster(hitGame, { hp: 10000, max: 10000, damage: 10, hit: 0 });
  const hpBefore = hitGame.run('hp'), esBefore = hitGame.run('energyShield');
  updates(hitGame, 3);
  assert.ok(hitGame.run('hp') < hpBefore || hitGame.run('energyShield') < esBefore,
    'adjacent monster with hit timer ready wounds the player (hp ' + hpBefore + ' -> ' + hitGame.run('hp') + ', ES ' + esBefore + ' -> ' + hitGame.run('energyShield') + ')');

  const missGame = browser(null, { random: () => .999 });
  loneMonster(missGame, { hp: 10000, max: 10000, damage: 10, hit: 999 });
  updates(missGame, 1); // builds the monster combatant without attacking
  const missHpBefore = missGame.run('hp');
  missGame.run('monsters[0].attackRating = 1; monsters[0].hit = 0; floating.length = 0;');
  updates(missGame, 1);
  assert.ok(missGame.run('floating.map(f=>f.text)').includes('EVADIU'), 'low attack rating vs player evasion reads EVADIU');
  assert.equal(missGame.run('hp'), missHpBefore, 'evaded attack deals no damage');
});

test('d. death is conservative: respawn restores full life and resets the encounter (and zeroes the leech pool)', () => {
  const game = browser(null, { random: () => 0 });
  loneMonster(game, { hp: 10000, max: 10000, damage: 50, hit: 0 });
  game.run('hp = 5; leechPool.life = 30;');
  updates(game, 2);
  assert.equal(game.run('hp'), 0, 'the strong adjacent monster kills the player');
  assert.ok(game.run('respawn') > 0, 'respawn timer is running');
  assert.equal(game.run('leechPool.life'), 0, 'leech pool is zeroed on death');
  updates(game, 50); // 2.5s > 2.2s respawn
  assert.equal(game.run('respawn') <= 0, true, 'respawn finished');
  assert.equal(game.run('hp'), game.run('stats().hpmax'), 'life is full again after respawn');
  assert.equal(game.run('worldRunKills'), 0, 'the encounter was reset');
});

test('e. the socketed active gem grants its base ailment chance; without a gem there is none', () => {
  const game = browser(null, { random: () => 0 });
  const api = game.window.valeGemAPI;
  api.addGem('ciclone');
  const uid = api.getGemInventory()[0].uid;
  const sockets = api.getItemSockets('base-0').sockets;
  const idx = sockets.findIndex(s => s.color === 'red' || s.color === 'white');
  assert.ok(idx >= 0, 'the base sword has a red/white socket for Ciclone');
  api.socketGem('base-0', idx, uid);
  loneMonster(game, { hp: 10000, max: 10000 });
  game.get('#hit').click();
  const types = game.run('monsters[0].combat.ailments.map(a=>a.type)');
  assert.ok(types.includes('bleeding'), 'Ciclone (physical) applies bleeding on a roll of 0, got ' + types);
  const hpAfterSwing = game.run('monsters[0].hp');
  game.run('monsters[0].x = 40; monsters[0].y = 52;'); // far away: no new swings, no monster attacks
  updates(game, 20); // 1s of bleed DoT
  assert.ok(game.run('monsters[0].hp') < hpAfterSwing, 'bleed keeps draining HP without new swings');

  const bare = browser(null, { random: () => 0 });
  loneMonster(bare, { hp: 10000, max: 10000 });
  bare.get('#hit').click();
  assert.deepEqual(bare.run('monsters[0].combat.ailments'), [], 'no socketed gem -> no ailment (legacy equivalence)');
});

test('f. monster resistance halves elemental damage (arcane strike vs 50% lightning resistance)', () => {
  const dealtAgainst = resisted => {
    const game = browser(null, { random: () => 0 });
    loneMonster(game, { hp: 10000, max: 10000 });
    if (resisted) {
      game.window.__resisted = combat.createCombatant({
        attributes: { strength: 10, dexterity: 10, intelligence: 10 },
        resources: { life: { current: 10000, max: 10000 }, mana: { current: 0, max: 0 }, energyShield: { current: 0, max: 0 } },
        defense: { armor: 10, evasion: 23, resistances: { fire: 0, cold: 0, lightning: .5, chaos: 0 }, blockChance: 0, blockEffect: .5 },
        damage: { physical: 4 }, critical: { chance: .05, multiplier: 1.5 }, regeneration: { life: 0, mana: 0, energyShield: 0 }
      });
      game.run('monsters[0].combat = window.__resisted;');
    }
    game.get('#arcaneButton').click();
    return 10000 - game.run('monsters[0].hp');
  };
  const control = dealtAgainst(false), resisted = dealtAgainst(true);
  assert.ok(control > 0, 'control monster takes arcane damage');
  const ratio = resisted / control;
  assert.ok(ratio > .4 && ratio < .6, 'resisted damage is ~half the control: ' + resisted + ' vs ' + control);
});

test('g. leech pool: accrual via applyLifeLeech, drain capped at 20% of max per second', () => {
  const game = browser();
  game.run('monsters = []; attackTimer = 999;'); // isolate: nothing fights, nothing spawns (roll .99)
  game.run('leechPool.life = 0; applyLifeLeech({ flags: { lifeLeech: true } }, 200);');
  assert.equal(game.run('leechPool.life'), 2, 'legacy flag accrues 1% of dealt into the pool (no instant heal)');
  game.run('applyLifeLeech({ flags: {} }, 200);');
  assert.equal(game.run('leechPool.life'), 2, 'no flag and no passive leech -> nothing accrues');
  const hpmax = game.run('stats().hpmax'), capPerSecond = hpmax * .2;
  game.run('hp = 50; leechPool.life = 40;');
  updates(game, 10); // 0.5s at the 20%-of-max/s cap
  const drained = Math.min(40, capPerSecond * .5);
  assert.ok(Math.abs(game.run('hp') - (50 + drained)) < 1e-9, 'HP rises at the capped rate (' + capPerSecond + '/s): ' + game.run('hp'));
  assert.ok(Math.abs(game.run('leechPool.life') - (40 - drained)) < 1e-9, 'pool drains by the recovered amount: ' + game.run('leechPool.life'));
  updates(game, 40); // 2s more: the rest of the pool drains well within that
  assert.equal(game.run('leechPool.life'), 0, 'pool empties');
  assert.ok(Math.abs(game.run('hp') - 90) < 1e-9, 'all 40 pooled life was recovered over time: ' + game.run('hp'));
  // NOTA (Fase 3): o acrescimo por passiva (agg.leech.*) nao e testavel no
  // loop nesta etapa — a arvore embarcada ainda nao tem nos de leech
  // (Etapa 3 os popula); ele esta coberto no nivel do agregado (parte A).
});

test('h. the boss combatant is tougher than a common monster of the same map', () => {
  const game = browser();
  loneMonster(game, { hp: 35, max: 35 });
  game.run('ensureMonsterCombat(monsters[0]);');
  const commonArmor = game.run('monsters[0].combat.defense.armor');
  const commonFireRes = game.run('monsters[0].combat.defense.resistances.fire');
  game.run('worldSpawnBoss();');
  const boss = game.run('monsters.find(m=>m.boss)');
  assert.ok(boss, 'boss spawned');
  assert.ok(boss.combat.defense.armor > commonArmor, 'boss armor ' + boss.combat.defense.armor + ' > common ' + commonArmor);
  assert.ok(boss.combat.defense.resistances.fire > commonFireRes, 'boss fire resistance ' + boss.combat.defense.resistances.fire + ' > common ' + commonFireRes + ' (+.15 boss bonus)');
  assert.ok(boss.attackRating > 38, 'boss attack rating is boosted: ' + boss.attackRating);
});
