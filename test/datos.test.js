// Archivos de datos dañados: nada se borra en silencio y siempre se parte del respaldo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const VARIABLES = {
  state: 'STATE_DATA_FILE',
  overlay: 'OVERLAY_DATA_FILE',
  admin: 'ADMIN_SECRET_FILE',
};

// Carpeta propia por prueba y consola capturada para revisar qué se avisa.
function preparar(t, modulo) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-datos-'));
  const file = path.join(dir, `${modulo}.json`);
  process.env[VARIABLES[modulo]] = file;
  const avisos = [];
  for (const nivel of ['log', 'warn', 'error']) {
    t.mock.method(console, nivel, (...args) => avisos.push(args.join(' ')));
  }
  t.after(() => {
    delete process.env[VARIABLES[modulo]];
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return {
    dir,
    file,
    bak: `${file}.bak`,
    log: () => avisos.join('\n'),
    corruptos: () => fs.readdirSync(dir).filter((f) => f.includes('.corrupto-')),
    // Módulo recién cargado, como después de reiniciar Athena.
    reiniciar: () => {
      delete require.cache[require.resolve(`../src/${modulo}`)];
      return require(`../src/${modulo}`);
    },
  };
}

const leer = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

// ---- state.json ----

function estadoConfigurado(e) {
  const state = e.reiniciar();
  state.setGuildConfig('g1', { channelId: 'canal-1', roleId: 'rol-1' });
  state.setLang('g1', 'en');
  state.setLinkedPlayer('u1', { id: 'Ana-1234', label: 'Ana#1234' });
}

function verificarEstado(state) {
  assert.equal(state.getGuildConfig('g1').channelId, 'canal-1');
  assert.equal(state.getLang('g1'), 'en');
  assert.deepEqual(state.getLinkedPlayer('u1'), { id: 'Ana-1234', label: 'Ana#1234' });
}

test('state: sin archivo previo parte vacío y sin avisos', (t) => {
  const e = preparar(t, 'state');
  assert.deepEqual(e.reiniciar().loadState().guilds, {});
  assert.equal(e.log(), '');
});

test('state: el respaldo queda al día con el último guardado', (t) => {
  const e = preparar(t, 'state');
  estadoConfigurado(e);
  assert.deepEqual(leer(e.bak), leer(e.file));
  assert.deepEqual(fs.readdirSync(e.dir).sort(), ['state.json', 'state.json.bak']);
});

test('state: lo que una persona borra tampoco queda en el respaldo', (t) => {
  const e = preparar(t, 'state');
  estadoConfigurado(e);
  e.reiniciar().setLinkedPlayer('u1', null);
  assert.doesNotMatch(fs.readFileSync(e.bak, 'utf8'), /Ana/);
});

test('state: un archivo bueno sin respaldo (versión anterior) lo crea al leer', (t) => {
  const e = preparar(t, 'state');
  fs.writeFileSync(e.file, JSON.stringify({ guilds: { g1: { channelId: 'canal-1' } } }));
  e.reiniciar().loadState();
  assert.equal(leer(e.bak).guilds.g1.channelId, 'canal-1');
});

for (const [caso, danar] of [
  ['corrupto', () => 'esto no es json'],
  ['a medias', (bueno) => bueno.slice(0, Math.floor(bueno.length / 2))],
  ['vacío', () => ''],
  ['con otra forma', () => '{"guilds":["g1"]}'],
]) {
  test(`state: archivo ${caso} parte del respaldo y conserva el dañado`, (t) => {
    const e = preparar(t, 'state');
    estadoConfigurado(e);
    const malo = danar(fs.readFileSync(e.file, 'utf8'));
    fs.writeFileSync(e.file, malo);

    verificarEstado(e.reiniciar());
    assert.equal(e.corruptos().length, 1);
    assert.equal(fs.readFileSync(path.join(e.dir, e.corruptos()[0]), 'utf8'), malo);
    assert.match(e.log(), /state\.json/);
    assert.match(e.log(), /respaldo/);
  });
}

test('state: un guardado después del daño no borra la configuración anterior', (t) => {
  const e = preparar(t, 'state');
  estadoConfigurado(e);
  fs.writeFileSync(e.file, '{"guilds": {"g1"');
  e.reiniciar().setGuildConfig('g2', { channelId: 'canal-2' });

  const state = e.reiniciar();
  verificarEstado(state);
  assert.equal(state.getGuildConfig('g2').channelId, 'canal-2');
});

test('state: corrupto y sin respaldo parte vacío, pero el dañado no se pisa', (t) => {
  const e = preparar(t, 'state');
  fs.writeFileSync(e.file, '{"guilds": {"g1"');
  const state = e.reiniciar();
  state.setLang('g2', 'en');
  assert.equal(fs.readFileSync(path.join(e.dir, e.corruptos()[0]), 'utf8'), '{"guilds": {"g1"');
  assert.match(e.log(), /sin respaldo/i);
  assert.equal(e.reiniciar().getLang('g2'), 'en');
});

test('state: archivo y respaldo corruptos se conservan los dos', (t) => {
  const e = preparar(t, 'state');
  fs.writeFileSync(e.file, 'malo-1');
  fs.writeFileSync(e.bak, 'malo-2');
  e.reiniciar().setLang('g2', 'en');
  const contenidos = e.corruptos().map((f) => fs.readFileSync(path.join(e.dir, f), 'utf8')).sort();
  assert.deepEqual(contenidos, ['malo-1', 'malo-2']);
});

test('state: si falta el archivo pero hay respaldo, usa el respaldo', (t) => {
  const e = preparar(t, 'state');
  estadoConfigurado(e);
  fs.rmSync(e.file);
  verificarEstado(e.reiniciar());
  assert.match(e.log(), /respaldo/);
});

test('state: si no se puede leer (no es corrupción) falla en vez de partir vacío', (t) => {
  const e = preparar(t, 'state');
  fs.mkdirSync(e.file); // leer una carpeta da EISDIR: un error de lectura real, también como root
  assert.throws(() => e.reiniciar().setLang('g1', 'en'), { code: 'EISDIR' });
  assert.deepEqual(fs.readdirSync(e.dir), ['state.json']);
});

test('state: si el guardado falla a mitad, el archivo anterior queda intacto', (t) => {
  const e = preparar(t, 'state');
  estadoConfigurado(e);
  const antes = fs.readFileSync(e.file, 'utf8');
  t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('disco'), { code: 'EIO' }); });
  assert.throws(() => e.reiniciar().setLang('g1', 'es'), { code: 'EIO' });
  assert.equal(fs.readFileSync(e.file, 'utf8'), antes);
  assert.deepEqual(fs.readdirSync(e.dir).sort(), ['state.json', 'state.json.bak']);
});

test('state: al sacar a Athena de un servidor se borra lo suyo y nada de los demás', (t) => {
  const e = preparar(t, 'state');
  estadoConfigurado(e);
  const state = e.reiniciar();
  state.setGuildConfig('g2', { channelId: 'canal-2' });
  state.markWelcomed('g2');
  state.markWelcomed('g2');
  state.setWelcomeMessage('g2', 'canal-2', 'mensaje-2');
  assert.deepEqual(state.configuredGuilds().map((g) => g.guildId), ['g1', 'g2']);
  assert.deepEqual(state.loadState().welcomed, ['g2']);
  assert.deepEqual(state.getWelcomeMessage('g2'), { channelId: 'canal-2', messageId: 'mensaje-2' });

  state.deleteGuild('g2');
  assert.equal(state.alreadyWelcomed('g2'), false);
  assert.equal(state.getWelcomeMessage('g2'), null);
  assert.deepEqual(state.configuredGuilds().map((g) => g.guildId), ['g1']);
  verificarEstado(state);
  assert.doesNotMatch(fs.readFileSync(e.bak, 'utf8'), /g2/);
});

// ---- overlay.json ----

function overlayConAcceso(e) {
  const overlay = e.reiniciar();
  overlay.grantAccess('paga-1', 'owner-1', 3);
  return overlay.listAccess();
}

for (const [caso, danar] of [
  ['corrupto', () => 'esto no es json'],
  ['a medias', (bueno) => bueno.slice(0, Math.floor(bueno.length / 2))],
  ['sin overlays', () => '{"access":{}}'],
  ['con los accesos dañados', () => '{"overlays":{},"access":"x"}'],
]) {
  test(`overlay: archivo ${caso} no borra a quienes tienen acceso`, (t) => {
    const e = preparar(t, 'overlay');
    const antes = overlayConAcceso(e);
    const malo = danar(fs.readFileSync(e.file, 'utf8'));
    fs.writeFileSync(e.file, malo);

    const overlay = e.reiniciar();
    assert.deepEqual(overlay.listAccess(), antes);
    overlay.grantAccess('paga-2', 'owner-1', 1);

    const despues = e.reiniciar();
    assert.equal(despues.hasAccess('paga-1'), true);
    assert.equal(despues.hasAccess('paga-2'), true);
    assert.equal(fs.readFileSync(path.join(e.dir, e.corruptos()[0]), 'utf8'), malo);
    assert.match(e.log(), /overlay\.json/);
  });
}

test('overlay: corrupto y sin respaldo conserva el archivo dañado', (t) => {
  const e = preparar(t, 'overlay');
  fs.writeFileSync(e.file, '{"overlays":{"paga-1"');
  e.reiniciar().grantAccess('paga-2', 'owner-1', 1);
  assert.equal(fs.readFileSync(path.join(e.dir, e.corruptos()[0]), 'utf8'), '{"overlays":{"paga-1"');
});

// ---- admin-secret.json ----

test('admin: el secreto se recupera del respaldo y nunca aparece en los avisos', (t) => {
  const e = preparar(t, 'admin');
  delete process.env.DISCORD_CLIENT_SECRET;
  const { saveClientSecret, storedClientSecret } = e.reiniciar();
  saveClientSecret('valor-de-prueba');
  // Dañado de forma que el error de JSON.parse cita el contenido.
  fs.writeFileSync(e.file, 'valor-de-prueba');

  assert.equal(storedClientSecret(), 'valor-de-prueba');
  assert.equal(e.corruptos().length, 1);
  assert.match(e.log(), /admin\.json/);
  assert.doesNotMatch(e.log(), /valor/);
});

test('admin: secreto, respaldo y copia dañada solo los lee el dueño del proceso', { skip: process.platform === 'win32' }, (t) => {
  const e = preparar(t, 'admin');
  const { saveClientSecret, storedClientSecret } = e.reiniciar();
  saveClientSecret('valor-de-prueba');
  fs.writeFileSync(e.file, 'roto');
  storedClientSecret();
  for (const f of fs.readdirSync(e.dir)) {
    assert.equal(fs.statSync(path.join(e.dir, f)).mode & 0o777, 0o600, f);
  }
  assert.equal(fs.readdirSync(e.dir).length, 3);
});
