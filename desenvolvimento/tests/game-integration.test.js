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
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('class ValeScene'));
assert.ok(inline, 'game inline script exists');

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
  const get = sel => { if(options.strictDom && /^#[A-Za-z][\w-]*$/.test(sel) && !html.includes('id=\"'+sel.slice(1)+'\"')) return null; if(!elements.has(sel)) elements.set(sel,new Element(sel)); return elements.get(sel); };
  const store = new Map(); const initial=seed instanceof Map?seed:(seed?Object.entries(seed):[]); for(const [k,v] of initial instanceof Map?initial:initial)store.set(k,v);
  const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{if(options.failSet?.has(k))throw new Error('QuotaExceededError');store.set(k,options.corruptSet?.has(k)?String(v)+'!corrupt':String(v))},removeItem:k=>store.delete(k)};
  const gameMath=Object.create(Math); if(typeof options.random==='function') gameMath.random=options.random;
  const timers=new Map();let timerId=0;const setTimeout=(fn)=>{const id=++timerId;timers.set(id,fn);return id};const clearTimeout=id=>timers.delete(id);
  const flushTimers=()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn()}};
  class Scene { constructor(){} }
  const Phaser={Scene,CANVAS:'CANVAS',Scale:{NONE:'NONE'},Game:class{constructor(){}}};
  const document={querySelector:get,querySelectorAll:()=>[],createElement:()=>new Element('created'),getElementById:get};
  const window={SAVE_ENABLED:!!options.saves,ValeCombatSystems:options.noCombat?null:combat,ValeSummonSystems:options.noSummons?null:summons,ValeAuraSystems:options.noAuras?null:auras,ValePassiveSystems:passives,addEventListener(){}};
  const ctx={window,document,localStorage,Phaser,Math:gameMath,Map,Set,Array,Object,Number,String,JSON,Date,console,
    setTimeout,clearTimeout,navigator:{clipboard:{writeText:async()=>{}}}};
  vm.runInNewContext(inline,ctx,{filename:'index.html:inline'});
  return {get,store,localStorage,flushTimers,window,run:code=>vm.runInContext(code,ctx)};
}

test('combat module is loaded before the game and the fallback is defined',()=>{
  assert.ok(html.indexOf('src="./combat-systems.js"') < html.indexOf('class ValeScene'));
  assert.match(inline,/window\.ValeCombatSystems\|\|\{/);
});

function makeV1(){
  const first=browser(null,{saves:true});first.get('#saveExport').click();const modern=JSON.parse(first.get('#saveJson').value);
  const legacy={...modern,version:1};delete legacy.combat;delete legacy.passiveTree;
  for(const item of legacy.gear)for(const k of ['strength','dexterity','intelligence','armor','evasion','mana','energyShield','blockChance','fireRes','coldRes','lightningRes','chaosRes'])delete item[k];
  return {modern,legacy,raw:JSON.stringify(legacy)};
}

test('v1 load backs up exact bytes before v3 autosave and migrates without losing legacy data',()=>{
  const {legacy,raw}=makeV1(),loaded=browser({valeCicloneSave:raw},{saves:true});
  const backup=loaded.store.get('valeCicloneSave.v1Backup');
  assert.equal(backup,raw,'backup is byte-for-byte original before timer fires');
  assert.match(loaded.get('#saveStatus').textContent,/backup exato/);
  loaded.flushTimers();
  const migrated=JSON.parse(loaded.store.get('valeCicloneSave'));
  assert.equal(migrated.version,3);assert.deepEqual(migrated.combat,{mana:50,energyShield:5});assert.deepEqual(migrated.passiveTree,{version:1,allocatedIds:['origin'],unspentPoints:0,totalPoints:0});
  const projected={...migrated};delete projected.version;delete projected.combat;delete projected.passiveTree;
  const newGear=['strength','dexterity','intelligence','armor','evasion','mana','energyShield','blockChance','fireRes','coldRes','lightningRes','chaosRes'];
  projected.gear=projected.gear.map(g=>Object.fromEntries(Object.entries(g).filter(([k])=>!newGear.includes(k))));
  const expected={...legacy};delete expected.version;
  assert.deepEqual(projected,expected,'all v1 fields and values remain represented after migration');
  assert.equal(loaded.store.get('valeCicloneSave.v1Backup'),raw,'later autosaves never touch backup');
});

test('arcane attack spends mana, HUD updates, and v2 save reload preserves it',()=>{
  const first=browser(null,{saves:true});
  assert.equal(first.get('#arcaneButton').disabled,false);
  first.get('#arcaneButton').click();
  assert.match(first.get('#manaText').textContent,/38 \/ 50/);
  first.get('#saveExport').click();
  const saved=first.get('#saveJson').value;
  first.get('#saveJson').value=saved;
  first.get('#saveImport').click();
  const second=browser({valeCicloneSave:first.store.get('valeCicloneSave')},{saves:true});
  second.get('#saveExport').click();
  assert.equal(JSON.parse(second.get('#saveJson').value).combat.mana,38);
});

test('mobile viewport and combat HUD remain responsive',()=>{
  assert.match(html,/name="viewport" content="width=device-width,initial-scale=1"/);
  assert.match(html,/@media\(max-width:360px\)/);
  assert.match(html,/\.combat-hud\{display:grid;grid-template-columns:1fr 1fr/);
  assert.match(html,/touch-action:manipulation/);
  assert.match(html,/id="manaText"/);
  assert.match(html,/id="shieldText"/);
});

test('quota/storage failure keeps v1 intact, blocks autosave, and permits session play',()=>{
  const {raw}=makeV1(),loaded=browser({valeCicloneSave:raw},{saves:true,failSet:new Set(['valeCicloneSave.v1Backup'])});
  assert.equal(loaded.store.get('valeCicloneSave'),raw);
  assert.equal(loaded.store.has('valeCicloneSave.v1Backup'),false);
  assert.match(loaded.get('#saveStatus').textContent,/só nesta sessão.*backup exato.*autosave v3 bloqueado/);
  assert.equal(loaded.get('#arcaneButton').disabled,false,'game remains playable');
  loaded.get('#arcaneButton').click();
  loaded.get('#saveExport').click();loaded.get('#saveImport').click();
  assert.match(loaded.get('#saveStatus').textContent,/Importação local bloqueada/);
  loaded.flushTimers();
  assert.equal(loaded.store.get('valeCicloneSave'),raw,'no timer or action overwrites original v1');
});

test('a backup write that cannot be read back exactly blocks migration autosave',()=>{
  const {raw}=makeV1(),loaded=browser({valeCicloneSave:raw},{saves:true,corruptSet:new Set(['valeCicloneSave.v1Backup'])});
  assert.notEqual(loaded.store.get('valeCicloneSave.v1Backup'),raw);
  assert.match(loaded.get('#saveStatus').textContent,/autosave v3 bloqueado/);
  loaded.flushTimers();assert.equal(loaded.store.get('valeCicloneSave'),raw);
});

test('matching preexisting backup is reused; future writes never replace it',()=>{
  const {raw}=makeV1(),loaded=browser({valeCicloneSave:raw,'valeCicloneSave.v1Backup':raw},{saves:true});
  assert.match(loaded.get('#saveStatus').textContent,/backup exato/);
  loaded.flushTimers();assert.equal(JSON.parse(loaded.store.get('valeCicloneSave')).version,3);
  assert.equal(loaded.store.get('valeCicloneSave.v1Backup'),raw);
});

test('different preexisting backup is never overwritten and v1 remains untouched',()=>{
  const {raw}=makeV1(),prior='existing-backup-must-survive',loaded=browser({valeCicloneSave:raw,'valeCicloneSave.v1Backup':prior},{saves:true});
  assert.match(loaded.get('#saveStatus').textContent,/autosave v3 bloqueado/);
  assert.equal(loaded.get('#arcaneButton').disabled,false);
  loaded.flushTimers();assert.equal(loaded.store.get('valeCicloneSave'),raw);
  assert.equal(loaded.store.get('valeCicloneSave.v1Backup'),prior);
});

test('corrupted v1 is preserved and rejected without creating or overwriting backup',()=>{
  const corrupt='{"version":1,"level":';
  const loaded=browser({valeCicloneSave:corrupt,'valeCicloneSave.v1Backup':'older-backup'},{saves:true});
  assert.match(loaded.get('#saveStatus').textContent,/Não foi possível ler o save/);
  loaded.flushTimers();assert.equal(loaded.store.get('valeCicloneSave'),corrupt);
  assert.equal(loaded.store.get('valeCicloneSave.v1Backup'),'older-backup');
});

test('structurally invalid save is retained and never backed up as a valid v1 migration',()=>{
  const invalid=JSON.stringify({version:1,level:1}),loaded=browser({valeCicloneSave:invalid},{saves:true});
  assert.match(loaded.get('#saveStatus').textContent,/inválido\/incompatível preservado/);
  loaded.flushTimers();assert.equal(loaded.store.get('valeCicloneSave'),invalid);
  assert.equal(loaded.store.has('valeCicloneSave.v1Backup'),false);
});


test('summon/aura modules load before game and controls expose all requested abilities',()=>{
  for(const file of ['combat-systems.js','summon-systems.js','aura-systems.js']) assert.ok(html.indexOf('src="./'+file+'"') < html.indexOf('class ValeScene'));
  const game=browser();
  for(const id of ['#summonMinion','#summonTotem','#placeTrap','#placeMine','#auraToggle','#curseButton']) assert.equal(game.get(id).disabled,false,id+' should be enabled');
  assert.equal(game.get('#chargeBurst').disabled,true,'charge attack awaits a combat-earned charge');
  assert.match(game.get('#abilityWarning').textContent,/reiniciam ao recarregar/i);
});

test('aura reservation and spell costs use spendable mana; missing dependency fails closed without breaking save',()=>{
  const game=browser(null,{saves:true});
  game.get('#auraToggle').click();
  assert.match(game.get('#auraToggle').textContent,/Desativar aura/);
  assert.match(game.get('#manaText').textContent,/47 \/ 50/,'activation spends the declared 3 mana');
  game.get('#summonMinion').click();
  assert.match(game.get('#manaText').textContent,/37 \/ 50/,'minion costs 10 mana');
  game.get('#saveExport').click(); const saved=JSON.parse(game.get('#saveJson').value);
  assert.equal(saved.version,3); assert.deepEqual(Object.keys(saved).sort(),['version','level','xp','hp','gold','kills','respawn','attackTimer','manualTimer','gems','combat','passiveTree','gear','inventory','selectedSlot','selectedBagId','nextItemId','bagPage','progression','world'].sort());
  assert.ok(saved.world.monsters.every(m=>!('runtimeId' in m)),'runtime target IDs are not persisted');
  for(const options of [{noSummons:true},{noAuras:true},{noCombat:true}]){
    const broken=browser(null,{...options,saves:true});
    assert.equal(broken.get('#summonMinion').disabled,true);
    assert.match(broken.get('#abilityWarning').textContent,/indisponíveis/);
    broken.get('#saveExport').click(); assert.equal(JSON.parse(broken.get('#saveJson').value).version,3);
  }
});

test('curse application, summon tick damage through world kill pipeline, and entity removal work',()=>{
  const game=browser();
  // A curse is selected on the nearest live monster, costs 8 mana and is surfaced as status.
  game.get('#curseButton').click();
  assert.match(game.get('#feedback').textContent,/Fragilidade aplicada/);
  assert.match(game.get('#manaText').textContent,/42 \/ 50/);
  // Validate the same summon event contract used by the game's adapter: stable target id -> real world damage -> kill.
  let state=summons.createState();
  const made=summons.summon(state,'trap',{id:'test-trap',x:0,y:0,damage:{physical:100},duration:10,radius:10}); state=made.state;
  const tick=summons.tick(state,.05,[{id:'mob-1',x:1,y:1,hp:10}]);
  assert.ok(tick.events.some(e=>e.type==='damage'&&e.targetId==='mob-1'));
  assert.ok(tick.events.some(e=>e.type==='triggered'));
  assert.equal(tick.state.entities.length,0,'triggered trap is discarded');
  let charges=combat.createCombatant(); charges=combat.addCharge(charges,'power',1);
  assert.equal(combat.chargeBonuses(charges).criticalChance,.1);
  assert.equal(combat.consumeCharge(charges,'power',1).charges.power,0);
});


test('placed trap damages a live world monster, grants kill/drop and charges, then charge attack spends a charge',()=>{
  const game=browser(null,{saves:true}); game.get('#saveExport').click(); const save=JSON.parse(game.get('#saveJson').value);
  // Scenario determinism (assertions below are unchanged):
  // - Monster 1 is a 1000 HP tank seeded on the player's tile, next to the trap victim. The charge
  //   burst always picks the nearest living monster, so it now always wounds the tank and never
  //   kills it; a burst kill would refund the spent charge via worldOnKill and randomly re-enable
  //   the button (the old intermittent failure, ~5%: a low-HP world respawn could wander closer
  //   than the seeded monsters and die to the burst).
  // - One extra far-away monster keeps 5 monsters alive after the trap kill, so simulate() never
  //   rolls its replacement spawn during the single update below; a fresh spawn (35/56 HP) would
  //   otherwise sometimes offset the burst damage in the living-HP comparison at the end.
  save.world.monsters=save.world.monsters.map((m,i)=>i===0?{...m,x:165,y:112,hp:.1}:i===1?{...m,x:165,y:112,hp:1000,max:1000}:{...m,x:250,y:120,hp:1000,max:1000});
  save.world.monsters.push({...save.world.monsters[save.world.monsters.length-1]});
  game.get('#saveJson').value=JSON.stringify(save);game.get('#saveImport').click();
  const before=JSON.parse(game.get('#saveJson').value||'{}');
  game.get('#placeTrap').click(); assert.match(game.get('#manaText').textContent,/44 \/ 50/);
  game.window.valePhaserHooks.update(.05);
  assert.match(game.get('#kills').textContent,/1 abate/,'summon damage invokes normal world kill pipeline');
  assert.equal(game.get('#chargeBurst').disabled,false,'kill grants a usable charge');
  const livingBefore=JSON.parse(game.get('#saveJson').value).world.monsters.filter(m=>m.hp>0).reduce((n,m)=>n+m.hp,0);
  game.get('#chargeBurst').click(); assert.equal(game.get('#chargeBurst').disabled,true,'burst consumes one power charge');
  assert.match(game.get('#manaText').textContent,/38 \/ 50/,'charge discharge pays 6 mana');
  game.get('#saveExport').click();const after=JSON.parse(game.get('#saveJson').value);
  const livingAfter=after.world.monsters.filter(m=>m.hp>0).reduce((n,m)=>n+m.hp,0);assert.ok(livingAfter<livingBefore,'charge discharge deals real damage to a live monster');
  assert.equal(after.version,3);assert.equal(after.world.monsters.some(m=>Object.hasOwn(m,'runtimeId')),false);
  assert.ok(after.gear.length>=before.gear.length,'normal kill/drop flow remains connected');
});


test('four summon types charge mana, attack through combat adapter, and traps/mines are discarded after triggering',()=>{
  const game=browser(null,{saves:true});
  game.get('#saveExport').click();const save=JSON.parse(game.get('#saveJson').value);
  save.world.player={x:165,y:112};
  save.world.monsters=save.world.monsters.map((m,i)=>i===0?{...m,x:165,y:112,hp:10000,max:10000}:{...m,x:310,y:200,hp:10000,max:10000});
  game.get('#saveJson').value=JSON.stringify(save);game.get('#saveImport').click();
  for(const id of ['#summonMinion','#summonTotem','#placeTrap','#placeMine'])game.get(id).click();
  assert.match(game.get('#manaText').textContent,/14 \/ 50/,'all four abilities pay their displayed costs');
  assert.match(game.get('#abilityState').textContent,/minion 1 \/ totem 1 \/ trap 1 \/ mine 1/);
  for(let i=0;i<22;i++)game.window.valePhaserHooks.update(.05);
  game.get('#saveExport').click();const after=JSON.parse(game.get('#saveJson').value);
  assert.ok(after.world.monsters[0].hp<10000,'minion, totem, trap, and mine event damage reaches world monsters');
  assert.equal(after.version,3);
  assert.ok(after.world.monsters.every(m=>!Object.hasOwn(m,'runtimeId')),'runtime IDs remain excluded from save');
  assert.match(game.get('#abilityState').textContent,/trap 0 \/ mine 0/,'single-use trap and mine are removed after trigger');
});


test('aura modifiers and curse change real combat damage; v3 reload resets transient abilities without changing schema',()=>{
  const game=browser(null,{saves:true,random:()=>.9}); // Fase 3: 0.99 >= teto de acerto (0.95) faria todo swing errar; 0.9 acerta o monstro do vale (chance 0.93) sem critar
  game.get('#saveExport').click();const save=JSON.parse(game.get('#saveJson').value);
  save.attackTimer=5;save.world.player={x:165,y:112};
  save.world.monsters=save.world.monsters.map((m,i)=>i===0?{...m,x:165,y:112,hp:10000,max:10000,hit:1.5}:{...m,x:310,y:200,hp:10000,max:10000});
  game.get('#saveJson').value=JSON.stringify(save);game.get('#saveImport').click();
  const beforeDamage=Number(game.get('#damage').textContent);
  game.get('#auraToggle').click();
  const auraDamage=Number(game.get('#damage').textContent);
  assert.ok(auraDamage>beforeDamage,'active aura modifies displayed and used physical damage');
  game.get('#hit').click();game.get('#saveExport').click();const first=JSON.parse(game.get('#saveJson').value);
  const firstTarget=first.world.monsters[0].hp;
  game.get('#curseButton').click();
  for(let i=0;i<11;i++)game.window.valePhaserHooks.update(.05);
  game.get('#hit').click();game.get('#saveExport').click();const second=JSON.parse(game.get('#saveJson').value);
  assert.ok(firstTarget-second.world.monsters[0].hp>beforeDamage,'curse increases actual damage received by selected target');
  assert.equal(second.version,3);assert.equal(second.gear.length,save.gear.length);assert.equal(second.inventory.length,save.inventory.length);
  const reloaded=browser({valeCicloneSave:JSON.stringify(second)},{saves:true});
  assert.match(reloaded.get('#abilityState').textContent,/aura inativa/);
  assert.match(reloaded.get('#abilityState').textContent,/minion 0 \/ totem 0 \/ trap 0 \/ mine 0/);
  assert.match(reloaded.get('#abilityState').textContent,/cargas P\/F\/R 0\/0\/0/);
  reloaded.get('#saveExport').click();const roundTrip=JSON.parse(reloaded.get('#saveJson').value);
  assert.deepEqual(Object.keys(roundTrip).sort(),Object.keys(second).sort());
  assert.deepEqual(roundTrip.gear,second.gear);assert.deepEqual(roundTrip.inventory,second.inventory);
});


test('earned charges modify real player damage through combat API',()=>{
  // Fase 3: random 0.9 neste teste (0.99 erraria todo ataque: teto de acerto 0.95)
  const setup=browser(null,{saves:true,random:()=>.9});setup.get('#saveExport').click();const template=JSON.parse(setup.get('#saveJson').value);
  template.attackTimer=5;template.world.player={x:165,y:112};
  template.world.monsters=template.world.monsters.map((m,i)=>i===0?{...m,x:165,y:112,hp:10000,max:10000}:{...m,x:310,y:200,hp:10000,max:10000});
  const plain=browser(null,{saves:true,random:()=>.9});plain.get('#saveJson').value=JSON.stringify(template);plain.get('#saveImport').click();
  plain.get('#hit').click();plain.get('#saveExport').click();const plainDamage=10000-JSON.parse(plain.get('#saveJson').value).world.monsters[0].hp;
  const charged=browser(null,{saves:true,random:()=>.9});const seeded={...template,world:{...template.world,monsters:template.world.monsters.map((m,i)=>i===0?{...m,hp:.1,max:10000}:{...m,x:165,y:112})}};
  charged.get('#saveJson').value=JSON.stringify(seeded);charged.get('#saveImport').click();charged.get('#placeTrap').click();charged.window.valePhaserHooks.update(.05);
  assert.match(charged.get('#abilityState').textContent,/cargas P\/F\/R 1\/1\/1/,'the ordinary world kill grants combat charges');
  charged.get('#saveExport').click();const afterTrap=JSON.parse(charged.get('#saveJson').value);const target=afterTrap.world.monsters.find(m=>m.hp>0&&m.x===165&&m.y===112);assert.ok(target,'a live target remains in melee range');const targetBefore=target.hp;
  charged.get('#hit').click();charged.get('#saveExport').click();const afterHit=JSON.parse(charged.get('#saveJson').value);const targetAfter=afterHit.world.monsters.find(m=>m.hp>0&&m.x===165&&m.y===112);
  assert.ok(targetAfter&&targetBefore-targetAfter.hp>plainDamage,'frenzy/power charges increase damage in the game attack path');
});

test('same-session v2 import clears transient aura, summons, curse, and charges while preserving persistent inventory',()=>{
  const game=browser(null,{saves:true,random:()=>.99});game.get('#saveExport').click();const save=JSON.parse(game.get('#saveJson').value);
  save.world.player={x:165,y:112};save.world.monsters=save.world.monsters.map((m,i)=>i===0?{...m,x:165,y:112,hp:.1,max:10000}:{...m,x:310,y:200,hp:10000,max:10000});
  game.get('#saveJson').value=JSON.stringify(save);game.get('#saveImport').click();game.get('#auraToggle').click();game.get('#summonMinion').click();game.get('#curseButton').click();game.get('#placeTrap').click();game.window.valePhaserHooks.update(.05);
  assert.match(game.get('#abilityState').textContent,/aura ativa/);assert.match(game.get('#abilityState').textContent,/cargas P\/F\/R 1\/1\/1/);
  game.get('#saveExport').click();const exported=JSON.parse(game.get('#saveJson').value);game.get('#saveJson').value=JSON.stringify(exported);game.get('#saveImport').click();
  assert.match(game.get('#abilityState').textContent,/aura inativa/);assert.match(game.get('#abilityState').textContent,/minion 0 \/ totem 0 \/ trap 0 \/ mine 0/);assert.match(game.get('#abilityState').textContent,/maldições 0/);assert.match(game.get('#abilityState').textContent,/cargas P\/F\/R 0\/0\/0/);
  game.get('#saveExport').click();const roundTrip=JSON.parse(game.get('#saveJson').value);assert.deepEqual(Object.keys(roundTrip).sort(),Object.keys(save).sort());assert.deepEqual(roundTrip.gear,exported.gear);assert.deepEqual(roundTrip.inventory,exported.inventory);
});


test('curse reduces damage dealt by the cursed monster',()=>{
  const incomingDamage=cursed=>{
    // Fase 3: precisao x evasao — 0.9 < 0.913 (acerto do monstro) e >= 0.05 (sem critico)
    const game=browser(null,{saves:true,random:()=>.9});game.get('#saveExport').click();const save=JSON.parse(game.get('#saveJson').value);
    save.attackTimer=5;save.world.player={x:165,y:112};save.world.monsters=save.world.monsters.map((m,i)=>i===0?{...m,x:165,y:112,hp:10000,max:10000,damage:10,hit:.01}:{...m,x:310,y:200,hp:10000,max:10000,hit:5});
    game.get('#saveJson').value=JSON.stringify(save);game.get('#saveImport').click();if(cursed)game.get('#curseButton').click();
    const total=()=>parseInt(game.get('#hptext').textContent,10)+parseInt(game.get('#shieldText').textContent,10);const before=total();game.window.valePhaserHooks.update(.05);return before-total();
  };
  assert.equal(incomingDamage(false),10,'uncursed attack deals 10 total damage through life and shield');
  assert.equal(incomingDamage(true),8,'Fragilidade lowers monster damage to 80%');
});


test('v2 local migration backs up exact bytes and preserves combat bonuses and inventory',()=>{
  const first=browser(null,{saves:true});first.get('#saveExport').click();const save=JSON.parse(first.get('#saveJson').value);
  const attrs={strength:3,dexterity:4,intelligence:5,armor:6,evasion:7,mana:8,energyShield:9,blockChance:0.1,fireRes:0.11,coldRes:0.12,lightningRes:0.13,chaosRes:0.14};
  Object.assign(save.gear[0],attrs);save.version=2;delete save.passiveTree;const raw=JSON.stringify(save);
  const reloaded=browser({valeCicloneSave:raw},{saves:true});
  reloaded.get('#saveExport').click();const actual=JSON.parse(reloaded.get('#saveJson').value);
  for(const [key,val] of Object.entries(attrs))assert.equal(actual.gear[0][key],val,key);
  assert.deepEqual(actual.inventory,save.inventory);assert.equal(actual.version,3);assert.deepEqual(actual.passiveTree,{version:1,allocatedIds:['origin'],unspentPoints:0,totalPoints:0});assert.equal(reloaded.store.get('valeCicloneSave.v2Backup'),raw);const restart=browser(reloaded.store,{saves:true});restart.get('#saveExport').click();const roundTrip=JSON.parse(restart.get('#saveJson').value);assert.deepEqual(roundTrip.gear,actual.gear);assert.deepEqual(roundTrip.inventory,actual.inventory);
});


test('demonstration tree allocates connected nodes, rejects disconnected nodes, respecs safely, and survives restart',()=>{
  const initial=browser(null,{saves:true});initial.get('#saveExport').click();const save=JSON.parse(initial.get('#saveJson').value);
  save.progression.points=2;save.passiveTree={version:1,allocatedIds:['origin'],unspentPoints:2,totalPoints:2};
  initial.get('#saveJson').value=JSON.stringify(save);initial.get('#saveImport').click();
  // [interface/arvore-passiva] The button grid is gone: clicks go through
  // the tree screen's hook (valeTreeUI.toggleNode), the same handler the
  // screen's Alocar/Remover buttons call.
  const node=(id)=>({click:()=>initial.window.valeTreeUI.toggleNode(id)});
  assert.ok(initial.window.valeTreeUI.displayName('vigor').includes('Vigor'),'nodes have human-readable labels, not undefined IDs');
  const hpmax=()=>Number(initial.get('#hptext').textContent.split('/')[1].replace(/[^0-9]/g,''));
  const baseline=hpmax();
  node('bonded-companions').click();
  assert.match(initial.get('#passiveStatus').textContent,/conectado/i);
  assert.equal(hpmax(),baseline,'rejected allocation does not change effects');
  node('vigor').click();
  assert.equal(hpmax(),baseline+12,'allocated life modifier changes real player max life');
  assert.equal(Number(initial.get('#passivePoints').textContent.match(/\d+/)[0]),1,'tree allocation consumes the shared progression point');
  node('arcane-reserve').click();
  assert.equal(Number(initial.get('#manaText').textContent.split('/')[1].trim()),58,'mana modifier changes live combat resource maximum');
  node('vigor').click();
  assert.match(initial.get('#passiveStatus').textContent,/desconect/i,'a node supporting an allocated child cannot be removed');
  assert.equal(hpmax(),baseline+12);
  node('arcane-reserve').click();node('vigor').click();
  assert.equal(hpmax(),baseline,'valid respec removes the real modifier');
  assert.equal(Number(initial.get('#passivePoints').textContent.match(/\d+/)[0]),2,'respec refunds both points');
  initial.flushTimers();
  const persisted=JSON.parse(initial.store.get('valeCicloneSave'));
  assert.equal(persisted.version,3);assert.deepEqual(persisted.passiveTree.allocatedIds,['origin']);assert.equal(persisted.passiveTree.unspentPoints,2);assert.equal(persisted.progression.points,2);
  const restarted=browser(initial.store,{saves:true});restarted.get('#saveExport').click();const loaded=JSON.parse(restarted.get('#saveJson').value);
  assert.deepEqual(loaded.passiveTree.allocatedIds,['origin']);assert.equal(loaded.progression.points,2);assert.equal(Number(restarted.get('#hptext').textContent.split('/')[1].replace(/[^0-9]/g,'')),baseline,'reload does not duplicate or retain removed passive bonuses');
});

test('legacy v1 import keeps exact source backup and converts available points without duplicating legacy investments',()=>{
  const {legacy}=makeV1();legacy.progression.points=2;legacy.progression.nodes.vitality=1;
  const raw='  '+JSON.stringify(legacy)+'  ';const game=browser(null,{saves:true});game.get('#saveJson').value=raw;game.get('#saveImport').click();
  assert.equal(game.store.get('valeCicloneSave.v1Backup'),raw,'import backup preserves the input bytes exactly');
  const converted=JSON.parse(game.store.get('valeCicloneSave'));assert.equal(converted.version,3);assert.equal(converted.progression.points,2);assert.equal(converted.progression.nodes.vitality,1);
  assert.equal(converted.passiveTree.unspentPoints,2);assert.equal(converted.passiveTree.totalPoints,2);assert.deepEqual(converted.passiveTree.allocatedIds,['origin']);
  const restart=browser(game.store,{saves:true});restart.get('#saveExport').click();const after=JSON.parse(restart.get('#saveJson').value);
  assert.equal(after.progression.nodes.vitality,1);assert.equal(after.progression.points,2);assert.equal(after.passiveTree.unspentPoints,2);assert.deepEqual(after.passiveTree.allocatedIds,['origin']);
});

test('legacy import refuses to overwrite mismatched backup or current save',()=>{
  const {legacy}=makeV1();const raw=JSON.stringify(legacy);const oldLocal=JSON.stringify({sentinel:'do not replace'});
  const game=browser({'valeCicloneSave':oldLocal,'valeCicloneSave.v1Backup':'different protected bytes'},{saves:true});
  game.get('#saveJson').value=raw;game.get('#saveImport').click();
  assert.equal(game.store.get('valeCicloneSave.v1Backup'),'different protected bytes');assert.equal(game.store.get('valeCicloneSave'),oldLocal);
  assert.match(game.get('#saveStatus').textContent,/backup legado exato não confirmado/);
});


test('v2 import preserves exact source bytes before writing schema v3',()=>{
  const game=browser(null,{saves:true});game.get('#saveExport').click();const v2=JSON.parse(game.get('#saveJson').value);
  v2.version=2;delete v2.passiveTree;v2.progression.points=1;
  const raw='\n'+JSON.stringify(v2)+'\n';game.get('#saveJson').value=raw;game.get('#saveImport').click();
  assert.equal(game.store.get('valeCicloneSave.v2Backup'),raw);
  const saved=JSON.parse(game.store.get('valeCicloneSave'));assert.equal(saved.version,3);assert.equal(saved.progression.points,1);
  assert.deepEqual(saved.passiveTree.allocatedIds,['origin']);assert.equal(saved.passiveTree.unspentPoints,1);
  const restarted=browser(game.store,{saves:true});restarted.get('#saveExport').click();const roundTrip=JSON.parse(restarted.get('#saveJson').value);
  assert.equal(roundTrip.progression.points,1);assert.equal(roundTrip.passiveTree.unspentPoints,1);
});


test('boot tolerates real absent legacy-node elements without fabricating them',()=>{
  const game=browser(null,{strictDom:true});
  assert.equal(game.get('#nodePower'),null);assert.equal(game.get('#nodeVitality'),null);assert.equal(game.get('#nodeHaste'),null);
  assert.equal(game.get('#passiveTree').children.length>0,true,'existing demo tree renders during boot');
});

test('legacy rank purchase is blocked; new-node purchase and save/reload spend one shared point once',()=>{
  const {legacy}=makeV1();legacy.progression.points=1;legacy.progression.nodes.power=1;
  const game=browser(null,{saves:true,strictDom:true});game.get('#saveJson').value=JSON.stringify(legacy);game.get('#saveImport').click();
  const before=JSON.parse(game.store.get('valeCicloneSave'));
  assert.equal(before.progression.points,1);assert.equal(before.passiveTree.unspentPoints,1);
  assert.doesNotMatch(inline,/function\s+buyNode\s*\(/,'retired legacy purchase function is not callable');assert.doesNotMatch(inline,/['"]#node(?:Power|Vitality|Haste)['"]\)\.onclick/,'no absent legacy controls have handlers');
  const afterAttempt=JSON.parse(game.store.get('valeCicloneSave'));assert.equal(afterAttempt.progression.points,1);assert.equal(afterAttempt.passiveTree.unspentPoints,1);
  assert.ok(game.window.valeTreeUI,'tree screen hook is exposed');game.window.valeTreeUI.toggleNode('vigor');game.flushTimers();
  const bought=JSON.parse(game.store.get('valeCicloneSave'));assert.equal(bought.progression.points,0);assert.equal(bought.passiveTree.unspentPoints,0);assert.ok(bought.passiveTree.allocatedIds.includes('vigor'));
  const reload=browser(game.store,{saves:true,strictDom:true});reload.get('#saveExport').click();const saved=JSON.parse(reload.get('#saveJson').value);
  assert.equal(saved.progression.nodes.power,1,'legacy rank/buff survives unchanged');assert.equal(saved.progression.points,0);assert.equal(saved.passiveTree.unspentPoints,0);assert.ok(saved.passiveTree.allocatedIds.includes('vigor'));
});
