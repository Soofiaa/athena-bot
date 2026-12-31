const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
process.env.OVERLAY_DATA_FILE = `/tmp/athena-historial-test-${process.pid}.json`;
process.env.OVERLAY_OWNER_ID = 'owner-1';
const overlay = require('../src/overlay');
const { snapshotFrom, applySnapshot, displayData, createOverlay, refreshOverlay, refreshAll } = overlay;
const { statusLines } = require('../src/commands/overlay');

// Historial de competitivas: contar bien y no inventar ni perder partidas.
// Los perfiles de test/fixtures son respuestas reales de OverFast
// (31-12-2026) sin nombre, imágenes ni identificadores, con la fecha corrida.
const perfil = (nombre) => JSON.parse(fs.readFileSync(`${__dirname}/fixtures/${nombre}.json`, 'utf8'));
const PC_Y_CONSOLA = 'perfil-pc-y-consola';
const REPARTIDA = 'perfil-partida-repartida';
const SIN_COMPETITIVAS = 'perfil-sin-competitivas';
const ROLES = { ana: 'support', kiriko: 'support', mercy: 'support', sombra: 'support', dva: 'tank', reinhardt: 'tank', orisa: 'tank', winston: 'tank', sigma: 'tank' };

test.after(() => {
  for (const suffix of ['', '.bak', '.tmp']) fs.rmSync(process.env.OVERLAY_DATA_FILE + suffix, { force: true });
});

// Perfil mínimo con la misma forma que los reales. t = [jugadas, ganadas, perdidas, segundos]
const juego = ([played, won, lost, time]) => [{
  category: 'game',
  stats: [
    { key: 'games_played', value: played }, { key: 'games_won', value: won },
    { key: 'games_lost', value: lost }, { key: 'time_played', value: time },
  ],
}];
function foto(season, total, heroes = {}) {
  return snapshotFrom({
    summary: { username: 'Nombre', last_updated_at: 1798400000, competitive: { pc: { season } } },
    stats: { pc: { competitive: { career_stats: {
      'all-heroes': juego(total),
      ...Object.fromEntries(Object.entries(heroes).map(([k, v]) => [k, juego(v)])),
    } } } },
  }, 'pc', ROLES);
}
const vacia = () => snapshotFrom({ summary: { username: 'Nombre', competitive: null }, stats: null }, 'pc', ROLES);
const HEROES = { ana: [7, 3, 4, 5000], kiriko: [6, 3, 3, 4000] };
const base = () => foto(26, [13, 6, 7, 9000], HEROES);
const conUnaMas = () => foto(26, [14, 7, 7, 9600], { ...HEROES, ana: [8, 4, 4, 5600] });
const vieja = { hero: 'mercy', result: 'draw', source: 'auto', pending: false };
const nuevo = (snapshot) => ({ userId: '1', player: { id: 'x' }, platform: 'pc', role: 'support', autoRole: true, snapshot, matches: [{ ...vieja }] });
const franja = (r) => r.matches.map((m) => `${m.hero}:${m.result}`);
const barra = (r) => { const t = displayData(r).seasonTotals; return [t.played, t.won, t.lost, t.draws]; };
const aplicar = (r, ...fotos) => fotos.map((f) => applySnapshot(r, f).added);

// Quita al perfil una partida: así era justo antes de jugarla.
function antesDe(nombre, plataforma, cambios) {
  const p = perfil(nombre);
  const stats = p.stats[plataforma].competitive.career_stats;
  for (const [hero, resta] of Object.entries(cambios)) {
    for (const s of stats[hero][0].stats) s.value -= resta[s.key] || 0;
  }
  return p;
}

test('real: con PC y consola solo cuenta la plataforma elegida y guarda la otra aparte', () => {
  const pc = snapshotFrom(perfil(PC_Y_CONSOLA), 'pc');
  assert.deepEqual([pc.general.played, pc.general.won, pc.general.lost], [12, 6, 6]);
  assert.equal(pc.season, 26);
  assert.equal(pc.heroes.dva, undefined);
  assert.deepEqual(pc.other, { platform: 'console', season: null, played: 2, won: 0, lost: 2, heroes: ['dva', 'lucio'] });
  const consola = snapshotFrom(perfil(PC_Y_CONSOLA), 'console');
  assert.deepEqual([consola.general.played, consola.general.won, consola.general.lost], [2, 0, 2]);
});

test('real: el total oficial incluye la partida que ningún héroe suma', () => {
  const s = snapshotFrom(perfil(REPARTIDA), 'pc');
  const porHeroe = Object.values(s.heroes).reduce((n, h) => n + h.played, 0);
  assert.equal(porHeroe, 3);
  assert.deepEqual([s.general.played, s.general.won, s.general.lost], [4, 2, 2]);
});

test('real: partida repartida entre varios héroes entra una vez, con el de más tiempo', () => {
  const antes = antesDe(REPARTIDA, 'pc', {
    'all-heroes': { games_played: 1, games_won: 1, time_played: 1652 },
    reinhardt: { time_played: 477 }, orisa: { time_played: 438 }, winston: { time_played: 425 },
    sombra: { time_played: 239 }, sigma: { time_played: 73 },
  });
  const r = nuevo(snapshotFrom(antes, 'pc', ROLES));
  assert.deepEqual(aplicar(r, snapshotFrom(perfil(REPARTIDA), 'pc', ROLES)), [1]);
  assert.deepEqual(franja(r), ['mercy:draw', 'reinhardt:win']);
  assert.equal(r.role, 'tank');
});

test('tanda: la partida repartida no le quita el héroe a las que sí lo tienen', () => {
  const r = nuevo(base());
  aplicar(r, foto(26, [15, 7, 8, 10300], { ...HEROES, kiriko: [7, 3, 4, 4600], dva: [0, 0, 0, 400], winston: [0, 0, 0, 300] }));
  assert.deepEqual(franja(r).slice(1), ['dva:win', 'kiriko:loss']);
});

test('empate: jugada sin ganar ni perder sale como empate', () => {
  const r = nuevo(base());
  aplicar(r, foto(26, [14, 6, 7, 9600], { ...HEROES, ana: [8, 3, 4, 5600] }));
  assert.deepEqual(franja(r).slice(1), ['ana:draw']);
  assert.deepEqual(barra(r), [14, 6, 7, 1]);
});

test('primera lectura tras actualizar Athena: fija el punto de partida sin crear ni borrar', () => {
  const guardadaAntes = {
    season: 26, username: 'x', ranks: {}, at: '2026-12-31T00:00:00.000Z', roles: {},
    general: { played: 1, won: 0, lost: 1, time: 900 }, heroes: {},
  };
  const r = nuevo(guardadaAntes);
  assert.deepEqual(aplicar(r, base()), [0]);
  assert.deepEqual(franja(r), ['mercy:draw']);
  assert.deepEqual(barra(r), [13, 6, 7, 0]);
  assert.deepEqual(aplicar(r, conUnaMas()), [1]);
});

test('primera lectura tras actualizar Athena, si llega vacía: espera una buena', () => {
  const r = nuevo({ season: 26, ranks: {}, general: { played: 13, won: 6, lost: 7 }, heroes: {}, roles: {} });
  assert.deepEqual(aplicar(r, vacia(), base()), [0, 0]);
  assert.deepEqual(franja(r), ['mercy:draw']);
});

test('perfil vacío que vuelve: conserva barra y franja, y no inventa partidas', () => {
  const r = nuevo(base());
  assert.deepEqual(aplicar(r, vacia(), vacia()), [0, 0]);
  assert.deepEqual(barra(r), [13, 6, 7, 0]);
  assert.equal(r.ignored.reason, 'vacio');
  assert.deepEqual(aplicar(r, base()), [0]);
  assert.equal(r.ignored, null);
  assert.deepEqual(aplicar(r, vacia(), conUnaMas()), [0, 1]);
  assert.deepEqual(franja(r), ['mercy:draw', 'ana:win']);
});

test('activado con el perfil vacío: la primera lectura con datos solo fija el punto de partida', () => {
  const r = nuevo(vacia());
  assert.deepEqual(aplicar(r, base(), conUnaMas()), [0, 1]);
});

test('real: perfil sin competitivas en PC se reconoce como vacío', () => {
  const s = snapshotFrom(perfil(SIN_COMPETITIVAS), 'pc');
  assert.equal(s.empty, true);
  assert.equal(s.other.played, 64);
});

test('total que baja y se corrige no crea partidas', () => {
  const r = nuevo(base());
  const baja = () => foto(26, [12, 6, 6, 8900], { ...HEROES, ana: [6, 3, 3, 4900] });
  assert.deepEqual(aplicar(r, baja(), baja(), base()), [0, 0, 0]);
  assert.deepEqual(aplicar(r, conUnaMas()), [1]);
  assert.deepEqual(franja(r), ['mercy:draw', 'ana:win']);
});

test('total que baja y se recupera por partes no crea partidas', () => {
  const r = nuevo(base());
  assert.deepEqual(aplicar(r, foto(26, [4, 2, 2, 3000]), foto(26, [9, 4, 5, 6000]), base()), [0, 0, 0]);
});

test('total corregido para siempre: la siguiente partida real sí entra', () => {
  const r = nuevo(base());
  const bajo = { ...HEROES, ana: [6, 3, 3, 4900] };
  assert.deepEqual(aplicar(r, foto(26, [12, 6, 6, 8900], bajo), foto(26, [13, 7, 6, 9500], { ...bajo, kiriko: [7, 4, 3, 4600] })), [0, 1]);
  assert.deepEqual(franja(r), ['mercy:draw', 'kiriko:win']);
});

test('derrota corregida a victoria con el mismo total: cambia la barra, no la franja', () => {
  const r = nuevo(base());
  assert.deepEqual(aplicar(r, foto(26, [13, 7, 6, 9000], HEROES)), [0]);
  assert.deepEqual(barra(r), [13, 7, 6, 0]);
});

const T27 = () => foto(27, [2, 1, 1, 1200], { ana: [1, 1, 0, 700], kiriko: [1, 0, 1, 500] });

test('temporada nueva: limpia la anterior y conserva sus primeras partidas', () => {
  const r = nuevo(base());
  const result = applySnapshot(r, T27());
  assert.deepEqual([result.reset, result.added], [true, 2]);
  assert.deepEqual(franja(r), ['ana:win', 'kiriko:loss']);
  assert.deepEqual(barra(r), [2, 1, 1, 0]);
});

test('temporada nueva con totales de la anterior: espera los nuevos', () => {
  const r = nuevo(base());
  assert.deepEqual(aplicar(r, foto(27, [13, 6, 7, 9000], HEROES)), [0]);
  assert.deepEqual([franja(r), r.snapshot.season, r.ignored.reason], [['mercy:draw'], 26, 'temporada']);
  assert.deepEqual(aplicar(r, T27()), [2]);
  assert.deepEqual(franja(r), ['ana:win', 'kiriko:loss']);
});

test('totales nuevos antes que el número de temporada: no se pierden', () => {
  const r = nuevo(base());
  aplicar(r, foto(26, [2, 1, 1, 1200], { ana: [1, 1, 0, 700], kiriko: [1, 0, 1, 500] }), T27());
  assert.deepEqual(franja(r), ['ana:win', 'kiriko:loss']);
});

for (const [nombre, valor] of [['nulo', null], ['0', 0]]) {
  test(`temporada ${nombre}: se mantiene la última válida y no borra nada`, () => {
    const r = nuevo(base());
    assert.deepEqual(aplicar(r, foto(valor, [13, 6, 7, 9000], HEROES)), [0]);
    assert.equal(r.snapshot.season, 26);
    assert.deepEqual(aplicar(r, base()), [0]);
    assert.deepEqual(franja(r), ['mercy:draw']);
  });

  test(`temporada ${nombre} y después la 27: limpia y conserva las primeras partidas`, () => {
    const r = nuevo(base());
    aplicar(r, foto(valor, [13, 6, 7, 9000], HEROES), T27());
    assert.deepEqual([franja(r), r.snapshot.season], [['ana:win', 'kiriko:loss'], 27]);
  });
}

test('temporada nula mientras juega: la partida entra igual', () => {
  const r = nuevo(base());
  const sinNumero = conUnaMas();
  sinNumero.season = null;
  assert.deepEqual(aplicar(r, sinNumero, conUnaMas()), [1, 0]);
});

test('temporada anterior a la guardada: lectura vieja, no borra ni inventa', () => {
  const r = nuevo(T27());
  assert.deepEqual(aplicar(r, base(), T27()), [0, 0]);
  assert.deepEqual(franja(r), ['mercy:draw']);
});

// 6v6 por rol: al jugarla, el perfil pasa a un total aparte y su temporada
// deja de decir 26 y dice 2666. Al volver a 5v5 regresa el total normal.
const seisV = (total, heroes) => foto(2666, total, heroes);
const SEIS = () => seisV([5, 3, 2, 4000], { ana: [5, 3, 2, 4000] });
const SEIS_MAS = () => seisV([6, 4, 2, 4700], { ana: [5, 3, 2, 4000], kiriko: [1, 1, 0, 700] });

test('real: 2666 es la temporada 26 en 6v6 por rol', () => {
  const s = snapshotFrom(perfil(SIN_COMPETITIVAS), 'console', ROLES);
  assert.deepEqual([s.season, s.mode, s.oddSeason, s.general.played], [26, '6v6', null, 64]);
});

test('6v6: la primera lectura suma a la barra sin inventar partidas en la franja', () => {
  const r = nuevo(base());
  assert.deepEqual(aplicar(r, SEIS()), [0]);
  assert.deepEqual([franja(r), barra(r), displayData(r).season, r.ignored], [['mercy:draw'], [18, 9, 9, 0], 26, null]);
});

test('6v6: las siguientes entran, y alternar con 5v5 no pierde ni duplica', () => {
  const r = nuevo(base());
  assert.deepEqual(aplicar(r, SEIS(), SEIS_MAS(), conUnaMas(), SEIS_MAS(), conUnaMas()), [0, 1, 1, 0, 0]);
  assert.deepEqual(franja(r), ['mercy:draw', 'kiriko:win', 'ana:win']);
  assert.deepEqual(barra(r), [20, 11, 9, 0]);
});

test('6v6: activado mientras el perfil muestra esa cola, el 5v5 se suma al aparecer', () => {
  const r = nuevo(SEIS());
  assert.deepEqual(aplicar(r, base(), conUnaMas()), [0, 1]);
  assert.deepEqual(barra(r), [19, 10, 9, 0]);
});

test('6v6: si cambia el número pero no los totales, espera', () => {
  const r = nuevo(base());
  assert.deepEqual(aplicar(r, seisV([13, 6, 7, 9000], HEROES)), [0]);
  assert.deepEqual([barra(r), r.ignored.reason], [[13, 6, 7, 0], 'temporada']);
});

test('6v6: perfil vacío, total que baja y temporada nula siguen protegidos', () => {
  const r = nuevo(base());
  const nula = SEIS_MAS();
  nula.season = null;
  nula.mode = null;
  assert.deepEqual(aplicar(r, SEIS(), vacia(), seisV([4, 2, 2, 3500], { ana: [4, 2, 2, 3500] }), SEIS(), nula, SEIS_MAS()), [0, 0, 0, 0, 1, 0]);
  assert.deepEqual(barra(r), [19, 10, 9, 0]);
});

test('6v6: la temporada nueva borra los dos totales y conserva sus primeras partidas', () => {
  const r = nuevo(base());
  aplicar(r, SEIS(), T27());
  assert.deepEqual([franja(r), barra(r)], [['ana:win', 'kiriko:loss'], [2, 1, 1, 0]]);
});

test('número de temporada desconocido: no borra ni mezcla', () => {
  const r = nuevo(base());
  assert.deepEqual(aplicar(r, foto(2671, [64, 38, 26, 39650])), [0]);
  assert.deepEqual([franja(r), barra(r), r.ignored.reason], [['mercy:draw'], [13, 6, 7, 0], 'especial']);
  assert.deepEqual(aplicar(r, conUnaMas()), [1]);
});

test('manual pendiente: una lectura ignorada no la toca y la buena la confirma sin duplicar', () => {
  const r = nuevo(base());
  r.matches.push({ id: 'm', hero: 'ana', result: 'win', source: 'manual', pending: true });
  aplicar(r, vacia());
  assert.equal(r.matches[1].pending, true);
  aplicar(r, conUnaMas());
  assert.deepEqual([franja(r), r.matches[1].pending], [['mercy:draw', 'ana:win'], false]);
});

// ---- Consulta y cadencia ----

test('una sola consulta por persona y la revisión cada 10 minutos descarga siempre', async (t) => {
  let now = Date.parse('2027-01-01T00:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(String(url).replace('https://overfast-api.tekrop.fr', ''));
    now += 700; // lo que demora la fuente: con caché de 10 min se saltaba una de cada dos
    return Response.json(String(url).includes('/heroes') ? [{ key: 'ana', role: 'support' }] : perfil(PC_Y_CONSOLA));
  });
  const record = createOverlay({ userId: 'owner-1', player: { id: 'Nombre-1234', label: 'Nombre#1234' }, snapshot: base() });
  const inicio = now;
  for (let i = 0; i < 6; i++) {
    now = Math.max(now, inicio + i * 10 * 60 * 1000);
    await refreshAll();
  }
  assert.deepEqual(urls.filter((u) => u.startsWith('/players')), Array(6).fill('/players/Nombre-1234?gamemode=competitive'));
  assert.equal(record.lastError, null);
});

test('si la lista de héroes falla, el historial se actualiza igual', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2027-02-01T00:00:00Z'));
  t.mock.method(globalThis, 'fetch', async (url) => (String(url).includes('/heroes')
    ? new Response('{}', { status: 503 }) : Response.json(perfil(PC_Y_CONSOLA))));
  const record = createOverlay({ userId: 'owner-1', player: { id: 'Otra-1234', label: 'Otra#1234' }, snapshot: vacia() });
  const result = await refreshOverlay(record);
  assert.equal(result.error, undefined);
  assert.deepEqual(barra(record), [12, 6, 6, 0]);
});

// ---- /overlay estado ----

const estado = (r) => statusLines(r, { dva: { name: 'D.Va' }, lucio: { name: 'Lúcio' } }).join('\n');

test('estado: dice cuándo actualizó Blizzard, qué falta y avisa de la cola 6v6', () => {
  const s = snapshotFrom(perfil(PC_Y_CONSOLA), 'pc');
  const texto = estado(nuevo(s));
  const epoch = perfil(PC_Y_CONSOLA).summary.last_updated_at;
  assert.match(texto, new RegExp(`<t:${epoch}:f>`));
  assert.match(texto, /falta que Blizzard/);
  assert.match(texto, /6v6 por rol también cuenta/);
  assert.match(texto, /es Blizzard quien no la muestra/);
  assert.doesNotMatch(texto, /Datos al día/);
});

test('estado: con 6v6 publicado muestra el desglose en vez del aviso', () => {
  const r = nuevo(base());
  aplicar(r, SEIS());
  assert.match(estado(r), /5v5 \(6G · 7P\) y 6v6 por rol \(3G · 2P\)/);
  assert.doesNotMatch(estado(r), /quien no la muestra/);
});

test('estado: las partidas del otro cajón se muestran, no se descartan en silencio', () => {
  const texto = estado(nuevo(snapshotFrom(perfil(PC_Y_CONSOLA), 'pc')));
  assert.match(texto, /2 competitivas en consola \(0G · 2P: D\.Va, Lúcio\)/);
  assert.match(texto, /no se suman/);
  assert.doesNotMatch(estado(nuevo(base())), /en consola/);
  assert.match(estado(nuevo(snapshotFrom(perfil(REPARTIDA), 'pc'))), /1 competitiva en consola .*de la temporada 14\..*no se suma\./);
});

test('estado: explica las lecturas ignoradas, los errores y la fecha desconocida', () => {
  const r = nuevo(base());
  applySnapshot(r, vacia());
  assert.match(estado(r), /sin competitivas/);
  r.ignored = null;
  r.snapshot.publishedAt = null;
  assert.match(estado(r), /no informa cuándo/);
  r.lastError = 'HTTP 503';
  assert.match(estado(r), /Última lectura falló \(HTTP 503\)/);
  assert.ok(estado(r).length < 2000);
});

test('el aviso va solo en el comando: los datos del widget no cambian de forma', () => {
  const claves = Object.keys(displayData(nuevo(snapshotFrom(perfil(PC_Y_CONSOLA), 'pc'))));
  assert.deepEqual(claves, ['username', 'season', 'role', 'liveHero', 'lang', 'unranked', 'roleLabel', 'rank', 'seasonTotals', 'last10', 'emptyCells', 'updatedAt']);
});
