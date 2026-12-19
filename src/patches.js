const cheerio = require('cheerio');
const { cached } = require('./cache');

// Blizzard publica las notas en español latino (es-mx) e inglés (en-us).
// El idioma sale de la configuración del servidor (/idioma); por defecto, español.
const PATCH_NOTES_URLS = {
  es: 'https://overwatch.blizzard.com/es-mx/news/patch-notes/',
  en: 'https://overwatch.blizzard.com/en-us/news/patch-notes/',
};
const MAX_DESCRIPTION = 3900;

const patchNotesUrl = (lang = 'es') => PATCH_NOTES_URLS[lang] || PATCH_NOTES_URLS.es;

const headers = (lang) => ({
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  'Accept-Language': lang === 'en' ? 'en-US,en;q=0.9' : 'es-MX,es;q=0.9',
});

const CACHE_TTL_MS = 10 * 60 * 1000;

// Descarga la página de notas (cacheada 10 min por idioma) y la devuelve parseada.
async function loadPatchPage(lang) {
  const html = await cached(`patches:${lang}`, CACHE_TTL_MS, async () => {
    const res = await fetch(patchNotesUrl(lang), {
      headers: headers(lang),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} al leer las notas de parche`);
    return res.text();
  });
  return cheerio.load(html);
}

// --- Detección de parche sin traducir en la página es-mx ---
// Blizzard a veces publica el parche nuevo en inglés dentro de la página en
// español y lo traduce después. Se detecta por frases típicas de cada idioma
// en título y contenido (no por nombres de héroe/habilidad, que van en inglés
// en ambas versiones). El título pesa más que el contenido.
const EN_MARKERS = [
  'patch notes', 'hero updates', 'general updates', 'bug fixes', 'bug fix update',
  'hotfix update', 'developer comments', 'base health', 'health reduced',
  'health increased', 'damage reduced', 'damage increased', 'reduced from',
  'increased from', 'cooldown reduced', 'cooldown increased', 'now deals',
  'no longer', 'technical test', 'about this', 'happy holidays', 'thank you',
];
const ES_MARKERS = [
  'notas del parche', 'actualizacion de', 'correccion de errores',
  'actualizaciones de heroes', 'comentarios de los desarrolladores',
  'se redujo', 'se aumento', 'se corrigio', 'felices fiestas', 'gracias por',
  'temporada', 'habilidades', 'dano', 'prueba tecnica',
];

const normalizeText = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

function markerScore(text, markers) {
  const normalized = normalizeText(text);
  return markers.filter((marker) => normalized.includes(marker)).length;
}

// true si el parche pedido en español viene en inglés (Blizzard aún no lo traduce).
function isUntranslated(title, description) {
  const enScore = markerScore(title, EN_MARKERS) * 3 + markerScore(description, EN_MARKERS);
  const esScore = markerScore(title, ES_MARKERS) * 3 + markerScore(description, ES_MARKERS);
  return enScore >= 3 && enScore > esScore;
}

// Tipo de entrada, estable entre idiomas, para distinguir entradas que
// comparten id (p. ej. el 2026-12-17 hay una prueba técnica y el parche
// normal con el mismo id). Sin esto, una tapa a la otra en la deduplicación.
function patchKind(title) {
  const normalized = normalizeText(title);
  if (/technical test|prueba tecnica/.test(normalized)) return 'technical';
  if (/retail|patch notes|notas del parche/.test(normalized)) return 'retail';
  return 'other';
}

// Clave única por entrada: id + tipo. Si aun así hay repetidas del mismo
// tipo e id, se numeran por orden de aparición.
function assignPatchKeys(patches) {
  const counts = {};
  for (const patch of patches) {
    const base = `${patch.id}:${patchKind(patch.title)}`;
    counts[base] = (counts[base] || 0) + 1;
    patch.key = counts[base] > 1 ? `${base}-${counts[base]}` : base;
  }
  // La primera de un grupo repetido también lleva número, para que su clave
  // no cambie si después aparece otra entrada igual.
  const totals = { ...counts };
  const seenCount = {};
  for (const patch of patches) {
    const base = `${patch.id}:${patchKind(patch.title)}`;
    if (totals[base] > 1) {
      seenCount[base] = (seenCount[base] || 0) + 1;
      patch.key = `${base}-${seenCount[base]}`;
    }
  }
  return patches;
}

// Parsea la página de notas ya descargada.
function parsePatches(html, lang = 'es') {
  const url = patchNotesUrl(lang);
  const $ = cheerio.load(html);
  const patches = [];

  $('div.PatchNotes-patch').each((_, el) => {
    const id = $(el).find('div.anchor').first().attr('id');
    if (!id) return;

    const title = $(el).find('h3.PatchNotes-patchTitle').first().text().trim();
    const date = $(el).find('.PatchNotes-date').first().text().trim();
    const description = buildDescription($, el, lang);

    patches.push({
      id,
      title: title || (lang === 'en' ? `Overwatch Patch Notes – ${date}` : `Notas del parche de Overwatch – ${date}`),
      date,
      url: `${url}#${id}`,
      description,
      untranslated: lang !== 'en' && isUntranslated(title, description),
    });
  });

  return assignPatchKeys(patches);
}

// Devuelve los parches en el idioma pedido, del más nuevo al más antiguo.
async function fetchPatches(lang = 'es') {
  const $ = await loadPatchPage(lang);
  return parsePatches($.html(), lang);
}

// Resume el contenido del parche: nombres de sección, héroes, habilidades y cambios.
function buildDescription($, el, lang = 'es') {
  const lines = [];

  $(el)
    .find('.PatchNotes-section')
    .each((_, section) => {
      const sectionTitle = $(section).children('h4.PatchNotes-sectionTitle').first().text().trim();
      if (sectionTitle) lines.push(`\n**${sectionTitle}**`);

      $(section)
        .find('.PatchNotesGeneralUpdate-title, .PatchNotesHeroUpdate-name, .PatchNotesAbilityUpdate-name, li')
        .each((_, node) => {
          if (node.tagName === 'li') {
            // Sin el texto de las sub-listas, para no duplicar líneas
            const text = $(node).clone().children('ul').remove().end().text().replace(/\s+/g, ' ').trim();
            if (text) lines.push(`• ${text}`);
          } else {
            const text = $(node).text().replace(/\s+/g, ' ').trim();
            if (text) lines.push(`**${text}**`);
          }
        });
    });

  let text = lines.join('\n').trim();
  if (text.length > MAX_DESCRIPTION) {
    const more = lang === 'en' ? '… (full list at the link)' : '… (lista completa en el enlace)';
    text = text.slice(0, MAX_DESCRIPTION).replace(/\n[^\n]*$/, '') + `\n\n${more}`;
  }
  if (text) return text;
  return lang === 'en'
    ? 'No summary available. Read the full notes at the link.'
    : 'Sin resumen disponible. Lee la nota completa en el enlace.';
}

// Quita acentos y símbolos para comparar nombres de héroe ("Lúcio" == "lucio", "D.Va" == "dva")
const normalizeName = (s) =>
  String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

// Busca los cambios de un héroe en los parches recientes (del más nuevo al más antiguo).
// Devuelve el primer parche que lo menciona, con los cambios agrupados por sección
// (5 vs 5, 6 vs 6, Estadio...), o null si no aparece en ninguno.
async function fetchHeroChanges(lang, heroName) {
  const url = patchNotesUrl(lang);
  const $ = await loadPatchPage(lang);
  const wanted = normalizeName(heroName);

  for (const el of $('div.PatchNotes-patch').toArray()) {
    const groups = [];

    $(el)
      .find('.PatchNotesHeroUpdate')
      .each((_, heroEl) => {
        const name = $(heroEl).find('.PatchNotesHeroUpdate-name').first().text().trim();
        if (normalizeName(name) !== wanted) return;

        const section =
          $(heroEl).closest('.PatchNotes-section').children('h4.PatchNotes-sectionTitle').first().text().trim() ||
          (lang === 'en' ? 'Hero updates' : 'Actualizaciones de héroes');

        const lines = [];
        // Cambios generales del héroe (fuera de una habilidad concreta)
        $(heroEl)
          .children('ul')
          .children('li')
          .each((_, li) => {
            const text = $(li).clone().children('ul').remove().end().text().replace(/\s+/g, ' ').trim();
            if (text) lines.push(`• ${text}`);
          });
        // Cambios por habilidad
        $(heroEl)
          .find('.PatchNotesAbilityUpdate')
          .each((_, abilityEl) => {
            const ability = $(abilityEl).find('.PatchNotesAbilityUpdate-name').first().text().trim();
            if (ability) lines.push(`**${ability}**`);
            $(abilityEl)
              .find('li')
              .each((_, li) => {
                const text = $(li).clone().children('ul').remove().end().text().replace(/\s+/g, ' ').trim();
                if (text) lines.push(`• ${text}`);
              });
          });

        if (lines.length) groups.push({ section, lines });
      });

    if (groups.length) {
      const id = $(el).find('div.anchor').first().attr('id');
      return {
        patch: {
          id,
          title: $(el).find('h3.PatchNotes-patchTitle').first().text().trim(),
          date: $(el).find('.PatchNotes-date').first().text().trim(),
          url: `${url}#${id}`,
        },
        groups,
      };
    }
  }
  return null;
}

module.exports = { fetchPatches, fetchHeroChanges, parsePatches, isUntranslated, patchNotesUrl, PATCH_NOTES_URL: PATCH_NOTES_URLS.es };
