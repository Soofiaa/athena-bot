// Reparación a mano de la franja de un overlay que perdió las primeras partidas
// de su temporada (están en la barra, pero no entre las últimas 10).
//
//   node src/recuperar-franja.js "Nombre#1234"                    vista previa: no escribe nada
//   node src/recuperar-franja.js "Nombre#1234" --aplicar CÓDIGO   guarda lo de esa vista previa
//
// Con Athena detenida: si está encendida, su próximo guardado pisaría el cambio.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { displayData, missingMatches, recoverMatches } = require('./overlay');
const { isObject, writeAtomic, writeJson } = require('./storage');

const DATA_FILE = process.env.OVERLAY_DATA_FILE || path.join(__dirname, '..', 'data', 'overlay.json');
const HEARTBEAT_FILE = path.join(path.dirname(DATA_FILE), 'heartbeat.json');
const RESULTADO = { win: 'ganada', loss: 'perdida', draw: 'empate' };

const lista = (matches) => matches.map((m) => `${m.hero || '?'} ${RESULTADO[m.result]}${m.pending ? ' (pendiente)' : ''}`);
const normal = (tag) => String(tag || '').trim().toLowerCase().replace('#', '-');

// Athena deja un latido cada minuto mientras está conectada.
function encendida() {
  try {
    return Date.now() - Date.parse(JSON.parse(fs.readFileSync(HEARTBEAT_FILE, 'utf8')).time) < 90 * 1000;
  } catch {
    return false;
  }
}

function main([tag, opcion, codigo]) {
  if (!tag || (opcion && opcion !== '--aplicar')) throw new Error('Uso: node src/recuperar-franja.js "Nombre#1234" [--aplicar CÓDIGO]');

  // Se lee directo: el lector normal puede reparar archivos, y la vista previa no escribe.
  const texto = fs.readFileSync(DATA_FILE, 'utf8');
  const store = JSON.parse(texto);
  if (!isObject(store.overlays)) throw new Error('El archivo de overlays no tiene la forma esperada.');
  const encontrados = Object.values(store.overlays)
    .filter((r) => [r.player?.id, r.player?.label].some((v) => normal(v) === normal(tag)));
  if (encontrados.length !== 1) throw new Error(`Hay ${encontrados.length} overlays con ese BattleTag; debe haber uno.`);
  const [record] = encontrados;

  const faltan = missingMatches(record);
  const barra = () => { const { played, won, lost, draws } = displayData(record).seasonTotals; return `${played} jugadas: ${won}G · ${draws}E · ${lost}P`; };
  console.log(`Temporada ${displayData(record).season ?? '—'} · barra: ${barra()}`);
  console.log(`Franja actual, de la más antigua a la más nueva: ${lista(record.matches).join(', ') || 'vacía'}`);
  if (!faltan.length) return console.log('No falta ninguna partida. No hay nada que guardar.');
  console.log(`Se agregarían ${faltan.length}, antes de las actuales: ${lista(faltan).join(', ')}`);

  // El código cambia si cambian los datos: solo se guarda lo que se revisó.
  const esperado = crypto.createHash('sha256')
    .update(JSON.stringify([record.userId, lista(faltan), lista(record.matches), barra()])).digest('hex').slice(0, 6);
  if (!opcion) {
    console.log('El orden es aproximado, y el héroe de una partida repartida entre varios es el más probable.');
    return console.log(`Vista previa: no guardé nada. Para aplicarlo: --aplicar ${esperado}`);
  }
  if (codigo !== esperado) throw new Error('El código no corresponde a estos datos. Vuelve a mirar la vista previa.');
  if (encendida()) throw new Error('Athena está encendida. Detenla y espera 90 segundos antes de aplicar.');

  const respaldo = `${DATA_FILE}.antes-de-recuperar-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  writeAtomic(respaldo, texto);
  recoverMatches(record);
  writeJson(DATA_FILE, store);
  console.log(`Guardado. Barra: ${barra()}. Franja: ${lista(record.matches).join(', ')}`);
  console.log(`Copia anterior: ${path.basename(respaldo)}`);
}

try {
  main(process.argv.slice(2));
} catch (err) {
  console.error(`No guardé nada: ${err.message}`);
  process.exitCode = 1;
}
