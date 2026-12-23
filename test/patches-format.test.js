const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePatches, buildPatchPayload } = require('../src/patches');

// HTML con la estructura real de Blizzard (secciones, héroes, habilidades)
const html = `
<div class="PatchNotes-patch">
  <div class="anchor" id="patch-2026-12-23"></div>
  <h3 class="PatchNotes-patchTitle">Notas del parche de Overwatch - 23 de diciembre de 2026</h3>
  <div class="PatchNotes-date">23 de diciembre de 2026</div>
  <div class="PatchNotes-section">
    <h4 class="PatchNotes-sectionTitle">Actualizaciones de héroes en modo 5 vs. 5</h4>
    <div class="PatchNotesHeroUpdate">
      <div class="PatchNotesHeroUpdate-name">Orisa</div>
      <div class="PatchNotesAbilityUpdate">
        <div class="PatchNotesAbilityUpdate-name">Giro de lanza</div>
        <ul><li>Se redujo la repulsión inicial por contacto de 18 a 12.</li></ul>
      </div>
    </div>
  </div>
  <div class="PatchNotes-section">
    <h4 class="PatchNotes-sectionTitle">Actualizaciones de héroes en modo 6 vs. 6</h4>
  </div>
  <div class="PatchNotes-section">
    <h4 class="PatchNotes-sectionTitle">Apoyo</h4>
    <div class="PatchNotesHeroUpdate">
      <img class="PatchNotesHeroUpdate-icon" src="https://example.com/lucio-blizzard.png" alt="Lúcio">
      <div class="PatchNotesHeroUpdate-name">Lúcio</div>
      <div class="PatchNotesHeroUpdate-body">
        <div class="PatchNotesHeroUpdate-generalUpdates">
          <ul><li>Se redujo la salud base de 250 a 225.</li></ul>
        </div>
      </div>
    </div>
  </div>
  <div class="PatchNotes-section">
    <h4 class="PatchNotes-sectionTitle">Corrección de errores</h4>
    <ul><li>Se corrigió un error con la tienda.</li></ul>
  </div>
</div>`;

const heroesApi = [
  { name: 'Orisa', role: 'tank', portrait: 'https://example.com/orisa.png' },
  { name: 'Lucio', role: 'support', portrait: 'https://example.com/lucio.png' },
];

test('parsea héroes con sección y líneas por habilidad', () => {
  const [patch] = parsePatches(html, 'es');
  assert.equal(patch.heroes.length, 2);
  assert.equal(patch.heroes[0].name, 'Orisa');
  assert.equal(patch.heroes[0].section, 'Actualizaciones de héroes en modo 5 vs. 5');
  assert.deepEqual(patch.heroes[0].lines, ['**Giro de lanza:** Se redujo la repulsión inicial por contacto de 18 a 12.']);
  // El modo viene de la sección genérica previa, no del rol (Apoyo)
  assert.equal(patch.heroes[1].section, 'Actualizaciones de héroes en modo 6 vs. 6');
  assert.equal(patch.heroes[1].lines[0], '• Se redujo la salud base de 250 a 225.');
  assert.ok(patch.general.some((line) => line.includes('Se corrigió un error')));
  assert.ok(patch.description.includes('Orisa')); // compatibilidad
});

test('payload: header resumen + foto a la izquierda (author icon) + botón link', () => {
  const [patch] = parsePatches(html, 'es');
  const payload = buildPatchPayload(patch, heroesApi, 'es');
  const embeds = payload.embeds.map((e) => e.toJSON());
  assert.equal(embeds.length, 3);
  assert.match(embeds[0].description, /Resumen · 2 héroes con cambios/);
  assert.equal(embeds[1].author.name, 'Orisa · 5 vs. 5');
  assert.equal(embeds[1].author.icon_url, 'https://example.com/orisa.png');
  assert.equal(embeds[2].author.name, 'Lúcio · 6 vs. 6');
  // La foto oficial de la página de Blizzard manda sobre OverFast
  assert.equal(embeds[2].author.icon_url, 'https://example.com/lucio-blizzard.png');
  const button = payload.components[0].toJSON().components[0];
  assert.equal(button.style, 5); // Link
  assert.equal(button.label, 'Ver parche completo ↗');
  assert.equal(button.url, patch.url);
});

test('tope de 8 héroes y línea de cuántos más', () => {
  const heroes = Array.from({ length: 11 }, (_, i) => ({
    name: `Héroe${i}`,
    section: 'Actualizaciones de héroes en modo 5 vs. 5',
    lines: ['• Cambio.'],
  }));
  const patch = { title: 'Parche', date: 'hoy', url: 'https://example.com/p', heroes, general: [], description: '' };
  const payload = buildPatchPayload(patch, [], 'es');
  assert.equal(payload.embeds.length, 9); // header + 8
  assert.match(payload.embeds[0].toJSON().description, /… y 3 héroes más en la página oficial\./);
});

test('parche sin héroes: resumen general corto y botón, sin romper', () => {
  const patch = {
    title: 'Corrección de errores',
    date: 'hoy',
    url: 'https://example.com/p',
    heroes: [],
    general: ['**Corrección de errores**', '• Se corrigió un error.'],
    description: 'texto largo',
    untranslated: true,
  };
  const payload = buildPatchPayload(patch, [], 'es');
  assert.equal(payload.embeds.length, 1);
  const header = payload.embeds[0].toJSON();
  assert.match(header.description, /aún no publica la traducción/);
  assert.match(header.description, /Se corrigió un error/);
  assert.equal(payload.components[0].toJSON().components[0].url, patch.url);
});

test('en inglés: resumen y botón en inglés', () => {
  const [patch] = parsePatches(html, 'en');
  const payload = buildPatchPayload(patch, heroesApi, 'en');
  assert.match(payload.embeds[0].toJSON().description, /Summary · 2 heroes changed/);
  assert.equal(payload.components[0].toJSON().components[0].label, 'Read full patch notes ↗');
});
