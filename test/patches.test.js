const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePatches, isUntranslated } = require('../src/patches');
const { tx } = require('../src/locale');

const patchHtml = (id, title, date, section, items) => `
  <div class="PatchNotes-patch">
    <div class="anchor" id="${id}"></div>
    <h3 class="PatchNotes-patchTitle">${title}</h3>
    <div class="PatchNotes-date">${date}</div>
    <div class="PatchNotes-section">
      <h4 class="PatchNotes-sectionTitle">${section}</h4>
      <ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>
    </div>
  </div>`;

test('parche en inglés dentro de la página es-mx se marca sin traducir', () => {
  const html = patchHtml(
    'patch-2026-12-18',
    'Overwatch Retail Patch Notes – December 18, 2026',
    '18 de diciembre de 2026',
    '6v6 Hero Updates',
    ['Mech base health reduced from 350 to 325.']
  );
  const [patch] = parsePatches(html, 'es');
  assert.equal(patch.untranslated, true);
});

test('parche traducido al español no se marca', () => {
  const html = patchHtml(
    'patch-2026-12-17',
    'Notas del parche de Overwatch - 17 de diciembre de 2026',
    '17 de diciembre de 2026',
    'Actualización de corrección de errores',
    ['Felices fiestas', 'Gracias por acompañarnos']
  );
  const [patch] = parsePatches(html, 'es');
  assert.equal(patch.untranslated, false);
});

test('en la fuente en inglés nunca se marca sin traducir', () => {
  const html = patchHtml(
    'patch-2026-12-18',
    'Overwatch Retail Patch Notes – December 18, 2026',
    'December 18, 2026',
    '6v6 Hero Updates',
    ['Mech base health reduced from 350 to 325.']
  );
  const [patch] = parsePatches(html, 'en');
  assert.equal(patch.untranslated, false);
});

test('nombres de habilidad en inglés no gatillan la detección en un parche en español', () => {
  assert.equal(
    isUntranslated(
      'Notas del parche de Overwatch - 11 de diciembre de 2026',
      '**Actualización de corrección de errores**\n• Se corrigió un error con Defense Matrix y el daño de Pulse Bomb.'
    ),
    false
  );
});

test('dos entradas con el mismo id reciben claves distintas y estables entre idiomas', () => {
  const es =
    patchHtml('patch-2026-12-17', 'Technical Test Notes – December 17, 2026', '17 de diciembre de 2026', 'About this Technical Test', ['Thank you']) +
    patchHtml('patch-2026-12-17', 'Notas del parche de Overwatch - 17 de diciembre de 2026', '17 de diciembre de 2026', 'Actualización de corrección de errores', ['Felices fiestas']);
  const en =
    patchHtml('patch-2026-12-17', 'Technical Test Notes – December 17, 2026', 'December 17, 2026', 'About this Technical Test', ['Thank you']) +
    patchHtml('patch-2026-12-17', 'Overwatch Retail Patch Notes – December 17, 2026', 'December 17, 2026', 'Bug Fix Update', ['Happy Holidays']);

  const esKeys = parsePatches(es, 'es').map((patch) => patch.key);
  const enKeys = parsePatches(en, 'en').map((patch) => patch.key);
  assert.deepEqual(esKeys, ['patch-2026-12-17:technical', 'patch-2026-12-17:retail']);
  assert.deepEqual(enKeys, esKeys);
});

test('la nota de traducción existe en español e inglés', () => {
  assert.match(tx('es').patchUntranslated, /Blizzard aún no publica la traducción/);
  assert.match(tx('en').patchUntranslated, /hasn't published the translation/);
});
