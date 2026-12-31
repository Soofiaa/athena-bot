const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { spawnSync } = require('child_process');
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
const RANGOS = {
  pc: { support: { division: 'gold', tier: 2 } },
  console: { support: { division: 'diamond', tier: 4 }, tank: { division: 'silver', tier: 1 } },
};
const juego = ([played, won, lost, time]) => [{
  category: 'game',
  stats: [
    { key: 'games_played', value: played }, { key: 'games_won', value: won },
    { key: 'games_lost', value: lost }, { key: 'time_played', value: time },
  ],
}];
const foto = (season, total, heroes) => en('pc', season, total, heroes);
function en(platform, season, total, heroes = {}) {
  return snapshotFrom({
    summary: { username: 'Nombre', last_updated_at: 1798400000, competitive: { [platform]: { season, ...RANGOS[platform] } } },
    stats: { [platform]: { competitive: { career_stats: {
      'all-heroes': juego(total),
      ...Object.fromEntries(Object.entries(heroes).map(([k, v]) => [k, juego(v)])),
    } } } },
  }, platform, ROLES);
}
const vacia = () => snapshotFrom({ summary: { username: 'Nombre', competitive: null }, stats: null }, 'pc', ROLES);
const HEROES = { ana: [7, 3, 4, 5000], kiriko: [6, 3, 3, 4000] };
const base = () => foto(26, [13, 6, 7, 9000], HEROES);
const conUnaMas = () => foto(26, [14, 7, 7, 9600], { ...HEROES, ana: [8, 4, 4, 5600] });
const vieja = { hero: 'mercy', result: 'draw', source: 'auto', pending: false };
const nuevo = (snapshot) => ({ userId: '1', player: { id: 'x' }, platform: 'pc', role: 'support', autoRole: true, snapshot, matches: [{ ...vieja }] });
const franja = (r) => r.matches.map((m) => `${m.hero}:${m.result}`);
const barra = (r) => { const t = displayData(r).seasonTotals; return [t.played, t.won, t.lost, t.draws]; };
const aplicar = (r, ...fotos) => fotos.map((f) => applySnapshot(r, { pc: f }).added);

// PC y consola juntos, como llegan de una lectura del perfil.
const consola = (total, season = 26) => en('console', season, total, { kiriko: total });
const leer = (r, pc, c) => applySnapshot(r, { pc, console: c }).added;
let personas = 0;
const crear = (pc, c, extra = {}) => createOverlay({ userId: `p-${++personas}`, player: { id: `P-${personas}` }, snapshots: { pc, console: c }, ...extra });
const creado = (nombre) => crear(...['pc', 'console'].map((p) => snapshotFrom(perfil(nombre), p, ROLES)));

// Quita al perfil una partida: así era justo antes de jugarla.
function antesDe(nombre, plataforma, cambios) {
  const p = perfil(nombre);
  const stats = p.stats[plataforma].competitive.career_stats;
  for (const [hero, resta] of Object.entries(cambios)) {
    for (const s of stats[hero][0].stats) s.value -= resta[s.key] || 0;
  }
  return p;
}

test('real: PC y consola se leen por separado del mismo perfil', () => {
  const pc = snapshotFrom(perfil(PC_Y_CONSOLA), 'pc');
  assert.deepEqual([pc.general.played, pc.general.won, pc.general.lost], [12, 6, 6]);
  assert.equal(pc.season, 26);
  assert.equal(pc.heroes.dva, undefined);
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
  const corregido = () => foto(26, [12, 6, 6, 8900], bajo);
  const jugada = () => foto(26, [13, 7, 6, 9500], { ...bajo, kiriko: [7, 4, 3, 4600] });
  assert.deepEqual(aplicar(r, corregido(), corregido(), jugada()), [0, 0, 1]);
  assert.deepEqual(franja(r), ['mercy:draw', 'kiriko:win']);
  // Si llega en la misma espera no se puede distinguir de una corrección: solo la barra.
  const junto = nuevo(base());
  assert.deepEqual(aplicar(junto, corregido(), jugada()), [0, 0]);
  assert.deepEqual([franja(junto), barra(junto)], [['mercy:draw'], [13, 7, 6, 0]]);
});

test('derrota corregida a victoria con el mismo total: cambia la barra, no la franja', () => {
  const r = nuevo(base());
  assert.deepEqual(aplicar(r, foto(26, [13, 7, 6, 9000], HEROES)), [0]);
  assert.deepEqual(barra(r), [13, 7, 6, 0]);
});

const T27 = () => foto(27, [2, 1, 1, 1200], { ana: [1, 1, 0, 700], kiriko: [1, 0, 1, 500] });

test('temporada nueva: limpia la anterior y conserva sus primeras partidas', () => {
  const r = nuevo(base());
  const result = applySnapshot(r, { pc: T27() });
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

// ---- PC y consola en una sola barra ----

const C5 = () => consola([5, 3, 2, 4000]);
const antigua = (total, season) => en('console', season, total, { tracer: total });
const C6 = () => consola([6, 4, 2, 4700]);
const nada = () => snapshotFrom({ summary: { competitive: null }, stats: null }, 'console', ROLES);

test('real: suma solo los cajones de la temporada actual, sea cual sea la plataforma', () => {
  const de = (nombre) => { const r = creado(nombre); return [barra(r), displayData(r).season, franja(r)]; };
  assert.deepEqual(de(PC_Y_CONSOLA), [[12, 6, 6, 0], 26, []]); // consola del Overwatch original
  assert.deepEqual(de(REPARTIDA), [[4, 2, 2, 0], 26, []]); // consola de la temporada 14
  assert.deepEqual(de(SIN_COMPETITIVAS), [[64, 38, 26, 0], 26, []]); // solo consola, en 2666
});

test('overlay ya activado: el segundo cajón suma sin tocar franja, enlace ni ajustes', () => {
  const r = { ...nuevo(base()), token: 'enlace', readerKeyHash: 'lector', lang: 'en' };
  assert.equal(leer(r, base(), C5()), 0);
  assert.deepEqual([franja(r), barra(r)], [['mercy:draw'], [18, 9, 9, 0]]);
  assert.deepEqual([r.token, r.readerKeyHash, r.lang, r.platform], ['enlace', 'lector', 'en', 'pc']);
});

test('overlay ya activado en consola: su cajón sigue comparándose con consola', () => {
  const r = { ...nuevo(C5()), platform: 'console' };
  assert.equal(leer(r, base(), C6()), 1);
  assert.deepEqual([franja(r), barra(r)], [['mercy:draw', 'kiriko:win'], [19, 10, 9, 0]]);
});

test('alternar entre los cuatro cajones no pierde ni duplica', () => {
  const r = crear(base(), C5());
  const S6 = () => consola([2, 1, 1, 1500], 2666);
  const S6mas = () => consola([3, 1, 2, 2200], 2666);
  const pasos = [
    [conUnaMas(), C5()], [conUnaMas(), C6()], [SEIS(), C6()], [SEIS_MAS(), S6()],
    [conUnaMas(), S6mas()], [SEIS_MAS(), C6()], [conUnaMas(), S6mas()],
  ];
  assert.deepEqual(pasos.map(([p, c]) => leer(r, p, c)), [1, 1, 0, 1, 1, 0, 0]);
  assert.deepEqual(franja(r), ['ana:win', 'kiriko:win', 'kiriko:win', 'kiriko:loss']);
  assert.deepEqual(barra(r), [14 + 6 + 6 + 3, 7 + 4 + 4 + 1, 7 + 2 + 2 + 2, 0]);
});

test('una partida de PC y otra de consola en la misma lectura entran las dos', () => {
  const r = crear(base(), C5());
  assert.equal(leer(r, conUnaMas(), C6()), 2);
  assert.deepEqual(franja(r), ['ana:win', 'kiriko:win']);
});

for (const [caso, antes] of [
  ['de la temporada 14', () => antigua([1, 1, 0, 246], 14)],
  ['del Overwatch original', () => antigua([2, 0, 2, 1190], 0)],
  ['de la temporada 14 en 6v6', () => antigua([4, 2, 2, 3000], 1466)],
]) {
  test(`cajón ${caso}: no suma, y al llegar a la actual entran sus partidas`, () => {
    const r = crear(base(), antes());
    assert.deepEqual(barra(r), [13, 6, 7, 0]);
    const cinco = [...Array(3).fill('kiriko:win'), ...Array(2).fill('kiriko:loss')];
    assert.deepEqual([leer(r, base(), C5()), franja(r), barra(r)], [5, cinco, [18, 9, 9, 0]]);
    assert.deepEqual([leer(r, base(), C6()), franja(r)], [1, [...cinco, 'kiriko:win']]);
  });
}

test('cajón antiguo que estrena número con los mismos totales: espera los nuevos', () => {
  for (const vieja of [0, 14]) {
    const r = crear(base(), consola([2, 0, 2, 1190], vieja));
    leer(r, base(), consola([2, 0, 2, 1190], 26));
    assert.deepEqual([barra(r), r.second.ignored.reason], [[13, 6, 7, 0], 'temporada']);
    leer(r, base(), consola([1, 1, 0, 600]));
    assert.deepEqual([barra(r), r.second.ignored], [[14, 7, 7, 0], null]);
  }
});

test('partidas nuevas en un cajón antiguo no llegan a la franja', () => {
  const r = crear(base(), consola([1, 1, 0, 246], 14));
  assert.equal(leer(r, base(), consola([2, 2, 0, 900], 14)), 0);
  assert.deepEqual(barra(r), [13, 6, 7, 0]);
});

test('temporada nueva desde PC: la consola deja de sumar hasta alcanzarla', () => {
  const r = crear(base(), C5());
  leer(r, conUnaMas(), C5());
  assert.equal(leer(r, T27(), C5()), 2);
  assert.deepEqual([franja(r), barra(r)], [['ana:win', 'kiriko:loss'], [2, 1, 1, 0]]);
  assert.equal(leer(r, T27(), consola([1, 1, 0, 700], 27)), 1);
  assert.deepEqual([franja(r), barra(r)], [['ana:win', 'kiriko:loss', 'kiriko:win'], [3, 2, 1, 0]]);
});

test('temporada nueva desde consola: limpia la franja y entran sus primeras partidas', () => {
  const r = crear(base(), C5());
  leer(r, conUnaMas(), C5());
  assert.equal(leer(r, conUnaMas(), consola([1, 0, 1, 700], 27)), 1);
  assert.deepEqual([franja(r), barra(r), displayData(r).season], [['kiriko:loss'], [1, 0, 1, 0], 27]);
});

test('lectura vacía o número desconocido en un cajón no frena al otro', () => {
  for (const [mala, motivo] of [[nada(), 'vacio'], [consola([9, 9, 0, 9000], 2671), 'especial']]) {
    const r = crear(base(), C5());
    assert.equal(leer(r, conUnaMas(), mala), 1);
    assert.deepEqual([barra(r), r.second.ignored.reason, r.ignored], [[19, 10, 9, 0], motivo, null]);
    assert.equal(leer(r, conUnaMas(), C6()), 1);
  }
});

test('registrada a mano: si el cajón que entra ya la trae, no se suma dos veces', () => {
  const r = crear(base(), antigua([1, 1, 0, 246], 14));
  const manual = (result, at) => ({ id: result, hero: 'kiriko', result, source: 'manual', pending: true, at });
  r.matches.push(manual('win', '2026-01-01T00:00:00.000Z'), manual('loss', '2099-01-01T00:00:00.000Z'));
  leer(r, base(), C5());
  assert.deepEqual(r.matches.map((m) => m.pending), [false, true, false, false, false, false]); // la segunda es posterior a lo publicado
  assert.deepEqual([franja(r), barra(r)], [['kiriko:win', 'kiriko:loss', 'kiriko:win', 'kiriko:win', 'kiriko:loss', 'kiriko:loss'], [19, 9, 10, 0]]);
});

// Primeras partidas tras un reinicio de totales. La temporada 26 es un perfil
// real; la 25 está armada, porque el perfil de entonces no quedó guardado.
const real26 = () => snapshotFrom(perfil(REPARTIDA), 'pc', ROLES);
const diez = (season = 25) => foto(season, [10, 5, 5, 8000], { mercy: [4, 2, 2, 3000], dva: [6, 3, 3, 5000] });
const como = (s, season, horas = 0) => ({ ...s, season, at: new Date(Date.now() + horas * 3600000).toISOString() });
const CUATRO = ['mercy:win', 'reinhardt:win', 'dva:loss', 'dva:loss'];
const TOTAL = [4, 2, 2, 0];

for (const [caso, ...lecturas] of [
  ['el número llega junto con los totales', () => real26()],
  ['el total baja una lectura antes', () => como(real26(), 25), () => real26()],
  ['el total baja varias lecturas antes', () => como(real26(), 25), () => como(real26(), 25), () => como(real26(), 25), () => real26()],
  ['el número falta en la primera', () => como(real26(), null), () => real26()],
  ['el número llega antes que los totales', () => diez(26), () => real26()],
]) {
  test(`reinicio, ${caso}: entran las 4 primeras`, () => {
    const r = nuevo(diez());
    aplicar(r, ...lecturas.map((f) => f()));
    assert.deepEqual([franja(r), barra(r), displayData(r).season], [CUATRO, TOTAL, 26]);
    assert.deepEqual(aplicar(r, real26()), [0]); // repetir la lectura no agrega nada
  });
}

test('reinicio: con la primera baja la barra espera; con la segunda cambia, sin inventar', () => {
  const r = nuevo(diez());
  assert.deepEqual([aplicar(r, como(real26(), 25)), barra(r)], [[0], [10, 5, 5, 0]]);
  assert.match(statusLines(r).join('\n'), /espera otra lectura antes de cambiar tu barra/);
  assert.deepEqual([aplicar(r, como(real26(), 25)), barra(r), franja(r)], [[0], TOTAL, ['mercy:draw']]);
});

test('corrección de Blizzard sin cambio de temporada: nunca agrega partidas', () => {
  const baja = () => foto(26, [8, 4, 4, 6500], { mercy: [3, 2, 1, 2200], dva: [5, 2, 3, 4300] });
  for (const veces of [1, 2, 5]) {
    const r = nuevo(diez(26));
    aplicar(r, ...Array(veces).fill().map(baja), diez(26), diez(26));
    assert.deepEqual([franja(r), barra(r)], [['mercy:draw'], [10, 5, 5, 0]]);
  }
  const queda = nuevo(diez(26));
  aplicar(queda, baja(), baja(), baja());
  assert.deepEqual([franja(queda), barra(queda)], [['mercy:draw'], [8, 4, 4, 0]]);
});

test('número nuevo con las partidas antiguas más otra: espera un día y no las inventa', () => {
  const arrastre = (horas) => como(foto(26, [11, 6, 5, 8600], { mercy: [5, 3, 2, 3600], dva: [6, 3, 3, 5000] }), 26, horas);
  const r = nuevo(diez());
  assert.deepEqual([aplicar(r, arrastre(0), arrastre(23)), franja(r), barra(r)], [[0, 0], ['mercy:draw'], [10, 5, 5, 0]]);
  assert.match(statusLines(r).join('\n'), /parecen incluir partidas de la anterior/);
  assert.deepEqual([aplicar(r, arrastre(25)), franja(r), barra(r)], [[0], [], [11, 6, 5, 0]]);
  // Si los totales nuevos llegan durante la espera, entran.
  const llega = nuevo(diez());
  aplicar(llega, arrastre(0), real26());
  assert.deepEqual([franja(llega), barra(llega)], [CUATRO, TOTAL]);
  // Pocas partidas antiguas de un mismo héroe se confunden con esto: gana no inventar.
  const poca = crear(base(), consola([1, 1, 0, 246], 14));
  assert.deepEqual([leer(poca, base(), C5()), franja(poca), barra(poca)], [0, [], [13, 6, 7, 0]]);
  // La cola 6v6 nueva en la misma espera tampoco se cuenta dos veces.
  const cola = nuevo(diez());
  aplicar(cola, { ...arrastre(0), mode: '6v6' });
  assert.deepEqual([franja(cola), barra(cola)], [['mercy:draw'], [10, 5, 5, 0]]);
});

test('mismo número y total mayor, pero con héroes que perdieron tiempo: es un reinicio', () => {
  const r = nuevo(foto(25, [2, 1, 1, 1500], { ana: [2, 1, 1, 1500] }));
  assert.deepEqual(aplicar(r, como(real26(), 25), real26()), [0, 4]);
  assert.deepEqual(franja(r), CUATRO);
});

test('cada cola que alcanza la temporada trae sus partidas; la vista por primera vez, no', () => {
  const seis = (season, t) => foto(season, t, { ana: t });
  const r = nuevo(diez());
  aplicar(r, seis(2666, [2, 1, 1, 1300])); // estrena la temporada
  assert.deepEqual([franja(r), barra(r)], [['ana:win', 'ana:loss'], [2, 1, 1, 0]]);
  aplicar(r, real26());
  assert.deepEqual([franja(r), barra(r)], [['ana:win', 'ana:loss', ...CUATRO], [6, 3, 3, 0]]);
  const otra = nuevo(real26());
  aplicar(otra, seis(2666, [2, 1, 1, 1300]));
  assert.deepEqual([franja(otra), barra(otra)], [['mercy:draw'], [6, 3, 3, 0]]);
});

test('registrada a mano antes del reinicio: se confirma una sola vez; las antiguas se van', () => {
  const r = nuevo(diez());
  const manual = (hero, horas) => ({ id: hero, hero, result: 'win', source: 'manual', pending: true, at: new Date(Date.now() - horas * 3600000).toISOString() });
  r.matches.push(manual('ana', 72), manual('mercy', 5));
  aplicar(r, { ...real26(), publishedAt: new Date().toISOString() });
  assert.deepEqual([franja(r), barra(r), r.matches.some((m) => m.pending)], [CUATRO, TOTAL, false]);
});

test('héroe de una partida repartida: el porcentaje descarta a quien no ganó', () => {
  const s = real26();
  s.heroes.orisa.time = 900; // más tiempo que Reinhardt, pero sin victorias
  const r = nuevo(diez());
  aplicar(r, s);
  assert.deepEqual(franja(r), CUATRO);
  // Sin candidato posible queda sin héroe, no se inventa.
  const nadie = real26();
  for (const h of ['reinhardt', 'winston', 'sombra', 'sigma']) delete nadie.heroes[h];
  const q = nuevo(diez());
  aplicar(q, nadie);
  assert.deepEqual(franja(q), ['mercy:win', 'null:win', 'dva:loss', 'dva:loss']);
});

test('recuperar la franja: vista previa sin escribir, código, respaldo y sin duplicar', () => {
  const dir = fs.mkdtempSync('/tmp/athena-recuperar-');
  const file = `${dir}/overlay.json`;
  const correr = (...args) => spawnSync(process.execPath, [`${__dirname}/../src/recuperar-franja.js`, ...args], { env: { ...process.env, OVERLAY_DATA_FILE: file }, encoding: 'utf8' });
  try {
    const roto = { ...nuevo(real26()), player: { id: 'Nombre-1234', label: 'Nombre#1234' }, token: 't', matches: [] };
    const otro = { ...nuevo(base()), userId: '2', player: { id: 'Otro-1' } };
    fs.writeFileSync(file, JSON.stringify({ overlays: { 1: roto, 2: otro } }));
    const antes = fs.readFileSync(file, 'utf8');

    const previa = correr('nombre#1234');
    assert.match(previa.stdout, /mercy ganada, reinhardt ganada, dva perdida, dva perdida/);
    const codigo = previa.stdout.match(/--aplicar (\w+)/)[1];
    assert.equal(correr('Nombre#1234', '--aplicar').status, 1);
    assert.equal(correr('Nombre#1234', '--aplicar', 'otro').status, 1);
    assert.equal(correr('Nadie#1').status, 1);
    assert.deepEqual([fs.readdirSync(dir), fs.readFileSync(file, 'utf8')], [['overlay.json'], antes]);

    fs.writeFileSync(`${dir}/heartbeat.json`, JSON.stringify({ time: new Date().toISOString() }));
    assert.match(correr('Nombre#1234', '--aplicar', codigo).stderr, /Athena está encendida/);
    assert.equal(fs.readFileSync(file, 'utf8'), antes);
    fs.rmSync(`${dir}/heartbeat.json`);

    assert.equal(correr('Nombre#1234', '--aplicar', codigo).status, 0);
    const { overlays } = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual([franja(overlays[1]), barra(overlays[1]), overlays[1].token], [CUATRO, TOTAL, 't']);
    assert.deepEqual(overlays[2], JSON.parse(antes).overlays[2]);
    const copia = fs.readdirSync(dir).find((f) => f.includes('antes-de-recuperar'));
    assert.equal(fs.readFileSync(`${dir}/${copia}`, 'utf8'), antes);
    assert.match(correr('Nombre#1234').stdout, /No falta ninguna partida/);
    assert.deepEqual(aplicar(overlays[1], real26()), [0]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('recuperar la franja: agrega solo las que faltan, antes de las posteriores', () => {
  const r = { ...nuevo(real26()), matches: [{ hero: 'dva', result: 'loss', pending: false }] };
  assert.equal(overlay.recoverMatches(r), 3);
  assert.deepEqual(franja(r), ['mercy:win', 'reinhardt:win', 'dva:loss', 'dva:loss']);
});

test('rango: el de la última partida detectada, y el del otro cajón si ahí no hay', () => {
  const r = crear(base(), C5());
  const rango = () => displayData(r).rank.division;
  assert.equal(rango(), 'gold'); // sin partidas: el cajón con más
  leer(r, base(), C6());
  assert.equal(rango(), 'diamond');
  leer(r, conUnaMas(), C6());
  assert.equal(rango(), 'gold');
  r.liveRole = { role: 'tank' };
  assert.equal(rango(), 'silver'); // PC no tiene rango de tanque
  assert.equal(displayData(crear(vacia(), C5())).rank.division, 'diamond');
  const viejo = crear(base(), consola([1, 1, 0, 246], 14));
  viejo.liveRole = { role: 'tank' };
  assert.equal(displayData(viejo).rank, null); // el rango de otra temporada no se muestra
});

test('activar de nuevo con el mismo BattleTag conserva franja, totales, enlace y ajustes', () => {
  const quien = { userId: 'reactiva', player: { id: 'Misma-1' } };
  const a = createOverlay({ ...quien, role: 'tank', lang: 'en', snapshots: { pc: base(), console: C5() } });
  leer(a, conUnaMas(), C5());
  Object.assign(a, { autoRole: false, readerMode: false });
  const b = createOverlay({ ...quien, player: { id: 'misma-1' }, role: null, lang: 'es', snapshots: { pc: conUnaMas(), console: C6() } });
  assert.deepEqual([franja(b), barra(b)], [['ana:win', 'kiriko:win'], [20, 11, 9, 0]]);
  assert.deepEqual([b.token, b.lang, b.role, b.autoRole], [a.token, 'en', a.role, false]);
  // Una lectura vacía al reactivar tampoco borra nada.
  const c = createOverlay({ ...quien, snapshots: { pc: vacia(), console: nada() } });
  assert.deepEqual([franja(c), barra(c)], [['ana:win', 'kiriko:win'], [20, 11, 9, 0]]);
  const d = createOverlay({ ...quien, player: { id: 'Otra-2' }, snapshots: { pc: base(), console: nada() } });
  assert.deepEqual([franja(d), barra(d), d.token], [[], [13, 6, 7, 0], a.token]);
});

test('/overlay activar ya no pregunta la plataforma', () => {
  const activar = require('../src/commands/overlay').data.toJSON().options.find((o) => o.name === 'activar');
  assert.deepEqual(activar.options.map((o) => o.name), ['rol']);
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
  const record = createOverlay({ userId: 'owner-1', player: { id: 'Nombre-1234', label: 'Nombre#1234' }, snapshots: { pc: base() } });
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
  const record = createOverlay({ userId: 'owner-1', player: { id: 'Otra-1234', label: 'Otra#1234' }, snapshots: { pc: vacia() } });
  const result = await refreshOverlay(record);
  assert.equal(result.error, undefined);
  assert.deepEqual(barra(record), [12, 6, 6, 0]);
});

// ---- /overlay estado ----

const estado = (r) => statusLines(r, { dva: { name: 'D.Va' }, lucio: { name: 'Lúcio' } }).join('\n');

test('estado: dice cuándo actualizó Blizzard, qué falta y avisa de la cola 6v6', () => {
  const texto = estado(creado(PC_Y_CONSOLA));
  const epoch = perfil(PC_Y_CONSOLA).summary.last_updated_at;
  assert.match(texto, /hora de Chile/);
  assert.match(texto, new RegExp(`<t:${epoch}:R>`));
  assert.match(texto, /falta que Blizzard/);
  assert.match(texto, /6v6 por rol también cuenta/);
  assert.match(texto, /es Blizzard quien no la muestra/);
  assert.doesNotMatch(texto, /Datos al día/);
});

test('estado: con 6v6 publicado muestra el desglose en vez del aviso', () => {
  const r = nuevo(base());
  aplicar(r, SEIS());
  assert.match(estado(r), /PC 5v5 \(6G · 7P\) \+ PC 6v6 por rol \(3G · 2P\)/);
  assert.doesNotMatch(estado(r), /quien no la muestra/);
});

test('estado: las partidas antiguas no se mencionan', () => {
  const dos = estado(creado(PC_Y_CONSOLA));
  assert.match(dos, /Tu barra suma: PC 5v5 \(6G · 6P\)\./);
  assert.doesNotMatch(dos, /No se suman/);
  assert.doesNotMatch(estado(creado(REPARTIDA)), /No se suma/);
  assert.doesNotMatch(estado(crear(base(), en('console', 2671, [5, 3, 2, 4000]))), /No se suman/);
});

test('estado: desglosa PC y consola, y avisa en qué cajón falló la lectura', () => {
  const r = crear(base(), consola([5, 3, 2, 4000], 2666));
  assert.match(estado(r), /Tu barra suma: PC 5v5 \(6G · 7P\) \+ consola 6v6 por rol \(3G · 2P\)\./);
  assert.match(estado(r), /En consola, Blizzard muestra ahora solo la 6v6/);
  leer(r, base(), en('console', 2671, [9, 9, 0, 9000]));
  assert.match(estado(r), /⚠️ consola: desde .*no conoce/);
  assert.ok(estado(r).length < 2000);
});

test('estado: explica las lecturas ignoradas, los errores y la fecha desconocida', () => {
  const r = nuevo(base());
  applySnapshot(r, { pc: vacia() });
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
