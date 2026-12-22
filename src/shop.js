const cheerio = require('cheerio');
const { cached } = require('./cache');
const { tx } = require('./locale');

const SHOP_URL = 'https://itemshop.gg/overwatch';
const OFFICIAL_SHOP_URL = 'https://us.shop.battle.net/en-us/family/overwatch';

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};

const CURRENCY_LABEL = { coins: 'monedas', credits: 'créditos' };

// Descarga la tienda (cacheada 10 min) y devuelve las secciones con sus artículos.
async function fetchShop() {
  const html = await cached('shop', 10 * 60 * 1000, async () => {
    const res = await fetch(SHOP_URL, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} al leer la tienda`);
    return res.text();
  });

  const $ = cheerio.load(html);
  const sections = [];

  $('h2').each((_, h2) => {
    const grid = $(h2).parent().next('div.isg-grid');
    if (!grid.length) return; // h2 que no son secciones de la tienda

    const items = [];
    grid.children().each((_, cell) => {
      const name = $(cell).find('p.truncate').first().text().trim();
      if (!name) return;

      const type = $(cell).find('p.truncate').eq(1).text().trim();
      const discount = $(cell).find('.isg-badge').first().text().trim();
      const cur = $(cell).find('[data-currency]').first();
      // Toma el primer span con un número (en USD el último span es solo la etiqueta "USD")
      const price = cur
        .find('span')
        .map((_, s) => $(s).text().trim())
        .get()
        .find((t) => /\d/.test(t)) || '';
      const currency = cur.attr('data-currency');

      let image = $(cell).find('.isg-card-media img').first().attr('src') || '';
      if (image.startsWith('//')) image = 'https:' + image;
      else if (image.startsWith('/')) image = 'https://itemshop.gg' + image;

      items.push({ name, type, discount, price, currency, image });
    });

    if (items.length) sections.push({ title: $(h2).text().trim(), items });
  });

  return sections;
}

function formatItem(item) {
  const price = item.price
    ? `${item.price}${['coins', 'usd'].includes(item.currency) || !item.currency ? '' : ` ${CURRENCY_LABEL[item.currency] || item.currency}`}`
    : '';
  const unit = item.currency === 'coins' ? ' 🪙' : '';
  const off = item.discount && /off/i.test(item.discount) ? ` (${item.discount})` : '';
  return `• ${item.name}${price ? ` — ${price}${unit}` : ''}${off}`;
}

// Devuelve el texto de una sección, recortado al límite de Discord (1024 por campo).
function formatSection(section, limit = 1000) {
  const lines = section.items.map(formatItem);
  let text = '';
  let shown = 0;
  for (const line of lines) {
    if ((text + line + '\n').length > limit - 40) break;
    text += line + '\n';
    shown++;
  }
  if (shown < lines.length) text += `… y ${lines.length - shown} más`;
  return text.trim();
}

// --- Packs: agrupación y traducción ---------------------------------------
// La tienda lista un pack y después sus aspectos sueltos. Se agrupan para
// anunciar un mensaje por pack con galería, en vez de fotos sueltas.

const BUNDLE_RE = /\s+(Mega Bundle|Collectors Bundle|Collector's Bundle|Bundle)$/i;
const isBundle = (item) => BUNDLE_RE.test(item.name || '');
const bundleBase = (name) => (name || '').replace(BUNDLE_RE, '').trim();
const skinHero = (item) => {
  const m = /^Skin\s*-\s*(.+)$/i.exec(item.type || '');
  return m ? m[1].trim() : null;
};

// Agrupa artículos en packs: un bundle encabeza; los aspectos siguientes con
// el mismo nombre base son suyos. Un bundle de héroe dentro de la colección
// (ej. "Winter Gala Anran Bundle" tras el Mega Bundle) queda dentro del
// grupo como sub-lote, sin cortar la colección. Lo demás va solo.
function groupItems(items) {
  const groups = [];
  let current = null;
  for (const item of items) {
    if (isBundle(item)) {
      const base = bundleBase(item.name);
      if (current && base.startsWith(current.base + ' ')) {
        current.members.push(item); // sub-lote de héroe de la misma colección
      } else {
        current = { head: item, base, members: [] };
        groups.push(current);
      }
    } else if (current && skinHero(item) && item.name === current.base) {
      current.members.push(item);
    } else {
      current = { head: item, base: item.name, members: [] };
      groups.push(current);
      if (!skinHero(item)) current = null; // artículos sueltos no juntan nada
    }
  }
  for (const g of groups) g.items = [g.head, ...g.members];
  return groups;
}

// Nombres de colección conocidos en español (verificados en prensa LatAm /
// pedido de Sofia). Sin entrada aquí, el nombre propio queda como viene.
const NAME_GLOSSARY_ES = [
  ['Winter Wonderland', 'Paraíso Invernal'],
  ['Winter Gala', 'Gala Invernal'],
  ['Darkblossom', 'Flor Oscura'],
  ['Royal Suit', 'Baraja Real'],
];

function translateName(name, lang = 'es') {
  if (lang !== 'es' || !name) return name;
  let out = name;
  for (const [en, es] of NAME_GLOSSARY_ES) {
    if (out === en || out.startsWith(en + ' ')) { out = es + out.slice(en.length); break; }
  }
  out = out
    .replace(/\s+Mega Bundle$/i, '')
    .replace(/\s+Collectors? Bundle$/i, '')
    .replace(/\s+Bundle$/i, '');
  if (/\s+Mega Bundle$/i.test(name)) return `Megalote ${out}`;
  if (/\s+Collectors? Bundle$/i.test(name)) return `Lote de coleccionista ${out}`;
  if (/\s+Bundle$/i.test(name)) return `Lote ${out}`;
  return out;
}

function translateType(type, lang = 'es') {
  if (!type) return '';
  const hero = /^Skin\s*-\s*(.+)$/i.exec(type);
  if (lang === 'es') {
    if (hero) return `Aspecto de ${hero[1].trim()}`;
    if (/^Bundles$/i.test(type)) return 'Lotes';
    return type;
  }
  return type;
}

// Título del grupo: nombre del pack, o "Nombre — Aspecto de Héroe" si es suelto.
function groupTitle(group, lang = 'es') {
  const name = translateName(group.head.name, lang);
  const hero = skinHero(group.head);
  if (hero && group.members.length === 0) {
    return lang === 'es' ? `${name} — Aspecto de ${hero}` : `${name} — ${hero} skin`;
  }
  return name;
}

// Precio con formato del idioma: es "6.900 🪙 (38% de descuento)".
function formatPrice(item, lang = 'es') {
  if (!item.price) return tx(lang).inStore;
  let price = item.price;
  if (lang === 'es') {
    if (/^[\d,]+$/.test(price)) price = price.replace(/,/g, '.'); // miles con punto
    else price = price.replace(/(\d)\.(\d)/, '$1,$2'); // decimales con coma
  }
  const unit = item.currency === 'coins' ? ' 🪙' : '';
  const m = /(\d+)\s*%\s*off/i.exec(item.discount || '');
  const off = m ? (lang === 'es' ? ` (${m[1]}% de descuento)` : ` (${m[1]}% off)`) : '';
  return `${price}${unit}${off}`;
}

// Descripción del pack: sección, precio, qué incluye y precio por separado.
function groupDescription(group, sectionTitle, lang = 'es') {
  const t = tx(lang);
  const lines = [
    sectionTitle === 'Seasonal Packs' ? t.season : t.weeklyShop,
    `**${formatPrice(group.head, lang)}**`,
  ];
  const skins = group.members.filter((i) => skinHero(i));
  const subBundles = group.members.filter((i) => isBundle(i));
  if (skins.length) {
    const heroes = skins.map((i) => skinHero(i)).join(', ');
    lines.push(t.shopIncludes(heroes));
    const prices = [...new Set(skins.map((i) => formatPrice(i, lang)))];
    lines.push(prices.length === 1 ? t.shopSkinsSeparate(prices[0]) : skins.map((i) => `• ${skinHero(i)}: ${formatPrice(i, lang)}`).join('\n'));
  }
  for (const sub of subBundles) {
    lines.push(t.shopAlsoBundle(translateName(sub.name, lang), formatPrice(sub, lang)));
  }
  if (!skins.length && !subBundles.length && group.head.type) {
    lines.splice(1, 0, translateType(group.head.type, lang));
  }
  return lines.join('\n');
}

module.exports = {
  fetchShop, formatSection, formatPrice, SHOP_URL, OFFICIAL_SHOP_URL,
  groupItems, translateName, translateType, groupTitle, groupDescription, isBundle, skinHero,
};
