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

// Class plumbing suite (Fase 4, item B): the save gains an OPTIONAL classId.
// - No classId (every legacy save): behavior is byte-for-byte today's game —
//   base attributes 10/10/10, no classId key is ever written back.
// - Valid classId: base attributes come from ValeCharacterClasses (the same
//   defs createCombatant consumes: Bárbaro 16/8/6 -> evasion 16, mana 42,
//   shield 3 by the existing formulas) and feed stats().
// - window.valeCharacterAPI.newGameWithClass(classId) is the systems API the
//   Character/creation screens (Caio) will call later; unknown ids throw the
//   module's stable TypeError before any state changes.
// - Unknown classId in a save is rejected by validSave when the registry is
//   loaded, and ignored safely (legacy behavior) when it is not.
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
const LEGACY_DEFENSE = 'Força 10 · Destreza 10 · Inteligência 10 | Armadura 0 · Evasão 20 · Bloqueio 0%';

test('character-classes.js is loaded by the page before the game script', () => {
  assert.ok(html.indexOf('src="./character-classes.js"') > html.indexOf('src="./equipment-bases.js"'));
  assert.ok(html.indexOf('src="./character-classes.js"') < html.indexOf('class ValeScene'));
  assert.match(inline, /window\.valeCharacterAPI=\{newGameWithClass/);
});

test('legacy save without classId behaves exactly as today and never gains the key', () => {
  const game = browser(null,{saves:true});
  const s = exportSave(game);
  assert.ok(!('classId' in s), 'fresh export has no classId');
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), null);
  assert.ok(game.get('#defenseSummary').textContent.startsWith(LEGACY_DEFENSE));
  assert.equal(game.get('#manaText').textContent, '50 / 50');
  assert.equal(game.get('#shieldText').textContent, '5 / 5');
  // Play, autosave and reload: still no class, still 10/10/10.
  game.get('#arcaneButton').click();
  game.flushTimers();
  const stored = JSON.parse(game.store.get('valeCicloneSave'));
  assert.ok(!('classId' in stored), 'autosaved legacy save has no classId');
  const reloaded = browser({ valeCicloneSave: JSON.stringify(stored) },{saves:true});
  assert.ok(reloaded.get('#defenseSummary').textContent.startsWith(LEGACY_DEFENSE));
  assert.equal(reloaded.window.valeCharacterAPI.getCharacterClassId(), null);
});

test('save with classId barbaro feeds the class base attributes into the game', () => {
  const game = browser(null,{saves:true});
  const s = exportSave(game);
  s.classId = 'barbaro';
  importSave(game, s);
  assert.match(game.get('#saveStatus').textContent, /Save validado e importado/);
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), 'barbaro');
  // FOR 16 / DES 8 / INT 6 from the class def; derived by the existing formulas:
  // evasion 2*DES = 16, manaMax 30 + 2*INT = 42, shieldMax floor(INT*0.5) = 3 —
  // the same numbers ValeCharacterClasses.getDerivedStats('barbaro') reports.
  const derived = classes.getDerivedStats('barbaro', combat);
  assert.equal(derived.evasion, 16);
  assert.equal(derived.mana.max, 42);
  assert.equal(derived.energyShield.max, 3);
  assert.ok(game.get('#defenseSummary').textContent.startsWith('Força 16 · Destreza 8 · Inteligência 6 | Armadura 0 · Evasão 16 · Bloqueio 0%'));
  assert.equal(game.get('#manaText').textContent, '42 / 42');
  assert.equal(game.get('#shieldText').textContent, '3 / 3');
});

test('classId survives the export/import round-trip and a full reload', () => {
  const game = browser(null,{saves:true});
  const s = exportSave(game);
  s.classId = 'feiticeira';
  importSave(game, s);
  const rt = exportSave(game);
  assert.equal(rt.classId, 'feiticeira');
  const reloaded = browser({ valeCicloneSave: JSON.stringify(rt) },{saves:true});
  assert.equal(reloaded.window.valeCharacterAPI.getCharacterClassId(), 'feiticeira');
  // Feiticeira 6/8/16: manaMax 30 + 2*16 = 62; the saved current mana (50)
  // is preserved as-is — only the maximum comes from the class.
  assert.ok(reloaded.get('#defenseSummary').textContent.startsWith('Força 6 · Destreza 8 · Inteligência 16'));
  assert.equal(reloaded.get('#manaText').textContent, '50 / 62');
});

test('newGameWithClass creates a fresh level-1 state with the chosen class and persists it', () => {
  const game = browser(null,{saves:true});
  // Dirty the state first so the reset is observable.
  game.get('#arcaneButton').click();
  assert.equal(game.window.valeCharacterAPI.newGameWithClass('barbaro'), 'barbaro');
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), 'barbaro');
  assert.ok(game.get('#defenseSummary').textContent.startsWith('Força 16 · Destreza 8 · Inteligência 6'));
  assert.equal(game.get('#hptext').textContent, '138 / 138 PV');
  assert.equal(game.get('#manaText').textContent, '42 / 42');
  const s = exportSave(game);
  assert.equal(s.classId, 'barbaro');
  assert.equal(s.level, 1);
  assert.equal(s.kills, 0);
  assert.equal(s.gold, 0);
  const stored = JSON.parse(game.store.get('valeCicloneSave'));
  assert.equal(stored.classId, 'barbaro', 'new game is written to storage immediately');
});

test('newGameWithClass rejects an unknown class with the stable error and changes nothing', () => {
  const game = browser(null,{saves:true});
  game.window.valeCharacterAPI.newGameWithClass('andarilho');
  const before = exportSave(game);
  assert.throws(() => game.window.valeCharacterAPI.newGameWithClass('mago'),
    { name: 'TypeError', message: 'Unknown class id: mago' });
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), 'andarilho');
  assert.deepEqual(exportSave(game), before, 'state is untouched after the rejected call');
});

test('unknown classId in an imported save is refused and current progress is kept', () => {
  const game = browser(null,{saves:true});
  const s = exportSave(game);
  s.classId = 'mago';
  importSave(game, s);
  assert.match(game.get('#saveStatus').textContent, /Importação recusada: Classe do personagem inválida/);
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), null);
  assert.ok(game.get('#defenseSummary').textContent.startsWith(LEGACY_DEFENSE));
});

test('classId with a malformed type is refused by save validation', () => {
  const game = browser(null,{saves:true});
  const s = exportSave(game);
  s.classId = 42;
  importSave(game, s);
  assert.match(game.get('#saveStatus').textContent, /Importação recusada: Classe do personagem inválida/);
});

test('without the classes module, a classId save loads safely as a legacy character', () => {
  const donor = browser(null,{saves:true});
  const s = exportSave(donor);
  s.classId = 'barbaro';
  const game = browser({ valeCicloneSave: JSON.stringify(s) },{saves:true, noClasses: true });
  assert.equal(game.window.valeCharacterAPI.getCharacterClassId(), null);
  assert.ok(game.get('#defenseSummary').textContent.startsWith(LEGACY_DEFENSE),
    'attributes fall back to 10/10/10; the save is not broken');
  assert.throws(() => game.window.valeCharacterAPI.newGameWithClass('barbaro'),
    { name: 'TypeError', message: /ValeCharacterClasses is required/ });
});
