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
  startReaderPair,
  approveReaderPair,
  claimReaderPair,
  grantAccess,
  revokeAccess,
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

test('lector: clave propia y el último rol detectado persiste aunque la señal sea vieja', () => {
  createOverlay({ userId: 'owner-1', player: { id: 'Nombre-1234', label: 'Nombre#1234' }, role: 'support', snapshots: { pc: snapshot() } });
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
  // Cerrar el juego o el lector no mueve la insignia: señal de hace
  // días y sigue en tanque.
  assert.equal(effectiveRole(record, now + 7 * 24 * 60 * 60 * 1000), 'tank');
  assert.equal(displayData(record, {}, now + 7 * 24 * 60 * 60 * 1000).role, 'tank');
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
  // Apagar el lector corta la clave, no la insignia.
  assert.equal(record.liveRole.role, 'support');
  assert.equal(effectiveRole(record), 'support');
});

test('lector: vinculación por código, solo con acceso vigente y de un solo uso', () => {
  // Persona autorizada con overlay.
  grantAccess('user-2', 'owner-1', 'none');
  createOverlay({ userId: 'user-2', player: { id: 'Otra-1', label: 'Otra#1' }, role: 'support', snapshots: { pc: snapshot() } });

  const pair = startReaderPair();
  assert.match(pair.userCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  // Antes de aprobar, el programa solo espera.
  assert.equal(claimReaderPair(pair.deviceCode).status, 'esperando');
  // Código malo no aprueba.
  assert.equal(approveReaderPair('user-2', 'XXXX-XXXX').ok, false);
  // Sin acceso no se puede aprobar aunque el código sea el correcto.
  assert.equal(approveReaderPair('sin-acceso', pair.userCode).ok, false);
  // La persona autorizada aprueba (con guion y minúsculas también).
  assert.equal(approveReaderPair('user-2', pair.userCode.toLowerCase()).ok, true);
  // El programa reclama su clave sola; sirve para avisar el rol.
  const claim = claimReaderPair(pair.deviceCode);
  assert.equal(claim.status, 'ok');
  assert.equal(findByReaderKey(claim.key).userId, 'user-2');
  // De un solo uso: reclamar de nuevo ya no entrega nada.
  assert.equal(claimReaderPair(pair.deviceCode).status, 'vencido');
  // La clave no quedó en claro en el registro.
  assert.ok(!JSON.stringify(getOverlay('user-2')).includes(claim.key));

  // Si el acceso se quita, la clave deja de servir aunque exista.
  revokeAccess('user-2');
  assert.equal(findByReaderKey(claim.key), null);
});

test('lector: /overlay rol fijo apaga el modo lector y la última opción lo reactiva', () => {
  const record = getOverlay('owner-1');
  setRole('owner-1', 'lector');
  reportLiveRole(record, { hero: 'dva', role: 'tank' });
  assert.equal(effectiveRole(record), 'tank');
  // Rol fijo: manda él y el lector ya no cambia la insignia.
  setRole('owner-1', 'support');
  reportLiveRole(record, { hero: 'tracer', role: 'damage' });
  assert.equal(effectiveRole(record), 'support');
  // Volver a la última opción retoma el último rol del lector sin
  // esperar una detección nueva (la de daño llegó con rol fijo puesto).
  setRole('owner-1', 'lector');
  assert.equal(effectiveRole(record), 'damage');
  // Y se queda ahí aunque pase mucho tiempo sin señal.
  assert.equal(effectiveRole(record, Date.now() + 30 * 24 * 60 * 60 * 1000), 'damage');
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

    // Vinculación por HTTP: iniciar, aprobar como dueña y reclamar.
    const start = await fetch(`${base}/lector/vincular/iniciar`, { method: 'POST' });
    assert.equal(start.status, 200);
    const pair = await start.json();
    assert.match(pair.codigo, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const waiting = await (await fetch(`${base}/lector/vincular/estado`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secreto: pair.secreto }),
    })).json();
    assert.equal(waiting.estado, 'esperando');
    assert.equal(approveReaderPair('owner-1', pair.codigo).ok, true);
    const claimed = await (await fetch(`${base}/lector/vincular/estado`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secreto: pair.secreto }),
    })).json();
    assert.equal(claimed.estado, 'ok');
    assert.equal(findByReaderKey(claimed.clave).userId, 'owner-1');

    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200);
  } finally {
    server.close();
  }
});

test('lector: pegar un código vincula aunque accion diga descargar', () => {
  const { accionLector } = require('../src/commands/overlay');
  assert.equal(accionLector('descargar', 'ABCD-2345'), 'vincular');
  assert.equal(accionLector(null, 'ABCD-2345'), 'vincular');
  assert.equal(accionLector('descargar', null), 'descargar');
  assert.equal(accionLector('revocar', null), 'revocar');
  assert.equal(accionLector(null, null), 'descargar');
});

test('lector: el último rol sobrevive a un reinicio de Athena (datos en disco)', () => {
  const { execFileSync } = require('node:child_process');
  const record = getOverlay('owner-1');
  setRole('owner-1', 'lector');
  reportLiveRole(record, { hero: 'dva', role: 'tank' }, Date.now() - 60 * 60 * 1000);
  // Proceso nuevo, sin memoria compartida: lee solo el archivo de datos.
  const out = execFileSync(process.execPath, ['-e', `
    const { getOverlay, effectiveRole } = require('./src/overlay');
    console.log(effectiveRole(getOverlay('owner-1')));
  `], { cwd: process.cwd(), env: process.env, encoding: 'utf8' });
  assert.equal(out.trim(), 'tank');
});

test('lector: sin detección nunca, manda el rol de siempre', () => {
  grantAccess('user-3', 'owner-1', 'none');
  createOverlay({ userId: 'user-3', player: { id: 'Tres-1', label: 'Tres#1' }, role: 'damage', snapshots: { pc: snapshot() } });
  setRole('user-3', 'lector');
  assert.equal(getOverlay('user-3').liveRole, null);
  assert.equal(effectiveRole(getOverlay('user-3')), 'damage');
});
