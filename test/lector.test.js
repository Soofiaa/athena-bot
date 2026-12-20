const test = require('node:test');
const assert = require('node:assert/strict');
process.env.OVERLAY_DATA_FILE = `/tmp/athena-lector-test-${process.pid}.json`;
process.env.OVERLAY_OWNER_ID = 'owner-1';
const {
  createOverlay,
  getOverlay,
  createReaderKey,
  revokeReaderKey,
  findByReaderKey,
  reportLiveRole,
  effectiveRole,
  displayData,
  setRole,
  startOverlayServer,
  LIVE_ROLE_TTL_MS,
} = require('../src/overlay');

function snapshot() {
  return {
    season: 1,
    username: 'Nombre',
    ranks: {
      tank: { division: 'gold', tier: 2, rank_icon: 'tank.png' },
      damage: null,
      support: { division: 'emerald', tier: 3, rank_icon: 'support.png' },
    },
    general: { played: 0, won: 0, lost: 0, time: 0 },
    roles: {},
    heroes: {},
    at: new Date().toISOString(),
  };
}

test('lector: clave propia, rol en vivo fresco manda y vencido vuelve al de siempre', () => {
  createOverlay({ userId: 'owner-1', player: { id: 'Nombre-1234', label: 'Nombre#1234' }, role: 'support', snapshot: snapshot() });
  const key = createReaderKey('owner-1');
  assert.ok(key.length >= 20);
  assert.equal(findByReaderKey(key).userId, 'owner-1');
  assert.equal(findByReaderKey('clave-inventada-larga-123456'), null);
  // La clave no queda guardada en claro.
  assert.ok(!JSON.stringify(getOverlay('owner-1')).includes(key));

  const record = getOverlay('owner-1');
  const now = Date.now();
  reportLiveRole(record, { hero: 'dva', role: 'tank' }, now);
  assert.equal(effectiveRole(record, now + 1000), 'tank');
  assert.equal(displayData(record, {}, now + 1000).role, 'tank');
  assert.equal(displayData(record, {}, now + 1000).rank.label.includes('2'), true);
  // Sin señal por un rato: vuelve al rol guardado.
  assert.equal(effectiveRole(record, now + LIVE_ROLE_TTL_MS + 1000), 'support');
  // Rol inválido no se acepta.
  assert.equal(reportLiveRole(record, { hero: 'x', role: 'healer' }, now), null);
});

test('lector: el cambio manual manda y revocar la clave corta la señal', () => {
  const record = getOverlay('owner-1');
  reportLiveRole(record, { hero: 'dva', role: 'tank' });
  setRole('owner-1', 'damage');
  assert.equal(effectiveRole(record), 'damage');
  setRole('owner-1', 'auto');
  reportLiveRole(record, { hero: 'ana', role: 'support' });
  assert.equal(effectiveRole(record), 'support');
  assert.equal(revokeReaderKey('owner-1'), true);
  assert.equal(record.liveRole, null);
});

test('lector: endpoint POST /lector acepta la clave y rechaza inventadas', async () => {
  const key = createReaderKey('owner-1');
  const server = startOverlayServer({ port: 0, host: '127.0.0.1' });
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const ok = await fetch(`${base}/lector/${key}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hero: 'tracer', role: 'damage' }),
    });
    assert.equal(ok.status, 200);
    assert.equal(getOverlay('owner-1').liveRole.role, 'damage');

    const bad = await fetch(`${base}/lector/clave-inventada-larga-123456`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hero: 'tracer', role: 'damage' }),
    });
    assert.equal(bad.status, 404);

    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200);
  } finally {
    server.close();
  }
});
