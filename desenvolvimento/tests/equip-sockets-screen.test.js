'use strict';
// Equipamentos e Sockets screen (interface/equipamentos-sockets): the
// landscape overlay must CONSUME valeGemAPI (getItemSockets/getGemInventory/
// socketGem/unsocketGem) and ValeSocketSystems.canSocketGem — it duplicates
// no socket rule. Clicks on dynamically created children are simulated
// through the screen's own exposed hook functions (valeEquipSocketsUI
// .clickSocket/.clickGem/.selectItem), which are exactly the handlers the
// rendered buttons call; DOM structure is asserted on the fake-DOM children
// the render actually built.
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
  const get = sel => { if(!elements.has(sel)) elements.set(sel,new Element(sel)); return elements.get(sel); };
  const store = new Map(); const initial=seed instanceof Map?seed:(seed?Object.entries(seed):[]); for(const [k,v] of initial)store.set(k,v);
  const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{store.set(k,String(v))},removeItem:k=>store.delete(k)};
  const gameMath=Object.create(Math); gameMath.random=()=>.99;
  const timers=new Map();let timerId=0;const setTimeout=(fn)=>{const id=++timerId;timers.set(id,fn);return id};const clearTimeout=id=>timers.delete(id);
  const flushTimers=()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn()}};
  class Scene { constructor(){} }
  const Phaser={Scene,CANVAS:'CANVAS',Scale:{NONE:'NONE'},Game:class{constructor(){}}};
  const document={querySelector:get,querySelectorAll:()=>[],createElement:()=>new Element('created'),getElementById:get};
  const window={ValeCombatSystems:combat,ValeSummonSystems:summons,ValeAuraSystems:auras,ValePassiveSystems:passives,ValeEquipmentBases:bases,ValeGemSystems:gemModule,ValeCharacterClasses:classes,addEventListener(){}};
  if(!options.noGemItems) window.ValeGemItems=gemItems;
  if(!options.noSockets) window.ValeSocketSystems=socketSystems;
  const ctx={window,document,localStorage,Phaser,Math:gameMath,Map,Set,Array,Object,Number,String,JSON,Date,console,
    setTimeout,clearTimeout,navigator:{clipboard:{writeText:async()=>{}}}};
  vm.runInNewContext(inline,ctx,{filename:'index.html:inline'});
  return {get,store,localStorage,flushTimers,window};
}

const DEF_BY_COLOR = { red: 'ciclone', green: 'flecha-do-vendaval', blue: 'labareda-da-cratera' };
const socketButtons = game => game.get('#eqsSockets').children.filter(c => c.dataset && c.dataset.socketIndex !== undefined);

test('markup exists and the screen block consumes the gem API without duplicating rules', () => {
  for (const id of ['equipSockets', 'eqsOpen', 'eqsClose', 'eqsList', 'eqsItemName', 'eqsItemStats', 'eqsArt', 'eqsSockets', 'eqsBag', 'eqsNotice'])
    assert.ok(html.includes('id="' + id + '"'), 'markup has #' + id);
  const gearSection = html.slice(html.indexOf('<section id="gear"'), html.indexOf('<section id="inventory"'));
  assert.ok(gearSection.includes('id="eqsOpen"'), 'open button lives inside the Equip view');
  assert.ok(gearSection.includes('Sockets e gemas'), 'open button label');
  const block = inline.slice(inline.indexOf('// [equip-sockets]'), inline.indexOf('// [/equip-sockets]'));
  for (const call of ['getItemSockets(', 'getGemInventory()', 'socketGem(', 'unsocketGem(', 'canSocketGem('])
    assert.ok(block.includes(call), 'screen consumes ' + call);
  assert.ok(block.includes("['sword','offhand','head','body','legs','hands','feet']"), 'list is exactly the 7 socket-bearing slots, in order');
});

test('translateError maps every known API error to PT-BR and never leaks the raw message', () => {
  const ui = browser().window.valeEquipSocketsUI;
  const cases = [
    ['Gem color red does not fit green socket', 'Essa gema não cabe num socket dessa cor.'],
    ['Socket already occupied: 2', 'Este socket já está ocupado.'],
    ['Socket is empty: 0', 'Este socket está vazio.'],
    ['Gem not in inventory: gem-9', 'Essa gema não está na bolsa.'],
    ['Gem already socketed: gem-9', 'Essa gema já está encaixada em algum item.'],
    ['Unknown item id: base-99', 'Item ou gema não encontrados.'],
    ['Unknown gem instance id: gem-99', 'Item ou gema não encontrados.'],
    ['Socket index out of range: 9', 'Não foi possível fazer isso agora.'],
    ['something entirely unexpected', 'Não foi possível fazer isso agora.']
  ];
  for (const [raw, expected] of cases) {
    const got = ui.translateError(new TypeError(raw));
    assert.equal(got, expected, raw);
    assert.ok(!got.includes(raw) || expected === raw, 'raw message is never shown');
  }
});

test('connectorsFor links only neighbours inside the same group', () => {
  const ui = browser().window.valeEquipSocketsUI;
  const sockets = [0, 0, 1, 1, 1, 2].map((group, index) => ({ index, group }));
  assert.deepEqual([...ui.connectorsFor(sockets)], [true, false, true, true, false]);
  assert.deepEqual([...ui.connectorsFor([{ index: 0, group: 0 }])], [], 'a lone socket has no connector');
  assert.deepEqual([...ui.connectorsFor([])], []);
});

test('gemFits follows canSocketGem: white accepts everything, colours only their own', () => {
  const ui = browser().window.valeEquipSocketsUI;
  for (const color of ['red', 'green', 'blue'])
    assert.equal(ui.gemFits('white', { color }), true, 'white socket accepts ' + color);
  assert.equal(ui.gemFits('red', { color: 'red' }), true);
  assert.equal(ui.gemFits('green', { color: 'green' }), true);
  assert.equal(ui.gemFits('blue', { color: 'blue' }), true);
  assert.equal(ui.gemFits('red', { color: 'blue' }), false);
  assert.equal(ui.gemFits('green', { color: 'red' }), false);
  assert.equal(ui.gemFits('blue', { color: 'green' }), false);
  // and it is literally the module rule, not a reimplementation:
  assert.equal(ui.gemFits('red', { color: 'blue' }), socketSystems.canSocketGem('red', { color: 'blue' }));
});

test('open() lists the 7 slots in order and renders the base sword panel from getItemSockets', () => {
  const game = browser();
  const ui = game.window.valeEquipSocketsUI;
  assert.equal(game.get('#equipSockets').hidden, true, 'overlay starts closed');
  ui.open();
  assert.equal(game.get('#equipSockets').hidden, false, 'open() shows the overlay');
  const rows = game.get('#eqsList').children;
  assert.equal(rows.length, 7, 'exactly 7 list rows');
  assert.deepEqual(rows.map(r => r.dataset.slotKey), ['sword', 'offhand', 'head', 'body', 'legs', 'hands', 'feet']);
  assert.equal(rows[0].disabled, false, 'base sword (6 sockets) is selectable');
  assert.equal(rows[1].disabled, true, 'no offhand equipped in a fresh game: row not selectable');
  assert.ok(rows[1].children.some(c => c.textContent.includes('Vazio')), 'empty slot shows the slot name + Vazio');
  assert.equal(ui.getState().selectedSlotKey, 'sword', 'first socketed item is preselected');
  const snap = game.window.valeGemAPI.getItemSockets('base-0');
  assert.equal(snap.socketCount, 6, 'base sword snapshot has 6 sockets');
  assert.equal(game.get('#eqsItemName').textContent, 'Espada');
  assert.ok(game.get('#eqsItemStats').textContent.includes('6 sockets'), 'panel stats line reads the snapshot socket count');
  assert.equal(socketButtons(game).length, 6, 'one socket button per snapshot socket');
  assert.ok(game.get('#eqsArt').innerHTML.includes('<svg'), 'panel shows the item art');
  assert.equal(game.get('#eqsBag').children[0].textContent, 'Nenhuma gema na bolsa. Derrote monstros e chefes para encontrar gemas.', 'empty bag message');
  ui.close();
  assert.equal(game.get('#equipSockets').hidden, true, 'close() hides the overlay');
  game.get('#eqsOpen').click();
  assert.equal(game.get('#equipSockets').hidden, false, 'the Equip-view button opens the screen too');
});

test('socketing a bag gem through the screen lands in getItemSockets; tapping the socket unsockets it', () => {
  const game = browser();
  const ui = game.window.valeEquipSocketsUI;
  const api = game.window.valeGemAPI;
  ui.open();
  const snap = api.getItemSockets('base-0');
  const target = snap.sockets[0];
  const defId = DEF_BY_COLOR[target.color] || 'ciclone'; // white accepts any colour
  const gem = api.addGem(defId);
  assert.equal(api.getGemInventory().length, 1);
  ui.render();
  ui.clickGem(gem.uid); // no target socket yet
  assert.equal(ui.getState().notice, 'Toque num socket vazio para escolher onde encaixar.');
  assert.equal(api.getItemSockets('base-0').sockets[0].gem, null, 'nothing socketed without a target');
  ui.clickSocket(0);
  assert.equal(ui.getState().targetSocket, 0, 'empty socket becomes the target');
  ui.clickGem(gem.uid);
  const after = api.getItemSockets('base-0');
  assert.ok(after.sockets[0].gem, 'gem is socketed after the screen flow');
  assert.equal(after.sockets[0].gem.uid, gem.uid);
  assert.equal(after.sockets[0].gem.defId, defId);
  assert.equal(api.getGemInventory().length, 0, 'gem left the bag');
  assert.ok(ui.getState().notice.includes('encaixada'), 'success notice in PT-BR');
  assert.equal(ui.getState().targetSocket, null, 'target cleared after success');
  ui.clickSocket(0); // occupied socket: unsockets directly
  assert.equal(api.getItemSockets('base-0').sockets[0].gem, null, 'gem removed');
  assert.deepEqual(api.getGemInventory().map(g => g.uid), [gem.uid], 'gem returned to the bag');
});

test('an incompatible gem is dimmed by rule and tapping it only warns — the API is never called', () => {
  const game = browser();
  const ui = game.window.valeEquipSocketsUI;
  const api = game.window.valeGemAPI;
  ui.open();
  const snap = api.getItemSockets('base-0');
  const idx = snap.sockets.findIndex(s => s.color !== 'white');
  assert.ok(idx >= 0, 'deterministic RNG gives the base sword a coloured socket');
  const wrongColor = snap.sockets[idx].color === 'red' ? 'blue' : 'red';
  const gem = api.addGem(DEF_BY_COLOR[wrongColor]);
  ui.clickSocket(idx);
  assert.equal(ui.gemFits(snap.sockets[idx].color, gem), false, 'screen compatibility check rejects it');
  ui.render();
  const bagBtn = game.get('#eqsBag').children.find(c => c.dataset && c.dataset.gemUid === gem.uid);
  assert.ok(bagBtn.className.includes('eqs-dim'), 'incompatible gem is dimmed while a target is chosen');
  ui.clickGem(gem.uid);
  assert.equal(ui.getState().notice, 'Essa gema não cabe num socket dessa cor.');
  assert.equal(api.getItemSockets('base-0').sockets[idx].gem, null, 'socket stayed empty');
  assert.deepEqual(api.getGemInventory().map(g => g.uid), [gem.uid], 'gem stayed in the bag');
});

test('without the socket modules the screen degrades to the unavailable notice', () => {
  const game = browser(null, { noSockets: true, noGemItems: true });
  assert.equal(game.window.valeGemAPI, null, 'no gem API without the modules');
  const ui = game.window.valeEquipSocketsUI;
  ui.open();
  assert.equal(game.get('#equipSockets').hidden, false);
  assert.equal(game.get('#eqsItemName').textContent, 'Sistema de gemas indisponível');
  assert.equal(game.get('#eqsBag').children[0].textContent, 'Sistema de gemas indisponível');
});
