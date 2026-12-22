const test = require('node:test');
const assert = require('node:assert/strict');
const { groupItems, translateName, formatPrice, groupTitle, groupDescription } = require('../src/shop');

const item = (name, type = '', price = '', currency = 'coins', discount = '') =>
  ({ name, type, price, currency, discount, image: 'https://example.com/x.png' });

// Tienda real del 2026-12-22 (recortada)
const SHOP = [
  item('Winter Gala Mega Bundle', '', '6,900', 'coins', '38% OFF'),
  item('Winter Gala Anran Bundle', '', '2,600'),
  item('Winter Gala', 'Skin - Domina', '1,900'),
  item('Winter Gala', 'Skin - Pharah', '1,900'),
  item('Winter Gala', 'Skin - Lifeweaver', '1,900'),
  item('Winter Gala', 'Skin - Kiriko', '1,900'),
  item('ANGEL-C0RE Mega Bundle', '', '6,900', 'coins', '40% OFF'),
  item('ANGEL-C0RE', 'Skin - Mercy', '1,900'),
  item('King of Diamonds', 'Skin - D.Va', '1,900'),
  item('Darkblossom Bundle', '', '3,000', 'coins', '21% OFF'),
  item('Darkblossom', 'Skin - Mercy', '1,900'),
  item('Darkblossom', 'Skin - Lifeweaver', '1,900'),
];

test('agrupa pack + aspectos; el sub-lote de héroe queda dentro', () => {
  const groups = groupItems(SHOP);
  assert.equal(groups.length, 4);
  assert.equal(groups[0].head.name, 'Winter Gala Mega Bundle');
  assert.deepEqual(groups[0].members.map((i) => i.name), [
    'Winter Gala Anran Bundle', 'Winter Gala', 'Winter Gala', 'Winter Gala', 'Winter Gala',
  ]);
  assert.equal(groups[1].head.name, 'ANGEL-C0RE Mega Bundle');
  assert.equal(groups[1].members.length, 1);
  assert.equal(groups[2].head.name, 'King of Diamonds'); // aspecto suelto, grupo propio
  assert.equal(groups[2].members.length, 0);
  assert.equal(groups[3].head.name, 'Darkblossom Bundle');
  assert.equal(groups[3].members.length, 2);
});

test('un aspecto de otra base corta el grupo anterior', () => {
  const groups = groupItems([
    item('Darkblossom Bundle', '', '3,000'),
    item('Queen of Hearts', 'Skin - Widowmaker', '1,900'),
    item('Darkblossom', 'Skin - Mercy', '1,900'),
  ]);
  assert.equal(groups.length, 3);
});

test('traducción de nombres de pack al español', () => {
  assert.equal(translateName('Winter Gala Mega Bundle', 'es'), 'Megalote Gala Invernal');
  assert.equal(translateName('Darkblossom Bundle', 'es'), 'Lote Flor Oscura');
  assert.equal(translateName('Winter Wonderland Mega Bundle', 'es'), 'Megalote Paraíso Invernal');
  assert.equal(translateName('Royal Suit Mega Bundle', 'es'), 'Megalote Baraja Real');
  assert.equal(translateName('ANGEL-C0RE Mega Bundle', 'es'), 'Megalote ANGEL-C0RE');
  assert.equal(translateName('Winter Gala Mega Bundle', 'en'), 'Winter Gala Mega Bundle');
});

test('precio y descuento según idioma', () => {
  const pack = SHOP[0];
  assert.equal(formatPrice(pack, 'es'), '6.900 🪙 (38% de descuento)');
  assert.equal(formatPrice(pack, 'en'), '6,900 🪙 (38% off)');
  assert.equal(formatPrice(item('X', '', '$39.99', 'usd', '30% OFF'), 'es'), '$39,99 (30% de descuento)');
  assert.equal(formatPrice(item('X'), 'es'), 'En tienda');
});

test('título y descripción del pack en español e inglés', () => {
  const [gala, , suelto, flor] = groupItems(SHOP);
  assert.equal(groupTitle(gala, 'es'), 'Megalote Gala Invernal');
  const desc = groupDescription(gala, 'Overwatch Shop', 'es');
  assert.match(desc, /Tienda semanal/);
  assert.match(desc, /\*\*6\.900 🪙 \(38% de descuento\)\*\*/);
  assert.match(desc, /Incluye aspectos de Domina, Pharah, Lifeweaver, Kiriko\./);
  assert.match(desc, /Aspectos también por separado: 1\.900 🪙 c\/u/);
  assert.match(desc, /También: Lote Gala Invernal Anran — 2\.600 🪙/);
  assert.equal(groupTitle(flor, 'es'), 'Lote Flor Oscura');
  assert.equal(groupTitle(suelto, 'es'), 'King of Diamonds — Aspecto de D.Va');
  const descEn = groupDescription(gala, 'Overwatch Shop', 'en');
  assert.match(descEn, /Weekly shop/);
  assert.match(descEn, /Includes skins for Domina/);
  assert.match(descEn, /Skins also sold separately: 1,900 🪙 each/);
});
