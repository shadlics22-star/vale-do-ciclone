'use strict';

// Tela da Árvore Passiva (interface/arvore-passiva): the pure view module
// behind the screen. It classifies nodes by the Etapa B id convention,
// derives a deterministic radial layout from the graph structure (BFS depth
// × ring; angle by class-sector wedge), turns ids into PT-BR display names
// and formats modifiers as PT-BR effect lines with a gain/loss mark. It
// holds no state and no passive rules — those stay in passive-systems.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const passive = require('../passive-systems.js');
const view = require('../passive-tree-view.js');

const tree = passive.createClassTree();
const byId = new Map(tree.nodes.map(n => [n.id, n]));

test('classifyNode follows the Etapa B convention and reproduces the DEVLOG counts', () => {
  const counts = {};
  for (const node of tree.nodes) {
    const kind = view.classifyNode(tree, node);
    counts[kind] = (counts[kind] || 0) + 1;
  }
  // Etapa 3 Parte A supersession: the dataset's kinds ride the same id
  // conventions (viagem- travel, marco- keystones, -maior- notables);
  // mastery and jewel positions classify as small in this view (the new
  // screen is Parte B). Sector nodes now live only in the demo tree.
  // Etapa 3 Parte E supersession: +360 authored cluster passives (294
  // smalls + 66 notables in rings off the external jewel sockets) ride
  // the same classification; mastery and jewel positions still classify
  // as small in this view.
  // Etapa 3 Parte F supersession: +71 authored heart nodes (60 smalls +
  // 10 notables + 1 keystone marco) in the filled center ride the same
  // classification.
  // Etapa 3 Parte H supersession: the same 71 heart nodes come out
  // (owner's decision, 31/12/2026) — small 2006 -> 1946, notable
  // 559 -> 549, keystone 50 -> 49; the classification rules are
  // unchanged.
  assert.deepEqual(counts, { hub: 1, start: 7, travel: 196, keystone: 49, notable: 549, small: 1946 });
  assert.equal(view.classifyNode(tree, byId.get('hub')), 'hub');
  assert.equal(view.classifyNode(tree, byId.get('start-errante')), 'start');
  assert.equal(view.classifyNode(tree, byId.get('viagem-passo-1')), 'travel');
  assert.equal(view.classifyNode(tree, byId.get('marco-coracao-da-cratera')), 'keystone');
  assert.equal(view.classifyNode(tree, byId.get('passo-maior-1')), 'notable');
  assert.equal(view.classifyNode(tree, byId.get('penumbra-ardente-1')), 'small');
  const demo = passive.createDemoTree();
  const demoById = new Map(demo.nodes.map(n => [n.id, n]));
  assert.equal(view.classifyNode(demo, demoById.get('vigor')), 'sector');
});

test('layoutPositions covers all 2,748 nodes with finite coordinates, hub at the origin', () => {
  const layout = view.layoutPositions(tree);
  assert.equal(Object.keys(layout).length, 2748);
  for (const node of tree.nodes) {
    const p = layout[node.id];
    assert.ok(p, 'position for ' + node.id);
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), 'finite position for ' + node.id);
  }
  assert.deepEqual({ x: layout.hub.x, y: layout.hub.y }, { x: 0, y: 0 });
  assert.equal(layout.hub.depth, 0);
});

test('layoutPositions is deterministic: same tree in, same positions out', () => {
  assert.deepEqual(view.layoutPositions(tree), view.layoutPositions(tree));
  assert.deepEqual(view.layoutPositions(passive.createClassTree()), view.layoutPositions(tree));
});

test('layoutPositions puts the seven starts on the depth-1 ring and sectors in their directions', () => {
  const layout = view.layoutPositions(tree);
  for (const node of tree.nodes.filter(n => n.startFor)) {
    const p = layout[node.id];
    assert.equal(p.depth, 1, node.id + ' at depth 1');
    assert.ok(Math.abs(Math.hypot(p.x, p.y) - view.RING) < 0.02, node.id + ' on the first ring');
    assert.equal(p.sector, node.startFor, node.id + ' belongs to its own sector');
  }
  const centroid = sector => {
    const pts = tree.nodes.filter(n => layout[n.id].sector === sector).map(n => layout[n.id]);
    return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
  };
  assert.ok(centroid('barbaro').x < 0, 'Bárbaro sector sits west');
  assert.ok(centroid('feiticeira').y < 0, 'Feiticeira sector sits north');
  assert.ok(centroid('andarilho').x > 0, 'Andarilho sector sits east');
  assert.ok(centroid('espadachim').y > 0, 'Espadachim sector sits south');
  assert.ok(centroid('paladino').x < 0 && centroid('paladino').y < 0, 'Paladino sector sits northwest');
  assert.ok(centroid('necromante').x > 0 && centroid('necromante').y < 0, 'Necromante sector sits northeast');
});

test('layoutPositions also lays out the demo tree (no class starts)', () => {
  const demo = passive.createDemoTree();
  const layout = view.layoutPositions(demo);
  assert.equal(Object.keys(layout).length, 6);
  assert.deepEqual({ x: layout.origin.x, y: layout.origin.y }, { x: 0, y: 0 });
  for (const node of demo.nodes) assert.ok(Number.isFinite(layout[node.id].x) && Number.isFinite(layout[node.id].y));
});

test('displayName resolves inherited ids, kind prefixes, accents and title case', () => {
  assert.equal(view.displayName('hub'), 'Coração do Vale');
  assert.equal(view.displayName('steady-guard'), 'Guarda Firme');
  assert.equal(view.displayName('quick-step'), 'Passo Ágil');
  assert.equal(view.displayName('arcane-reserve'), 'Reserva Arcana');
  assert.equal(view.displayName('bonded-companions'), 'Companheiros');
  assert.equal(view.displayName('start-barbaro'), 'Início do Bárbaro');
  assert.equal(view.displayName('start-errante'), 'Início do Errante');
  assert.equal(view.displayName('marco-coracao-da-cratera'), 'Coração da Cratera');
  assert.equal(view.displayName('marco-danca-da-lamina'), 'Dança da Lâmina');
  assert.equal(view.displayName('viagem-passo-da-vigia'), 'Passo da Vigia');
  assert.equal(view.displayName('coracao-da-forja'), 'Coração da Forja');
  assert.equal(view.displayName('ceu-claro-2'), 'Céu Claro 2');
  assert.equal(view.displayName('brasa-maior-3'), 'Brasa Maior 3');
  assert.equal(view.displayName('fome-de-mundo'), 'Fome de Mundo');
  // Every node in the real tree gets a non-empty, human-looking name.
  for (const node of tree.nodes) {
    const name = view.displayName(node.id);
    assert.ok(name.length > 0 && !name.includes('-'), node.id + ' -> ' + name);
  }
});

test('formatModifiers renders the Coração da Cratera trade-off as gain + loss', () => {
  const lines = view.formatModifiers(byId.get('marco-coracao-da-cratera').modifiers);
  assert.deepEqual(lines, [
    { text: '+35% de dano de fogo (more)', kind: 'gain' },
    { text: '−30 de vida máxima', kind: 'loss' }
  ]);
});

test('formatModifiers covers flats, attributes, increased, reservation, minions and flags', () => {
  // Etapa 3 Parte A supersession: the sector examples (vigor, steady-guard,
  // arcane-reserve) are read from the DEMO tree, where those nodes keep
  // exactly the same modifiers — the expected lines do not change.
  const demoById = new Map(passive.createDemoTree().nodes.map(n => [n.id, n]));
  assert.deepEqual(view.formatModifiers(demoById.get('vigor').modifiers), [
    { text: '+12 de vida máxima', kind: 'gain' },
    { text: '+2 de Força', kind: 'gain' }
  ]);
  assert.deepEqual(view.formatModifiers(byId.get('marco-pele-de-pedra').modifiers), [
    { text: '+40% de armadura aumentada', kind: 'gain' },
    { text: '−40% de evasão aumentada', kind: 'loss' }
  ]);
  assert.deepEqual(view.formatModifiers(byId.get('marco-pacto-dos-muitos').modifiers), [
    { text: '+20 de mana reservada', kind: 'loss' },
    { text: '+1 limite de lacaios', kind: 'gain' }
  ]);
  assert.deepEqual(view.formatModifiers(demoById.get('steady-guard').modifiers), [
    { text: '+8 de armadura', kind: 'gain' },
    { text: 'Você não pode ser atordoado', kind: 'gain' }
  ]);
  assert.deepEqual(view.formatModifiers(demoById.get('arcane-reserve').modifiers), [
    { text: '+8 de mana máxima', kind: 'gain' },
    { text: '+3% de eficiência de reserva de mana', kind: 'gain' }
  ]);
  // A dataset node exercises the same reservation line on the new tree.
  assert.deepEqual(view.formatModifiers(byId.get('circulo-ardente-1').modifiers), [
    { text: '+3% de eficiência de reserva de mana', kind: 'gain' }
  ]);
  assert.deepEqual(view.formatModifiers(byId.get('marco-danca-da-lamina').modifiers), [
    { text: '+25% de dano físico (more)', kind: 'gain' },
    { text: '−15% de vida máxima aumentada', kind: 'loss' }
  ]);
  assert.deepEqual(view.formatModifiers({}), []);
  assert.deepEqual(view.formatModifiers(byId.get('hub').modifiers), []);
});
