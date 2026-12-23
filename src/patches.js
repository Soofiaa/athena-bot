const cheerio = require('cheerio');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { cached } = require('./cache');
const { tx, ROLE_COLORS } = require('./locale');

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

const cleanText = ($, node) =>
  $(node).clone().children('ul').remove().end().text().replace(/\s+/g, ' ').trim();

// Líneas de cambio de un héroe: generales con viñeta y por habilidad
// como "**Habilidad:** cambio" (una línea por cambio, lista para resumir).
function heroLines($, heroEl) {
  const lines = [];
  $(heroEl)
    .find('.PatchNotesHeroUpdate-generalUpdates > ul > li, > ul > li')
    .each((_, li) => {
      const text = cleanText($, li);
      if (text) lines.push(`• ${text}`);
    });
  $(heroEl)
    .find('.PatchNotesAbilityUpdate')
    .each((_, abilityEl) => {
      const ability = $(abilityEl).find('.PatchNotesAbilityUpdate-name').first().text().trim();
      $(abilityEl)
        .find('li')
        .each((_, li) => {
          const text = cleanText($, li);
          if (text) lines.push(ability ? `**${ability}:** ${text}` : `• ${text}`);
        });
    });
  return lines;
}

// Héroes con cambios de un parche: [{ name, section, icon, lines }]
// La página pone el modo (5 vs. 5 / 6 vs. 6) como sección genérica previa
// y el rol (Tanque/Daño/Apoyo) como título de la sección de héroes; la
// sección útil para la fila es el modo vigente al llegar al héroe.
function parsePatchHeroes($, el, lang = 'es') {
  const heroes = [];
  let currentMode = '';
  $(el)
    .find('.PatchNotes-section')
    .each((_, section) => {
      const title = $(section).children('h4.PatchNotes-sectionTitle').first().text().trim();
      if (/\d\s*(?:vs\.?|v)\s*\d/i.test(title) || /estadio|stadium/i.test(title)) currentMode = title;
      $(section)
        .find('.PatchNotesHeroUpdate')
        .each((_, heroEl) => {
          const name = $(heroEl).find('.PatchNotesHeroUpdate-name').first().text().trim();
          if (!name) return;
          const lines = heroLines($, heroEl);
          if (!lines.length) return;
          heroes.push({
            name,
            section: currentMode || title || (lang === 'en' ? 'Hero updates' : 'Actualizaciones de héroes'),
            icon: $(heroEl).find('img.PatchNotesHeroUpdate-icon').first().attr('src') || null,
            lines,
          });
        });
    });
  return heroes;
}

// Líneas generales/correcciones (fuera de héroes), resumidas.
function parsePatchGeneral($, el) {
  const lines = [];
  $(el)
    .find('.PatchNotes-section')
    .each((_, section) => {
      const sectionTitle = $(section).children('h4.PatchNotes-sectionTitle').first().text().trim();
      const sectionLines = [];
      $(section)
        .find('.PatchNotesGeneralUpdate-title, li')
        .each((_, node) => {
          if ($(node).closest('.PatchNotesHeroUpdate').length) return;
          const text = node.tagName === 'li' ? cleanText($, node) : $(node).text().replace(/\s+/g, ' ').trim();
          if (text) sectionLines.push(node.tagName === 'li' ? `• ${text}` : `**${text}**`);
        });
      if (sectionLines.length) {
        if (sectionTitle) lines.push(`**${sectionTitle}**`);
        lines.push(...sectionLines);
      }
    });
  return lines;
}

// Sección corta para la fila del héroe: "5 vs. 5", "6 vs. 6", "Estadio"…
function shortSection(section) {
  const text = String(section || '');
  const mode = text.match(/(\d)\s*(?:vs\.?|v)\s*(\d)/i);
  if (mode) return `${mode[1]} vs. ${mode[2]}`;
  if (/estadio|stadium/i.test(text)) return /stadium/i.test(text) ? 'Stadium' : 'Estadio';
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
}

const MAX_HERO_EMBEDS = 8;
const MAX_HERO_LINES = 3;

// Payload del aviso de parche (variante 1): header con resumen + un embed
// por héroe con su foto a la izquierda (author icon) + botón a la página
// oficial. heroesApi = lista de getHeroes(lang) para retrato y color de rol.
function buildPatchPayload(patch, heroesApi = [], lang = 'es') {
  const t = tx(lang);
  const heroes = patch.heroes || [];
  const shown = heroes.slice(0, MAX_HERO_EMBEDS);
  const extra = heroes.length - shown.length;

  const headerLines = [];
  if (patch.untranslated) headerLines.push(t.patchUntranslated);
  if (heroes.length) {
    headerLines.push(t.patchSummaryHeroes(heroes.length));
    // Cambios generales que acompañan al parche, en corto
    const general = (patch.general || []).filter((line) => line.startsWith('•')).slice(0, 2);
    headerLines.push(...general);
  } else {
    const summary = (patch.general || []).join('\n') || patch.description || '';
    headerLines.push(summary.slice(0, 600));
  }
  if (extra > 0) headerLines.push(t.patchMoreHeroes(extra));

  const header = new EmbedBuilder()
    .setTitle(patch.title.slice(0, 256))
    .setURL(patch.url)
    .setDescription(headerLines.join('\n').slice(0, 4096))
    .setColor(0xf99e1a)
    .setFooter({ text: `${patch.date} • ${t.sourceBlizzard}` });

  const byName = new Map((heroesApi || []).map((h) => [normalizeName(h.name), h]));
  const heroEmbeds = shown.map((hero) => {
    const api = byName.get(normalizeName(hero.name));
    const embed = new EmbedBuilder()
      .setColor(ROLE_COLORS[api?.role] || 0xf99e1a)
      .setAuthor({
        name: `${hero.name} · ${shortSection(hero.section)}`.slice(0, 256),
        ...(hero.icon || api?.portrait ? { iconURL: hero.icon || api.portrait } : {}),
      })
      .setDescription(
        hero.lines
          .slice(0, MAX_HERO_LINES)
          .map((line) => (line.length > 300 ? `${line.slice(0, 299)}…` : line))
          .join('\n')
      );
    return embed;
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel(t.patchFullButton).setStyle(ButtonStyle.Link).setURL(patch.url)
  );
  return { embeds: [header, ...heroEmbeds], components: [row] };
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
      heroes: parsePatchHeroes($, el, lang),
      general: parsePatchGeneral($, el),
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

        const lines = heroLines($, heroEl);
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

module.exports = { fetchPatches, fetchHeroChanges, parsePatches, buildPatchPayload, isUntranslated, patchNotesUrl, PATCH_NOTES_URL: PATCH_NOTES_URLS.es };
