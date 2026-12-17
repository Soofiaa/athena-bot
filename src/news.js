const cheerio = require('cheerio');
const { cached } = require('./cache');

// Blizzard publica las noticias en español latino (es-mx) e inglés (en-us),
// igual que las notas de parche. El idioma sale de la configuración del servidor.
const NEWS_URLS = {
  es: 'https://overwatch.blizzard.com/es-mx/news/',
  en: 'https://overwatch.blizzard.com/en-us/news/',
};

const headers = (lang) => ({
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  'Accept-Language': lang === 'en' ? 'en-US,en;q=0.9' : 'es-MX,es;q=0.9',
});

// Solo avisamos de temporadas y mitad de temporada, en ambos idiomas
// (ej. "Season 5: ..." / "Temporada 5: ...", "Season 4 Midcycle" / "Mitad de temporada")
const SEASON_RE = /\b(season|temporada)\s+\d+\b|\bmidcycle\b|mitad de (la )?(temporada|ciclo)/i;

// Descarga la página de noticias en el idioma pedido y devuelve los artículos, del más nuevo al más antiguo.
// Los IDs de noticia son los mismos en ambos idiomas, así que no se reanuncia nada al cambiar de idioma.
async function fetchNews(lang = 'es') {
  const url = NEWS_URLS[lang] || NEWS_URLS.es;
  const html = await cached(`news:${lang}`, 10 * 60 * 1000, async () => {
    const res = await fetch(url, { headers: headers(lang), signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} al leer las noticias`);
    return res.text();
  });

  const $ = cheerio.load(html);
  const items = [];
  const seen = new Set();

  $('a[href*="/news/"]').each((_, a) => {
    const href = $(a).attr('href') || '';
    const match = href.match(/\/news\/(\d+)\//);
    if (!match || seen.has(match[1])) return;

    const title = $(a).find('h3').first().text().replace(/\s+/g, ' ').trim();
    if (!title) return;
    seen.add(match[1]);

    items.push({
      id: match[1],
      title,
      url: new URL(href, url).href,
      date: $(a).find('blz-timestamp').attr('timestamp') || null,
    });
  });

  return items;
}

const isSeasonNews = (item) => SEASON_RE.test(item.title);

module.exports = { fetchNews, isSeasonNews, NEWS_URL: NEWS_URLS.es };
