'use strict';

// Etapa 3 Parte B (tela v3.1): geometria do dataset, setores, temas e os
// guardas fora-do-navegador das funções de canvas de ValePassiveTreeView.
// Nenhuma regra de jogo aqui — só apresentação, como no módulo.

const test = require('node:test');
const assert = require('node:assert/strict');

const view = require('../passive-tree-view.js');
const passives = require('../passive-systems.js');

test('datasetLayout mirrors the dataset geometry, kinds and names', () => {
  const tree = passives.createClassTree();
  const data = passives.getClassTreeData();
  const layout = view.datasetLayout(data, tree);
  assert.ok(layout, 'layout built');
  assert.equal(Object.keys(layout).length, data.nodes.length);
  for (const sample of [data.nodes[0], data.nodes[777], data.nodes[data.nodes.length - 1]]) {
    const g = layout[sample.id];
    assert.equal(g.x, sample.x, sample.id + ' x comes from the dataset, untouched');
    assert.equal(g.y, sample.y, sample.id + ' y comes from the dataset, untouched');
    assert.equal(g.kind, sample.kind);
    assert.equal(g.name, sample.name);
  }
  const kinds = {};
  for (const id in layout) kinds[layout[id].kind] = (kinds[layout[id].kind] || 0) + 1;
  // Parte H supersession: -71 authored heart nodes (60 smalls +
  // 10 notables + the heart marco keystone), removed by the owner
  // (31/12/2026); every other kind is untouched.
  assert.deepEqual(kinds, { hub: 1, start: 7, notable: 549, mastery: 315, small: 1574, travel: 196, jewel: 57, keystone: 49 });
  assert.equal(layout['hub'].sector, 'errante', 'hub resolves to the Errante sector (seeded first)');
  assert.equal(layout['start-barbaro'].sector, 'barbaro');
  assert.equal(layout['start-barbaro'].startFor, 'barbaro');
});

test('datasetLayout refuses a dataset that does not match the tree', () => {
  const data = passives.getClassTreeData();
  assert.equal(view.datasetLayout(data, passives.createDemoTree()), null, 'demo tree does not match the class dataset');
  assert.equal(view.datasetLayout(null, passives.createClassTree()), null);
  assert.equal(view.datasetLayout({ nodes: [] }, null), null);
  assert.equal(view.datasetLayout({ nodes: [{ id: 'x' }] }, null), null, 'node without numeric x/y is rejected');
});

test('sectorMap agrees with layoutPositions on every node of both trees', () => {
  for (const tree of [passives.createClassTree(), passives.createDemoTree()]) {
    const layout = view.layoutPositions(tree);
    const sectors = view.sectorMap(tree);
    for (const id in layout) {
      assert.equal(sectors[id] || null, layout[id].sector, id + ' sector matches the radial layout');
    }
  }
});

test('class themes follow the approved v3.1 sector colors', () => {
  assert.deepEqual({ ...view.CLASS_THEMES }, {
    barbaro: 'fogo', feiticeira: 'gelo', necromante: 'sombra',
    andarilho: 'veneno', espadachim: 'fisico', paladino: 'sagrado', errante: null
  });
  assert.equal(view.themeForSector('barbaro'), 'fogo');
  assert.equal(view.themeForSector('errante'), null, 'Errante has no theme: gold/neutral');
  assert.equal(view.themeForSector('desconhecido'), null);
  assert.equal(view.THEME_PALETTES.fogo.main, '#ff5a3c');
  assert.equal(view.SCREEN_KIND_LABELS.mastery, 'Domínio');
  assert.equal(view.SCREEN_KIND_LABELS.jewel, 'Encaixe de joia');
  assert.equal(view.SCREEN_KIND_LABELS.keystone, view.KIND_LABELS.keystone, 'legacy labels preserved');
});

test('edgeControlPoint is deterministic and endpoint-order independent', () => {
  const a = view.edgeControlPoint(0, 0, 300, 120, 'no-um', 'no-dois');
  const b = view.edgeControlPoint(0, 0, 300, 120, 'no-um', 'no-dois');
  const swapped = view.edgeControlPoint(300, 120, 0, 0, 'no-dois', 'no-um');
  assert.deepEqual(a, b, 'same inputs, same curve');
  assert.deepEqual(a, swapped, 'swapping endpoints keeps the same curve');
  const other = view.edgeControlPoint(0, 0, 300, 120, 'no-um', 'no-tres');
  assert.notDeepEqual(a, other, 'a different pair may bow the other way');
});

test('canvas painters degrade to null outside the browser (no DOM in Node)', () => {
  assert.equal(typeof document, 'undefined', 'this suite runs without a DOM');
  assert.equal(view.spriteForNode('keystone', 'fogo', 'normal'), null);
  assert.equal(view.spriteForNode('small', null, 'dim'), null);
  assert.equal(view.paintBackground({ world: { minX: -10, minY: -10, maxX: 10, maxY: 10 } }), null);
  assert.equal(view.paintBackground(null), null);
});
