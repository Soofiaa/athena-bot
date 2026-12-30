const fs = require('fs');
const path = require('path');

// Lectura y guardado seguros de los archivos JSON de data/.
//  - Guardado atómico: se escribe un temporal y se renombra, así un corte a
//    mitad nunca deja el archivo a medias.
//  - Respaldo (.bak): copia del último guardado bueno. Va al día a propósito:
//    lo que una persona borra tampoco debe quedar en el respaldo.
//  - Archivo dañado: se aparta como .corrupto-<fecha>, se avisa en el log y se
//    parte del respaldo. Nunca se lee como vacío en silencio ni se pisa.
// Los avisos no incluyen contenido ni el mensaje de JSON.parse, que cita un
// trozo del archivo y podría mostrar un secreto.

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function writeAtomic(file, text, { mode = 0o666 } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.rmSync(tmp, { force: true }); // un temporal viejo conservaría sus permisos
  try {
    // Los datos llegan al disco antes de reemplazar el archivo bueno
    const fd = fs.openSync(tmp, 'wx', mode);
    try {
      fs.writeFileSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

// El respaldo es una ayuda: si falla, se avisa, pero el guardado principal ya quedó.
function writeBackup(file, text, options) {
  try {
    writeAtomic(`${file}.bak`, text, options);
  } catch (err) {
    console.error(`Datos: no pude actualizar el respaldo de ${path.basename(file)} (${err.code || err.name}).`);
  }
}

function writeJson(file, data, options) {
  const text = JSON.stringify(data, null, 2);
  writeAtomic(file, text, options);
  writeBackup(file, text, options);
}

// { status: 'ok' | 'missing' | 'corrupt', text, data }. Un error de lectura que
// no sea "no existe" (permisos, disco) se lanza: no prueba que esté dañado.
function inspect(file, isValid) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { status: 'missing' };
    throw err;
  }
  try {
    const data = JSON.parse(text);
    if (isObject(data) && isValid(data)) return { status: 'ok', text, data };
  } catch { /* JSON inválido: dañado */ }
  return { status: 'corrupt' };
}

// Si no se puede apartar, lanza: seguir permitiría que un guardado lo pise.
function setAside(file) {
  const base = `${file}.corrupto-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  let target = base;
  for (let i = 2; fs.existsSync(target); i++) target = `${base}-${i}`;
  fs.renameSync(file, target);
  console.error(`Datos: ${path.basename(file)} está dañado. Lo conservé como ${path.basename(target)}.`);
}

// Devuelve los datos, o null si hay que partir de cero.
function readJson(file, { isValid = () => true, mode } = {}) {
  const name = path.basename(file);
  const main = inspect(file, isValid);
  if (main.status === 'ok') {
    if (!fs.existsSync(`${file}.bak`)) writeBackup(file, main.text, { mode });
    return main.data;
  }

  const backup = inspect(`${file}.bak`, isValid);
  if (main.status === 'corrupt') setAside(file);
  if (backup.status === 'corrupt') setAside(`${file}.bak`);

  if (backup.status !== 'ok') {
    if (main.status === 'corrupt' || backup.status === 'corrupt') {
      console.error(`Datos: ${name} quedó sin respaldo válido; parto vacío. Revisa la copia dañada antes de seguir.`);
    }
    return null;
  }

  console.warn(`Datos: recuperé ${name} desde su respaldo.`);
  try {
    writeAtomic(file, backup.text, { mode });
  } catch (err) {
    console.error(`Datos: no pude reescribir ${name} (${err.code || err.name}); sigo con el respaldo.`);
  }
  return backup.data;
}

module.exports = { isObject, readJson, writeAtomic, writeJson };
