const test = require('node:test');
const assert = require('node:assert/strict');
const { divisionName } = require('../src/locale');

// Todas las divisiones competitivas de Overwatch, en orden
const DIVISIONS = [
  'bronze',
  'silver',
  'gold',
  'platinum',
  'diamond',
  'emerald',
  'master',
  'grandmaster',
  'champion',
];

test('cada división tiene nombre en español, sin caer al inglés', () => {
  const expected = [
    'Bronce',
    'Plata',
    'Oro',
    'Platino',
    'Diamante',
    'Esmeralda',
    'Maestro',
    'Gran Maestro',
    'Campeón',
  ];
  assert.deepEqual(DIVISIONS.map((d) => divisionName(d, 'es')), expected);
});

test('cada división tiene nombre en inglés', () => {
  const expected = [
    'Bronze',
    'Silver',
    'Gold',
    'Platinum',
    'Diamond',
    'Emerald',
    'Master',
    'Grandmaster',
    'Champion',
  ];
  assert.deepEqual(DIVISIONS.map((d) => divisionName(d, 'en')), expected);
});
