const test = require('node:test');
const assert = require('node:assert/strict');
const { cached } = require('../src/cache');
const { resolvePlayer, onStatusChange, findByName, suggest } = require('../src/api');

test('cache: peticiones simultáneas comparten una sola descarga y el resultado queda guardado', async () => {
  let descargas = 0;
  const loader = async () => ++descargas;
  assert.deepEqual(await Promise.all([cached('a', 1000, loader), cached('a', 1000, loader)]), [1, 1]);
  assert.equal(await cached('a', 1000, loader), 1);
});

test('cache: al vencer vuelve a descargar', async () => {
  await cached('b', 1000, async () => 'viejo');
  assert.equal(await cached('b', 0, async () => 'nuevo'), 'nuevo');
});

test('cache: un error no se guarda', async () => {
  await assert.rejects(cached('c', 1000, async () => { throw new Error('caída'); }), /caída/);
  assert.equal(await cached('c', 1000, async () => 'bien'), 'bien');
});

test('api: resuelve BattleTag con # o - sin consultar internet', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('no debía consultar'); });
  assert.deepEqual(await resolvePlayer('Ana#1234'), { id: 'Ana-1234', label: 'Ana#1234' });
  assert.deepEqual(await resolvePlayer(' Ana-1234 '), { id: 'Ana-1234', label: 'Ana#1234' });
  assert.equal(fetch.mock.callCount(), 0);
});

test('api: por nombre acepta un único resultado y pide la etiqueta si hay varios', async (t) => {
  let results = [{ name: 'Unica', player_id: 'Unica-1' }];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ total: results.length, results }));
  assert.deepEqual(await resolvePlayer('unica'), { id: 'Unica-1', label: 'Unica' });
  results = [{ name: 'Repe', player_id: 'Repe-1' }, { name: 'Repe', player_id: 'Repe-2' }];
  await assert.rejects(resolvePlayer('Repe'), { code: 'AMBIGUOUS' });
  results = [];
  await assert.rejects(resolvePlayer('Nadie'), { status: 404 });
});

test('api: avisa caída al tercer fallo de servidor seguido y avisa cuando vuelve', async (t) => {
  let status = 503;
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status }));
  const avisos = [];
  onStatusChange(({ down }) => avisos.push(down));
  for (let i = 0; i < 4; i++) await assert.rejects(resolvePlayer(`Caida${i}`), { status: 503 });
  assert.deepEqual(avisos, [true]);
  status = 404; // un 404 significa que la API responde
  await assert.rejects(resolvePlayer('Vuelve'), { status: 404 });
  assert.deepEqual(avisos, [true, false]);
});

test('api: busca y sugiere sin importar acentos ni mayúsculas', () => {
  const heroes = [{ key: 'lucio', name: 'Lúcio' }, { key: 'dva', name: 'D.Va' }];
  assert.equal(findByName(heroes, 'LUCIO').key, 'lucio');
  assert.equal(findByName(heroes, 'd va').key, 'dva');
  assert.deepEqual(suggest(heroes, 'lú'), [{ name: 'Lúcio', value: 'lucio' }]);
});
