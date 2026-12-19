const fs = require('fs');
const path = require('path');

// Guarda el estado del bot:
//  - seen: IDs de parches publicados
//  - shop: artículos de la tienda en la última revisión
//  - news: IDs de noticias de temporada ya avisadas
//  - languages: idioma de cada servidor ({ [guildId]: 'es' | 'en' }); sin entrada = DEFAULT_LANG
//  - guilds: configuración de avisos por servidor
//      ({ [guildId]: { channelId, roleId, categories: { parches, tienda, noticias } } })
//  - players: BattleTag vinculado a cada usuario de Discord ({ [userId]: { id, label } })
const STATE_FILE = path.join(__dirname, '..', 'data', 'state.json');
const MAX_SEEN = 200;
const DEFAULT_LANG = process.env.DEFAULT_LANG === 'en' ? 'en' : 'es';

const DEFAULT_CATEGORIES = { parches: true, tienda: true, noticias: true };

function loadState() {
  try {
    const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return {
      seen: Array.isArray(data.seen) ? data.seen : [],
      shop: Array.isArray(data.shop) ? data.shop : null,
      news: Array.isArray(data.news) ? data.news : null,
      languages: data.languages && typeof data.languages === 'object' ? data.languages : {},
      guilds: data.guilds && typeof data.guilds === 'object' ? data.guilds : {},
      players: data.players && typeof data.players === 'object' ? data.players : {},
      welcomed: Array.isArray(data.welcomed) ? data.welcomed : [],
      welcomeMessages: data.welcomeMessages && typeof data.welcomeMessages === 'object' ? data.welcomeMessages : {},
    };
  } catch {
    return { seen: [], shop: null, news: null, languages: {}, guilds: {}, players: {}, welcomed: [], welcomeMessages: {} };
  }
}

function saveState(state) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  const out = {
    seen: (state.seen || []).slice(-MAX_SEEN),
    shop: state.shop ?? null,
    news: state.news ? state.news.slice(-MAX_SEEN) : null,
    languages: state.languages || {},
    guilds: state.guilds || {},
    players: state.players || {},
    welcomed: state.welcomed || [],
    welcomeMessages: state.welcomeMessages || {},
  };
  fs.writeFileSync(STATE_FILE, JSON.stringify(out, null, 2));
}

// Idioma de un servidor. Los avisos automáticos (sin servidor concreto) usan DEFAULT_LANG.
function getLang(guildId) {
  return loadState().languages[guildId] || DEFAULT_LANG;
}

function setLang(guildId, lang) {
  const state = loadState();
  saveState({ ...state, languages: { ...state.languages, [guildId]: lang } });
}

// Configuración de avisos de un servidor, con valores por defecto si nunca se configuró.
function getGuildConfig(guildId) {
  const cfg = loadState().guilds[guildId] || {};
  return {
    channelId: cfg.channelId || null,
    roleId: cfg.roleId || null,
    categories: { ...DEFAULT_CATEGORIES, ...(cfg.categories || {}) },
  };
}

function setGuildConfig(guildId, patch) {
  const state = loadState();
  const current = getGuildConfig(guildId);
  const next = {
    channelId: patch.channelId !== undefined ? patch.channelId : current.channelId,
    roleId: patch.roleId !== undefined ? patch.roleId : current.roleId,
    categories: { ...current.categories, ...(patch.categories || {}) },
  };
  saveState({ ...state, guilds: { ...state.guilds, [guildId]: next } });
  return next;
}

// Servidores con canal de avisos configurado: [{ guildId, channelId, roleId, categories }]
function configuredGuilds() {
  return Object.entries(loadState().guilds)
    .filter(([, cfg]) => cfg && cfg.channelId)
    .map(([guildId]) => ({ guildId, ...getGuildConfig(guildId) }));
}

// BattleTag vinculado a un usuario de Discord, o null si no vinculó ninguno.
function getLinkedPlayer(userId) {
  return loadState().players[userId] || null;
}

function setLinkedPlayer(userId, player) {
  const state = loadState();
  const players = { ...state.players };
  if (player) players[userId] = player;
  else delete players[userId];
  saveState({ ...state, players });
}

function deleteGuild(guildId) {
  const state = loadState();
  const languages = { ...state.languages }; delete languages[guildId];
  const guilds = { ...state.guilds }; delete guilds[guildId];
  const welcomed = (state.welcomed || []).filter((id) => id !== guildId);
  const welcomeMessages = { ...(state.welcomeMessages || {}) }; delete welcomeMessages[guildId];
  saveState({ ...state, languages, guilds, welcomed, welcomeMessages });
}

// Presentación de bienvenida: una sola vez por servidor.
function alreadyWelcomed(guildId) {
  return (loadState().welcomed || []).includes(guildId);
}

function markWelcomed(guildId) {
  const state = loadState();
  if ((state.welcomed || []).includes(guildId)) return;
  saveState({ ...state, welcomed: [...(state.welcomed || []), guildId] });
}

function getWelcomeMessage(guildId) {
  return (loadState().welcomeMessages || {})[guildId] || null;
}
function setWelcomeMessage(guildId, channelId, messageId) {
  const state = loadState();
  saveState({ ...state, welcomeMessages: { ...(state.welcomeMessages || {}), [guildId]: { channelId, messageId } } });
}

module.exports = {
  loadState,
  saveState,
  getLang,
  setLang,
  getGuildConfig,
  setGuildConfig,
  configuredGuilds,
  getLinkedPlayer,
  setLinkedPlayer,
  DEFAULT_LANG, deleteGuild, alreadyWelcomed, markWelcomed, getWelcomeMessage, setWelcomeMessage };
