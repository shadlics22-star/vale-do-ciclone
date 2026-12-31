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
const gemModule = require('../gem-systems.js');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('class ValeScene'));
assert.ok(inline, 'game inline script exists');

// Wiring equivalence suite (Fase 4, item A): stats()/swing()/worldOnKill() now
// resolve the sword gems through ValeGemSystems.resolveSkill instead of the
// old hardcoded constants. Every assertion below is computed from the OLD
// formulas, so any numeric drift from today's live behavior fails here:
//   area  = sword && gems[0] ? 1.25 : 1
//   rate  = (sword && gems[1] ? 1.3 : 1) * (1 + haste*0.08)   (haste = 0)
//   dmg   = round(baseDmg * (sword && gems[2] ? 1.4 : 1))     (baseDmg = 19)
//   swing = round(rolled * (gems[3] ? 0.65 : 1) * (gems[3] ? 2 : 1))  (one round, after hits)
//   heal  = gems[4] ? +3 on kill : 0                           (NOT sword-gated)
// The same scenarios run with the module absent (fallback path) and must
// produce byte-identical observable results.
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
  const gameMath=Object.create(Math); gameMath.random=options.random||(()=>.99); // deterministic: never critical (0.99 >= 0.05)
  const timers=new Map();let timerId=0;const setTimeout=(fn)=>{const id=++timerId;timers.set(id,fn);return id};const clearTimeout=id=>timers.delete(id);
  const flushTimers=()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn()}};
  class Scene { constructor(){} }
  const Phaser={Scene,CANVAS:'CANVAS',Scale:{NONE:'NONE'},Game:class{constructor(){}}};
  const document={querySelector:get,querySelectorAll:()=>[],createElement:()=>new Element('created'),getElementById:get};
  const window={SAVE_ENABLED:!!options.saves,ValeCombatSystems:combat,ValeSummonSystems:summons,ValeAuraSystems:auras,ValePassiveSystems:passives,ValeEquipmentBases:bases,addEventListener(){}};
  if(!options.noGems) window.ValeGemSystems=gemModule;
  const ctx={window,document,localStorage,Phaser,Math:gameMath,Map,Set,Array,Object,Number,String,JSON,Date,console,
    setTimeout,clearTimeout,navigator:{clipboard:{writeText:async()=>{}}}};
  vm.runInNewContext(inline,ctx,{filename:'index.html:inline'});
  return {get,store,localStorage,flushTimers,window};
}

const exportSave = game => { game.get('#saveExport').click(); return JSON.parse(game.get('#saveJson').value); };
const importSave = (game, save) => { game.get('#saveJson').value = JSON.stringify(save); game.get('#saveImport').click(); };
const MON = hp => ({ x: 165, y: 112, hp, max: 10000, speed: 0, damage: 0, hit: 999, phase: 0, tough: false, flash: 0 });

function scenario(gemsArr, { swordOn = true, monsterHp = 10000, playerHp = 50, noGems = false, random = null } = {}) {
  const game = browser(null,{saves:true, noGems, ...(random ? { random } : {}) });
  const s = exportSave(game);
  s.gems = gemsArr.slice(); s.hp = playerHp; s.respawn = 0; s.attackTimer = 5; s.manualTimer = 0;
  s.world.player = { x: 165, y: 112 };
  s.world.monsters = [MON(monsterHp)];
  if (!swordOn) { const sw = s.gear.find(g => g.slotKey === 'sword'); sw.on = false; if (!s.inventory.includes(sw.id)) s.inventory.push(sw.id); }
  importSave(game, s);
  return game;
}
const fmtArea = v => v.toFixed(2).replace('.', ',') + '×';
const fmtRate = v => v.toFixed(1).replace('.', ',') + '/s';

test('gem-systems.js is loaded by the page and the three live points resolve through it', () => {
  assert.ok(html.indexOf('src="./gem-systems.js"') > html.indexOf('src="./equipment-bases.js"'));
  assert.ok(html.indexOf('src="./gem-systems.js"') < html.indexOf('class ValeScene'));
  assert.match(inline, /GEMS\.resolveSkill\(/);
  assert.match(inline, /resolveGems\(sword\)/);       // stats()
  assert.match(inline, /resolveGems\(s\.sword\)/);    // swing()
  assert.match(inline, /resolveGems\(false\)\.onKillHeal/); // worldOnKill()
});

test('stats() equivalence: all 32 gem combinations with the sword equipped', () => {
  for (let mask = 0; mask < 32; mask++) {
    const g = [0, 1, 2, 3, 4].map(i => !!(mask & (1 << i)));
    const game = scenario(g);
    const label = 'gems=' + g.map(Number).join('');
    // OLD formulas (level 1, default gear: base dmg 10 + 9 from gear = 19):
    assert.equal(String(game.get('#damage').textContent), String(Math.round(19 * (g[2] ? 1.4 : 1))), label + ' dmg');
    assert.equal(game.get('#area').textContent, fmtArea(g[0] ? 1.25 : 1), label + ' area');
    assert.equal(game.get('#atk').textContent, fmtRate(g[1] ? 1.3 : 1), label + ' rate');
  }
});

test('stats() equivalence: without the sword every gem effect stays gated off', () => {
  for (const g of [[true, true, true, true, true], [false, false, true, false, false], [true, false, false, false, false]]) {
    const game = scenario(g, { swordOn: false });
    const label = 'no-sword gems=' + g.map(Number).join('');
    assert.equal(String(game.get('#damage').textContent), '15', label + ' dmg (10 base + 5 non-sword gear, no x1.4)');
    assert.equal(game.get('#area').textContent, fmtArea(1), label + ' area');
    assert.equal(game.get('#atk').textContent, '—', label + ' rate hidden without sword');
  }
});

test('swing() equivalence: hits and per-hit factor from the old hardcoded formula', () => {
  for (const g2 of [false, true]) for (const g3 of [false, true]) {
    const g = [false, false, g2, g3, false];
    const game = scenario(g, { random: () => .9 }); // Fase 3: 0.9 acerta (chance 0.925 contra evasao 23 do vale) sem critar; 0.99 erraria sempre (teto 0.95)
    const dmg = Number(game.get('#damage').textContent);
    game.window.valePhaserHooks.pointer();
    const after = exportSave(game);
    // OLD formula: total = rolled.total * (gems[3] ? 0.65 : 1) * (gems[3] ? 2 : 1)
    // — the gem wiring (per-hit factor x hit count) is what this test pins.
    // rolled.total == stats dmg here (fixed random => no critical, no charges/curses).
    // Fase 3 adjustment: the swing now lands through applyHitToMonster, so the
    // monster's armor (vale, tough=false -> 10) mitigates the SAME input by the
    // engine formula value * (1 - armor/(armor + 10*value)); no rounding anymore.
    const input = dmg * (g3 ? .65 : 1) * (g3 ? 2 : 1);
    const expected = 10000 - input * (1 - 10 / (10 + 10 * input));
    assert.equal(after.world.monsters[0].hp, expected, 'gems[2]=' + g2 + ' gems[3]=' + g3);
  }
});

test('worldOnKill() equivalence: heal +3 only with gems[4], capped behavior unchanged', () => {
  for (const heal of [false, true]) {
    const game = scenario([false, false, false, false, heal], { monsterHp: 1, random: () => .9 }); // Fase 3: o swing precisa acertar (0.9 < 0.925) para o abate acontecer
    game.window.valePhaserHooks.pointer();
    for (let t = 0; t < 3; t++) game.window.valePhaserHooks.update(.05); // let simulate() filter the dead monster
    const after = exportSave(game);
    assert.equal(after.kills, 1);
    assert.equal(after.hp, heal ? 53 : 50, 'gems[4]=' + heal);
  }
});

test('fallback equivalence: module absent reproduces the exact same observable numbers', () => {
  const combos = [
    [true, true, true, true, true], [false, false, false, false, false],
    [true, false, false, false, false], [false, true, false, false, false],
    [false, false, true, false, false], [false, false, false, true, false],
    [false, false, false, false, true], [true, false, true, false, true]
  ];
  for (const g of combos) {
    const withModule = scenario(g);
    const without = scenario(g, { noGems: true });
    const label = 'fallback gems=' + g.map(Number).join('');
    for (const sel of ['#damage', '#area', '#atk']) assert.equal(without.get(sel).textContent, withModule.get(sel).textContent, label + ' ' + sel);
    withModule.window.valePhaserHooks.pointer();
    without.window.valePhaserHooks.pointer();
    assert.equal(exportSave(without).world.monsters[0].hp, exportSave(withModule).world.monsters[0].hp, label + ' swing');
  }
});
