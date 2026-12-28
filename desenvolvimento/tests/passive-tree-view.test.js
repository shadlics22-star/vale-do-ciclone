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
  assert.deepEqual(counts, { hub: 1, start: 7, sector: 5, travel: 108, keystone: 4, notable: 55, small: 1098 });
  assert.equal(view.classifyNode(tree, byId.get('hub')), 'hub');
  assert.equal(view.classifyNode(tree, byId.get('start-errante')), 'start');
  assert.equal(view.classifyNode(tree, byId.get('vigor')), 'sector');
  assert.equal(view.classifyNode(tree, byId.get('viagem-passo-da-vigia')), 'travel');
  assert.equal(view.classifyNode(tree, byId.get('marco-coracao-da-cratera')), 'keystone');
  assert.equal(view.classifyNode(tree, byId.get('pulso-da-montanha')), 'notable');
  assert.equal(view.classifyNode(tree, byId.get('brasa-maior-0')), 'notable');
  assert.equal(view.classifyNode(tree, byId.get('sangue-da-serra')), 'small');
});

test('layoutPositions covers all 1,278 nodes with finite coordinates, hub at the origin', () => {
  const layout = view.layoutPositions(tree);
  assert.equal(Object.keys(layout).length, 1278);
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
  assert.deepEqual(view.formatModifiers(byId.get('vigor').modifiers), [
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
  assert.deepEqual(view.formatModifiers(byId.get('steady-guard').modifiers), [
    { text: '+8 de armadura', kind: 'gain' },
    { text: 'Você não pode ser atordoado', kind: 'gain' }
  ]);
  assert.deepEqual(view.formatModifiers(byId.get('arcane-reserve').modifiers), [
    { text: '+8 de mana máxima', kind: 'gain' },
    { text: '+3% de eficiência de reserva de mana', kind: 'gain' }
  ]);
  assert.deepEqual(view.formatModifiers(byId.get('marco-danca-da-lamina').modifiers), [
    { text: '+25% de dano físico (more)', kind: 'gain' },
    { text: '−15% de vida máxima aumentada', kind: 'loss' }
  ]);
  assert.deepEqual(view.formatModifiers({}), []);
  assert.deepEqual(view.formatModifiers(byId.get('hub').modifiers), []);
});
