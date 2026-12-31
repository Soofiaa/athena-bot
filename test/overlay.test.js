const test = require('node:test');
const assert = require('node:assert/strict');
process.env.OVERLAY_DATA_FILE = `/tmp/athena-overlay-test-${process.pid}.json`;
process.env.OVERLAY_OWNER_ID = 'owner-1';
const {
  snapshotFrom,
  detectMatches,
  applySnapshot,
  displayData,
  isOwner,
  hasAccess,
  grantAccess,
  revokeAccess,
  listAccess,
  createOverlay,
  getOverlay,
} = require('../src/overlay');

function snap({ season = 22, general, heroes = {}, ranks = {} }) {
  const game = (x = {}) => [{
    category: 'game',
    stats: [
      { key: 'games_played', value: x.played || 0 },
      { key: 'games_won', value: x.won || 0 },
      { key: 'games_lost', value: x.lost || 0 },
      { key: 'time_played', value: x.time || 0 },
    ],
  }];
  return snapshotFrom(
    {
      summary: {
        username: 'Nombre',
        competitive: {
          pc: {
            season,
            tank: ranks.tank || null,
            damage: ranks.damage || null,
            support: ranks.support || { division: 'master', tier: 3, rank_icon: 'icon.png' },
          },
        },
      },
      stats: { pc: { competitive: { career_stats: {
        'all-heroes': game(general),
        ...Object.fromEntries(Object.entries(heroes).map(([k, v]) => [k, game(v)])),
      } } } },
    },
    'pc',
    { ana: 'support', kiriko: 'support' }
  );
}

function record(snapshot) {
  return {
    userId: '1',
    player: { id: 'Nombre-1234', label: 'Nombre#1234' },
    platform: 'pc',
    role: 'support',
    autoRole: true,
    token: 'x'.repeat(32),
    snapshot,
    matches: [],
  };
}

test('detecta una tanda con héroe y resultado por partida', () => {
  const prev = snap({ general: { played: 10, won: 5, lost: 5 }, heroes: { ana: { played: 5, won: 3, lost: 2, time: 3000 } } });
  const next = snap({
    general: { played: 13, won: 7, lost: 6 },
    heroes: {
      ana: { played: 7, won: 5, lost: 2, time: 4200 },
      kiriko: { played: 1, won: 0, lost: 1, time: 600 },
    },
  });
  const { matches, role } = detectMatches(prev, next);
  assert.equal(matches.length, 3);
  assert.deepEqual(matches.map((m) => [m.hero, m.result]), [
    ['ana', 'win'],
    ['ana', 'win'],
    ['kiriko', 'loss'],
  ]);
  assert.equal(role, 'support');
});

test('cambio de héroe muestra el personaje principal, no dos partidas', () => {
  const prev = snap({ general: { played: 1, won: 0, lost: 1 }, heroes: {} });
  const next = snap({
    general: { played: 2, won: 1, lost: 1 },
    heroes: {
      ana: { played: 1, won: 1, lost: 0, time: 480 },
      kiriko: { played: 1, won: 1, lost: 0, time: 180 },
    },
  });
  assert.deepEqual(detectMatches(prev, next).matches.map((m) => m.hero), ['ana']);
});

test('empate se detecta y no baja el porcentaje', () => {
  const prev = snap({ general: { played: 2, won: 1, lost: 1 }, heroes: { ana: { played: 2, won: 1, lost: 1, time: 1200 } } });
  const next = snap({ general: { played: 3, won: 1, lost: 1 }, heroes: { ana: { played: 3, won: 1, lost: 1, time: 1800 } } });
  const r = record(next);
  r.matches = [{ hero: 'ana', result: 'draw', pending: false }];
  assert.equal(detectMatches(prev, next).matches[0].result, 'draw');
  assert.deepEqual(displayData(r).seasonTotals, { played: 3, won: 1, lost: 1, draws: 1, winrate: 50 });
});

test('partida manual no se duplica cuando llega la detección automática', () => {
  const prev = snap({ general: { played: 10, won: 5, lost: 5 }, heroes: { ana: { played: 5, won: 3, lost: 2, time: 3000 } } });
  const r = record(prev);
  r.matches = [{ id: 'm1', hero: 'ana', result: 'win', source: 'manual', pending: true }];
  const next = snap({ general: { played: 11, won: 6, lost: 5 }, heroes: { ana: { played: 6, won: 4, lost: 2, time: 3600 } } });
  applySnapshot(r, { pc: next });
  assert.equal(r.matches.length, 1);
  assert.equal(r.matches[0].pending, false);
});

test('cambio de temporada limpia barra y últimas 10', () => {
  const r = record(snap({ season: 22, general: { played: 20, won: 11, lost: 9 } }));
  r.matches = [{ hero: 'ana', result: 'win', pending: false }];
  const result = applySnapshot(r, { pc: snap({ season: 23, general: { played: 0, won: 0, lost: 0 } }) });
  assert.equal(result.reset, true);
  assert.equal(r.matches.length, 0);
  assert.equal(displayData(r).seasonTotals.played, 0);
  assert.equal(displayData(r).emptyCells, 10);
});

test('últimas 10: la más nueva a la izquierda y vacías a la derecha', () => {
  const r = record(snap({ general: { played: 4, won: 3, lost: 1 } }));
  r.matches = [
    { hero: 'ana', result: 'win', pending: false },
    { hero: 'dva', result: 'loss', pending: false },
    { hero: 'tracer', result: 'win', pending: false },
    { hero: 'kiriko', result: 'win', pending: false },
  ];
  const d = displayData(r, { ana: { name: 'Ana' }, dva: { name: 'D.Va' }, tracer: { name: 'Tracer' }, kiriko: { name: 'Kiriko' } });
  assert.deepEqual(d.last10.map((m) => m.hero), ['kiriko', 'tracer', 'dva', 'ana']);
  assert.equal(d.emptyCells, 6);
});

test('sin rango se representa sin emblema oficial', () => {
  const r = record(snap({ general: { played: 0, won: 0, lost: 0 }, ranks: { support: null } }));
  // snapshotFrom usa un rango por defecto en este helper; se fuerza el caso real:
  r.snapshot.ranks.support = null;
  assert.equal(displayData(r).rank, null);
});

test('acceso por invitación: dueña siempre, resto solo autorizado', () => {
  assert.equal(isOwner('owner-1'), true);
  assert.equal(hasAccess('owner-1'), true);
  assert.equal(hasAccess('amigo-1'), false);
  assert.equal(grantAccess('amigo-1', 'owner-1'), true);
  assert.equal(grantAccess('amigo-1', 'owner-1'), false);
  assert.equal(hasAccess('amigo-1'), true);
  assert.deepEqual(listAccess().map((a) => a.userId), ['amigo-1']);
});

test('quitar acceso borra el overlay y revoca el enlace', () => {
  const created = createOverlay({
    userId: 'amigo-1',
    player: { id: 'Amigo-1234', label: 'Amigo#1234' },
    snapshots: { pc: snap({ general: { played: 0, won: 0, lost: 0 } }) },
  });
  assert.ok(created.token.length >= 20);
  const result = revokeAccess('amigo-1');
  assert.deepEqual(result, { hadAccess: true, hadOverlay: true });
  assert.equal(hasAccess('amigo-1'), false);
  assert.equal(getOverlay('amigo-1'), null);
});

test('panel privado: sesión firmada y validación de ID de Discord', () => {
  process.env.ADMIN_SESSION_SECRET = 'secreto-de-prueba';
  delete require.cache[require.resolve('../src/admin')];
  const { makeSession, readSession, isSnowflake } = require('../src/admin');
  const session = makeSession('850199006252498955');
  const req = { headers: { cookie: `athena_admin=${encodeURIComponent(session)}` } };
  assert.equal(readSession(req).userId, '850199006252498955');
  assert.equal(readSession({ headers: { cookie: 'athena_admin=inventada.firma' } }), null);
  assert.equal(isSnowflake('850199006252498955'), true);
  assert.equal(isSnowflake('amigo'), false);
});

test('mensaje de acceso autorizado se oculta a los 5 segundos', async () => {
  process.env.CLIENT_ID = '123456789012345678';
  process.env.DISCORD_CLIENT_SECRET = 'secreto-de-prueba';
  process.env.ADMIN_SESSION_SECRET = 'secreto-de-prueba';
  process.env.ADMIN_REDIRECT_URI = 'https://example.test/admin/callback';
  delete require.cache[require.resolve('../src/admin')];
  const { createAdminHandler, makeSession } = require('../src/admin');
  const handler = createAdminHandler({
    listAccess: () => [],
    grantAccess: () => true,
    revokeAccess: () => ({ hadAccess: false, hadOverlay: false }),
    getOverlay: () => null,
  });
  async function render(query) {
    let body = '';
    const req = {
      method: 'GET',
      headers: { cookie: `athena_admin=${encodeURIComponent(makeSession('owner-1'))}` },
    };
    const res = { writeHead() {}, end(chunk) { body = chunk || ''; } };
    await handler(req, res, new URL(`https://example.test/admin?${query}`));
    return body;
  }
  const temporary = await render('msg=Acceso%20autorizado%20para%20Amigo.&tmp=1');
  assert.match(temporary, /id="admin-msg"/);
  assert.match(temporary, /setTimeout/);
  assert.match(temporary, /, 5000\)/);
  assert.match(temporary, /history\.replaceState/);
  const permanent = await render('msg=Esa%20persona%20ya%20ten%C3%ADa%20acceso.');
  assert.doesNotMatch(permanent, /setTimeout/);
});

test('enlace de configuración del panel es de un solo uso', () => {
  const { createAdminSetupToken, adminSetupTokenValid, consumeAdminSetupToken } = require('../src/overlay');
  const token = createAdminSetupToken();
  assert.equal(adminSetupTokenValid(token), true);
  assert.equal(consumeAdminSetupToken(token), true);
  assert.equal(adminSetupTokenValid(token), false);
  assert.equal(consumeAdminSetupToken(token), false);
});

test('pedidos: se guardan, anti-spam 24 h y aprobar autoriza', () => {
  const { addRequest, listRequests, resolveRequest, hasAccess } = require('../src/overlay');
  const r = addRequest({ userId: '111', tag: 'prueba#1', guildName: 'R.E.M.', guildId: '222' });
  assert.equal(r.ok, true);
  assert.equal(addRequest({ userId: '111', tag: 'prueba#1' }).ok, false);
  assert.ok(listRequests().some((x) => x.id === r.request.id));
  const resolved = resolveRequest(r.request.id, 'approved', 'duena');
  assert.equal(resolved.status, 'approved');
  assert.equal(hasAccess('111'), true);
  assert.ok(!listRequests().some((x) => x.id === r.request.id));
});

test('vencimiento: meses al autorizar, aviso 3 días antes una vez y corte al vencer', async () => {
  const { grantAccess, renewAccess, checkExpirations, hasAccess, createOverlay, getOverlay, listAccess } = require('../src/overlay');
  const now = new Date('2026-12-19T12:00:00Z');
  grantAccess('paga-1', 'owner-1', 1, now);
  let entry = listAccess().find((a) => a.userId === 'paga-1');
  assert.equal(entry.months, 1);
  assert.equal(entry.expiresAt, '2027-01-19T12:00:00.000Z');
  assert.equal(hasAccess('paga-1'), true);

  // Renovar suma desde el vencimiento vigente, no desde hoy.
  renewAccess('paga-1', 3, 'owner-1', new Date('2027-01-10T12:00:00Z'));
  entry = listAccess().find((a) => a.userId === 'paga-1');
  assert.equal(entry.expiresAt, '2027-04-19T12:00:00.000Z');

  createOverlay({ userId: 'paga-1', player: { id: 'P-1', label: 'P#1' }, snapshots: { pc: snap({ general: {} }) } });
  const avisos = [];
  const notify = async (x) => avisos.push(x);
  await checkExpirations({ now: new Date('2027-04-17T12:00:00Z'), notify });
  await checkExpirations({ now: new Date('2027-04-18T12:00:00Z'), notify });
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].userId, 'paga-1');

  const r = await checkExpirations({ now: new Date('2027-04-20T12:00:00Z'), notify });
  assert.deepEqual(r.expired, ['paga-1']);
  assert.equal(hasAccess('paga-1'), false);
  assert.equal(getOverlay('paga-1'), null);
  entry = listAccess().find((a) => a.userId === 'paga-1');
  assert.equal(entry.status, 'expired');

  // Reactivar vencida suma desde hoy.
  renewAccess('paga-1', 1, 'owner-1', new Date('2027-05-01T12:00:00Z'));
  entry = listAccess().find((a) => a.userId === 'paga-1');
  assert.equal(entry.status, 'active');
  assert.equal(entry.expiresAt, '2027-06-01T12:00:00.000Z');
});

test('autorización antigua sin fecha queda sin vencimiento', async () => {
  const { grantAccess, checkExpirations, hasAccess, listAccess } = require('../src/overlay');
  grantAccess('antigua-1', 'owner-1');
  const r = await checkExpirations({ now: new Date('2030-01-01T00:00:00Z') });
  assert.ok(!r.expired.includes('antigua-1'));
  assert.equal(hasAccess('antigua-1'), true);
  assert.equal(listAccess().find((a) => a.userId === 'antigua-1').expiresAt, undefined);
});

test('sin vencimiento explícito: ida y vuelta con fecha', async () => {
  const { grantAccess, renewAccess, checkExpirations, hasAccess, listAccess } = require('../src/overlay');
  grantAccess('amigo-libre', 'owner-1', 'none', new Date('2026-12-19T12:00:00Z'));
  assert.equal(listAccess().find((a) => a.userId === 'amigo-libre').expiresAt, undefined);
  renewAccess('amigo-libre', 1, 'owner-1', new Date('2026-12-19T12:00:00Z'));
  assert.equal(listAccess().find((a) => a.userId === 'amigo-libre').expiresAt, '2027-01-19T12:00:00.000Z');
  renewAccess('amigo-libre', 'none', 'owner-1', new Date('2026-12-20T12:00:00Z'));
  assert.equal(listAccess().find((a) => a.userId === 'amigo-libre').expiresAt, undefined);
  const r = await checkExpirations({ now: new Date('2030-01-01T00:00:00Z') });
  assert.ok(!r.expired.includes('amigo-libre'));
  assert.equal(hasAccess('amigo-libre'), true);
});

test('panel sin recarga: acciones responden JSON y vista parcial', async () => {
  process.env.CLIENT_ID = '123456789012345678';
  process.env.DISCORD_CLIENT_SECRET = 'secreto-de-prueba';
  process.env.ADMIN_SESSION_SECRET = 'secreto-de-prueba';
  process.env.ADMIN_REDIRECT_URI = 'https://example.test/admin/callback';
  delete require.cache[require.resolve('../src/admin')];
  const { createAdminHandler, makeSession } = require('../src/admin');
  const handler = createAdminHandler({
    listAccess: () => [],
    grantAccess: () => true,
    renewAccess: () => ({ expiresAt: null }),
    revokeAccess: () => ({ hadAccess: true, hadOverlay: false }),
    getOverlay: () => null,
    listRequests: () => [],
    resolveRequest: () => null,
  });
  const cookie = `athena_admin=${encodeURIComponent(makeSession(process.env.OVERLAY_OWNER_ID))}`;
  async function call(method, path, body, headers = {}) {
    let out = '';
    let status = 0;
    const req = { method, headers: { cookie, ...headers }, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(body); } };
    const res = { writeHead(code) { status = code; }, end(chunk) { out = chunk || ''; } };
    await handler(req, res, new URL(`https://example.test${path}`));
    return { status, out };
  }
  const full = await call('GET', '/admin');
  assert.match(full.out, /id="admin-app"/);
  // Acciones de la fila expandida en una sola línea: selector angosto,
  // botones compactos y sin salto (solo apila en pantallas muy angostas).
  assert.match(full.out, /\.crow \.acts\{display:none;gap:8px;flex-wrap:nowrap/);
  assert.match(full.out, /\.months select\{width:104px/);
  assert.match(full.out, /\.crow \.acts button\{padding:10px 10px;font-size:13px;white-space:nowrap\}/);
  assert.match(full.out, /X-Admin-Fetch/);
  const csrf = full.out.match(/name="csrf" value="([^"]+)"/)[1];
  const partial = await call('GET', '/admin?partial=1');
  assert.doesNotMatch(partial.out, /<!doctype html>/);
  assert.match(partial.out, /Pedidos pendientes/);
  const post = await call('POST', '/admin/access',
    new URLSearchParams({ csrf, action: 'revoke', user_id: '123456789012345678' }).toString(),
    { 'x-admin-fetch': '1' });
  assert.equal(post.status, 200);
  assert.equal(JSON.parse(post.out).ok, true);
});

test('panel: el estado de vencimiento no se repite entre texto y pastilla', async () => {
  process.env.CLIENT_ID = '123456789012345678';
  process.env.DISCORD_CLIENT_SECRET = 'secreto-de-prueba';
  process.env.ADMIN_SESSION_SECRET = 'secreto-de-prueba';
  process.env.ADMIN_REDIRECT_URI = 'https://example.test/admin/callback';
  delete process.env.DISCORD_TOKEN;
  delete require.cache[require.resolve('../src/admin')];
  const { createAdminHandler, makeSession } = require('../src/admin');
  const day = 86400000;
  const at = (days) => new Date(Date.now() + days * day).toISOString();
  const handler = createAdminHandler({
    listAccess: () => [
      { userId: '111111111111111111', status: 'expired', expiresAt: at(-1), months: 1 },
      { userId: '222222222222222222', expiresAt: at(3), months: 1 },
      { userId: '333333333333333333', expiresAt: at(60), months: 3 },
      { userId: '444444444444444444' },
    ],
    grantAccess: () => true,
    renewAccess: () => ({ expiresAt: null }),
    revokeAccess: () => ({ hadAccess: true, hadOverlay: false }),
    getOverlay: () => null,
    listRequests: () => [],
    resolveRequest: () => null,
  });
  const cookie = `athena_admin=${encodeURIComponent(makeSession(process.env.OVERLAY_OWNER_ID))}`;
  let out = '';
  const req = { method: 'GET', headers: { cookie }, async *[Symbol.asyncIterator]() {} };
  const res = { writeHead() {}, end(chunk) { out = chunk || ''; } };
  await handler(req, res, new URL('https://example.test/admin?partial=1'));
  // Sin los selectores de meses, que también ofrecen «Sin vencimiento».
  const rowsOnly = out.replace(/<select[\s\S]*?<\/select>/g, '');
  const count = (re) => (rowsOnly.match(re) || []).length;
  // Cada estado aparece una sola vez: en su pastilla de color.
  assert.equal(count(/Sin vencimiento/g), 1);
  assert.doesNotMatch(rowsOnly, /· sin vencimiento/);
  assert.equal(count(/Vence pronto/g), 1);
  assert.doesNotMatch(rowsOnly, /· vence pronto/);
  assert.equal(count(/>Vencida</g), 1);
  assert.doesNotMatch(rowsOnly, /vencida el/);
  // La fecha normal va en la pastilla; el texto deja días y meses.
  const normalDate = new Date(at(60)).toLocaleDateString('es-CL');
  assert.equal(count(new RegExp(normalDate.replace(/[-/]/g, '[-/]'), 'g')), 1);
  assert.match(out, /quedan 60 días · 3 meses/);
  // Botones cortos en una línea, con confirmación al quitar.
  assert.match(out, />Poner</);
  assert.doesNotMatch(out, />Poner vencimiento</);
  assert.match(out, />Quitar</);
  assert.doesNotMatch(out, />Quitar acceso</);
  assert.match(out, /onsubmit="return confirm\('¿Quitar el acceso de /);
});

test('pausa: apaga el overlay, congela el vencimiento y reanudar corre la fecha', async () => {
  const { grantAccess, pauseAccess, resumeAccess, renewAccess, checkExpirations, hasAccess, createOverlay, getOverlay, findByToken, listAccess } = require('../src/overlay');
  grantAccess('pausa-1', 'owner-1', 1, new Date('2026-12-19T12:00:00Z'));
  const record = createOverlay({ userId: 'pausa-1', player: { id: 'P-2', label: 'P#2' }, snapshots: { pc: snap({ general: {} }) } });
  assert.equal(hasAccess('pausa-1'), true);
  assert.ok(findByToken(record.token));

  const paused = pauseAccess('pausa-1', 'owner-1', new Date('2026-12-29T12:00:00Z'));
  assert.equal(paused.status, 'paused');
  assert.equal(hasAccess('pausa-1'), false);
  // El enlace deja de mostrar datos, pero el overlay y el historial quedan.
  assert.equal(findByToken(record.token), null);
  assert.ok(getOverlay('pausa-1'));
  // Pausar de nuevo no mueve la fecha de pausa.
  assert.equal(pauseAccess('pausa-1', 'owner-1', new Date('2027-01-05T12:00:00Z')).pausedAt, '2026-12-29T12:00:00.000Z');

  // Ni aviso ni corte mientras está pausada, aunque pase su vencimiento.
  const avisos = [];
  const r = await checkExpirations({ now: new Date('2027-03-01T12:00:00Z'), notify: async (x) => avisos.push(x) });
  assert.ok(!r.expired.includes('pausa-1'));
  assert.ok(!avisos.some((x) => x.userId === 'pausa-1'));
  assert.equal(listAccess().find((a) => a.userId === 'pausa-1').status, 'paused');

  // Reanudar 62 días después corre el vencimiento esos 62 días:
  // 2027-01-19 + 62 días = 2027-03-22, y quedan los 21 días que faltaban.
  const resumed = resumeAccess('pausa-1', 'owner-1', new Date('2027-03-01T12:00:00Z'));
  assert.equal(resumed.status, 'active');
  assert.equal(resumed.expiresAt, '2027-03-22T12:00:00.000Z');
  assert.equal(resumed.pausedAt, undefined);
  assert.equal(hasAccess('pausa-1'), true);
  assert.ok(findByToken(record.token));
  assert.equal(resumeAccess('pausa-1', 'owner-1'), null);

  // Renovar pausada suma al vencimiento congelado y sigue pausada.
  pauseAccess('pausa-1', 'owner-1', new Date('2027-03-02T12:00:00Z'));
  const renewed = renewAccess('pausa-1', 1, 'owner-1', new Date('2027-05-01T12:00:00Z'));
  assert.equal(renewed.status, 'paused');
  assert.equal(renewed.expiresAt, '2027-04-22T12:00:00.000Z');
  assert.equal(hasAccess('pausa-1'), false);
});

test('pausa sin vencimiento sigue sin vencimiento al reanudar', async () => {
  const { grantAccess, pauseAccess, resumeAccess, checkExpirations, hasAccess, listAccess } = require('../src/overlay');
  grantAccess('pausa-libre', 'owner-1', 'none', new Date('2026-12-19T12:00:00Z'));
  pauseAccess('pausa-libre', 'owner-1', new Date('2026-12-20T12:00:00Z'));
  assert.equal(hasAccess('pausa-libre'), false);
  const r = await checkExpirations({ now: new Date('2030-01-01T00:00:00Z') });
  assert.ok(!r.expired.includes('pausa-libre'));
  const resumed = resumeAccess('pausa-libre', 'owner-1', new Date('2027-06-01T12:00:00Z'));
  assert.equal(resumed.expiresAt, undefined);
  assert.equal(hasAccess('pausa-libre'), true);
  assert.equal(listAccess().find((a) => a.userId === 'pausa-libre').status, 'active');
  // No se pausa a quien no tiene acceso ni a una vencida.
  assert.equal(pauseAccess('nadie-1', 'owner-1'), null);
});

test('panel: fila pausada con pastilla, Reanudar y conteo aparte', async () => {
  process.env.CLIENT_ID = '123456789012345678';
  process.env.DISCORD_CLIENT_SECRET = 'secreto-de-prueba';
  process.env.ADMIN_SESSION_SECRET = 'secreto-de-prueba';
  process.env.ADMIN_REDIRECT_URI = 'https://example.test/admin/callback';
  delete process.env.DISCORD_TOKEN;
  delete require.cache[require.resolve('../src/admin')];
  const { createAdminHandler, makeSession } = require('../src/admin');
  const day = 86400000;
  const calls = [];
  const handler = createAdminHandler({
    // Una sola base de tiempo: con Date.now() por fecha, la diferencia
    // pasa de 9 días por milisegundos y el conteo sube a 10 según la hora.
    listAccess: () => {
      const now = Date.now();
      return [
        { userId: '555555555555555555', status: 'paused', pausedAt: new Date(now - 10 * day).toISOString(), expiresAt: new Date(now - 1 * day).toISOString(), months: 1 },
        { userId: '666666666666666666', expiresAt: new Date(now + 30 * day).toISOString(), months: 1 },
      ];
    },
    grantAccess: () => true,
    renewAccess: () => ({ expiresAt: null }),
    pauseAccess: (id) => { calls.push(['pause', id]); return { status: 'paused' }; },
    resumeAccess: (id) => { calls.push(['resume', id]); return { status: 'active', expiresAt: null }; },
    revokeAccess: () => ({ hadAccess: true, hadOverlay: false }),
    getOverlay: () => ({ player: { label: 'P#2' } }),
    listRequests: () => [],
    resolveRequest: () => null,
  });
  const cookie = `athena_admin=${encodeURIComponent(makeSession(process.env.OVERLAY_OWNER_ID))}`;
  async function call(method, path, body, headers = {}) {
    let out = '';
    let status = 0;
    const req = { method, headers: { cookie, ...headers }, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(body); } };
    const res = { writeHead(code) { status = code; }, end(chunk) { out = chunk || ''; } };
    await handler(req, res, new URL(`https://example.test${path}`));
    return { status, out };
  }
  const page = await call('GET', '/admin?partial=1');
  assert.match(page.out, /<span class="pill paused">Pausada<\/span>/);
  assert.match(page.out, /overlay pausado/);
  // Días congelados: vencía 9 días después de pausar, no «vencida».
  assert.match(page.out, /quedan 9 días congelados/);
  assert.doesNotMatch(page.out, />Vencida</);
  assert.match(page.out, /name="action" value="resume"/);
  assert.match(page.out, />Reanudar</);
  assert.match(page.out, /name="action" value="pause"/);
  assert.match(page.out, />Pausar</);
  assert.match(page.out, /<span>Pausadas<\/span><strong>1<\/strong>/);
  // La pausada no cuenta como autorizada activa ni overlay activo.
  assert.match(page.out, /<span>Personas autorizadas<\/span><strong>1<\/strong>/);
  assert.match(page.out, /<span>Overlays activos<\/span><strong>1<\/strong>/);
  const csrf = page.out.match(/name="csrf" value="([^"]+)"/)[1];
  const post = await call('POST', '/admin/access',
    new URLSearchParams({ csrf, action: 'resume', user_id: '555555555555555555' }).toString(),
    { 'x-admin-fetch': '1' });
  assert.equal(post.status, 200);
  assert.equal(JSON.parse(post.out).ok, true);
  assert.deepEqual(calls, [['resume', '555555555555555555']]);
});
