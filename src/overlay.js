const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { getHeroes, getPlayerCompetitive } = require('./api');
const { divisionName, roleName } = require('./locale');
const { createAdminHandler } = require('./admin');
const { isObject, readJson, writeJson } = require('./storage');

// Overlay para OBS con acceso por invitación (Fases 1 y 2).
//
// Datos: OverFast/Blizzard publican el competitivo de la temporada actual
// (no la carrera completa), así que la barra de temporada sale directo de
// los totales. Lo que no existe es el historial partida a partida: las
// últimas 10 se construyen comparando fotos de los totales por héroe.
// Si varias partidas llegan en una tanda, el orden es aproximado y la
// persona puede corregirlo a mano (decisión de diseño 2026-12-18).
const DATA_FILE = process.env.OVERLAY_DATA_FILE || path.join(__dirname, '..', 'data', 'overlay.json');
const ROLES_LIST = ['tank', 'damage', 'support'];
const PLATFORMS = ['pc', 'console'];
const RESULTS = ['win', 'loss', 'draw'];

let storeCache = null;
let heroesCache = { time: 0, byKey: {} };
let notifyFailure = null;

function emptyStore() {
  return { overlays: {}, access: {}, requests: [], readerPairs: [] };
}

// Aquí están los accesos pagados: si algo no calza, se trata como archivo dañado
// (respaldo y copia conservada), nunca como un almacén vacío.
const isValidStore = (data) => isObject(data.overlays)
  && (data.access == null || isObject(data.access))
  && ['requests', 'readerPairs'].every((k) => data[k] == null || Array.isArray(data[k]));

function loadStore() {
  if (storeCache) return storeCache;
  const store = readJson(DATA_FILE, { isValid: isValidStore }) || emptyStore();
  store.access ??= {};
  store.requests ??= [];
  store.readerPairs ??= [];
  storeCache = store;
  return storeCache;
}

// Acceso por invitación: la dueña (OVERLAY_OWNER_ID) siempre puede usar y
// administrar el overlay; el resto solo si ella lo autorizó. Sin dueña
// configurada nadie puede administrar ni activar: cerrado por defecto.
function ownerId() {
  return String(process.env.OVERLAY_OWNER_ID || '').trim() || null;
}

function isOwner(userId) {
  const owner = ownerId();
  return Boolean(owner && String(userId) === owner);
}

const ACCESS_MONTHS = [1, 2, 3, 6, 12];

function validMonths(months) {
  const n = Number(months);
  return ACCESS_MONTHS.includes(n) ? n : 1;
}

function addMonths(date, months) {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + validMonths(months));
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

function accessActive(info, now = Date.now()) {
  if (!info || info.status === 'expired' || info.status === 'paused') return false;
  if (!info.expiresAt) return true;
  return new Date(info.expiresAt).getTime() > now;
}

function isPaused(info) {
  return Boolean(info && info.status === 'paused');
}

function hasAccess(userId) {
  return isOwner(userId) || accessActive(loadStore().access[String(userId)]);
}

// months=null conserva el comportamiento antiguo (sin vencimiento) para
// autorizaciones hechas por comando; el panel siempre manda meses.
function grantAccess(userId, grantedBy, months = null, now = new Date()) {
  const store = loadStore();
  const id = String(userId);
  const existing = store.access[id];
  if (existing && accessActive(existing, now.getTime()) && months == null) return false;
  if (existing && isPaused(existing) && months == null) return false;
  if (existing && (accessActive(existing, now.getTime()) || isPaused(existing)) && (existing.expiresAt || isPaused(existing))) {
    return renewAccess(userId, months, grantedBy, now);
  }
  const entry = existing || { grantedAt: now.toISOString(), grantedBy: String(grantedBy) };
  entry.status = 'active';
  delete entry.expiredAt;
  delete entry.pausedAt;
  delete entry.pausedBy;
  if (months === 'none' || months === 0 || months === '0') {
    delete entry.months;
    delete entry.expiresAt;
    delete entry.expiryNoticeFor;
  } else if (months != null) {
    entry.months = validMonths(months);
    entry.expiresAt = addMonths(now, months).toISOString();
    delete entry.expiryNoticeFor;
  }
  store.access[id] = entry;
  saveStore();
  return true;
}

// Renovar una cuenta pausada suma meses a su vencimiento congelado y la
// deja pausada: solo Reanudar vuelve a encender el overlay y el reloj.
function renewAccess(userId, months, renewedBy, now = new Date()) {
  const store = loadStore();
  const id = String(userId);
  const entry = store.access[id] || { grantedAt: now.toISOString(), grantedBy: String(renewedBy) };
  const paused = isPaused(entry);
  if (months === 'none' || months === 0 || months === '0') {
    delete entry.months;
    delete entry.expiresAt;
    delete entry.expiryNoticeFor;
    entry.status = paused ? 'paused' : 'active';
    entry.renewedAt = now.toISOString();
    entry.renewedBy = String(renewedBy);
    delete entry.expiredAt;
    store.access[id] = entry;
    saveStore();
    return entry;
  }
  const current = entry.expiresAt ? new Date(entry.expiresAt) : null;
  const base = current && (paused || current.getTime() > now.getTime()) ? current : now;
  entry.months = validMonths(months);
  entry.expiresAt = addMonths(base, months).toISOString();
  entry.status = paused ? 'paused' : 'active';
  entry.renewedAt = now.toISOString();
  entry.renewedBy = String(renewedBy);
  delete entry.expiredAt;
  delete entry.expiryNoticeFor;
  store.access[id] = entry;
  saveStore();
  return entry;
}

// Pausar apaga el overlay sin borrar la autorización ni el historial:
// el enlace deja de mostrar datos y el vencimiento queda congelado.
// Al reanudar, la fecha hasta se corre todo el tiempo que estuvo pausada.
function pauseAccess(userId, pausedBy, now = new Date()) {
  const store = loadStore();
  const id = String(userId);
  const entry = store.access[id];
  if (!entry) return null;
  if (isPaused(entry)) return entry;
  if (!accessActive(entry, now.getTime())) return null;
  entry.status = 'paused';
  entry.pausedAt = now.toISOString();
  entry.pausedBy = String(pausedBy);
  saveStore();
  return entry;
}

function resumeAccess(userId, resumedBy, now = new Date()) {
  const store = loadStore();
  const id = String(userId);
  const entry = store.access[id];
  if (!entry || !isPaused(entry)) return null;
  if (entry.expiresAt && entry.pausedAt) {
    const pausedMs = Math.max(0, now.getTime() - new Date(entry.pausedAt).getTime());
    entry.expiresAt = new Date(new Date(entry.expiresAt).getTime() + pausedMs).toISOString();
    delete entry.expiryNoticeFor;
  }
  entry.status = 'active';
  entry.resumedAt = now.toISOString();
  entry.resumedBy = String(resumedBy);
  delete entry.pausedAt;
  delete entry.pausedBy;
  saveStore();
  return entry;
}

// Aviso 3 días antes (una vez por vencimiento) y corte automático al vencer.
async function checkExpirations({ now = new Date(), notify } = {}) {
  const store = loadStore();
  const nowMs = now.getTime();
  const result = { notified: [], expired: [] };
  let changed = false;
  for (const [userId, info] of Object.entries(store.access)) {
    if (!info.expiresAt || info.status === 'expired' || isPaused(info)) continue;
    const expiresMs = new Date(info.expiresAt).getTime();
    if (expiresMs <= nowMs) {
      info.status = 'expired';
      info.expiredAt = now.toISOString();
      delete store.overlays[userId];
      result.expired.push(userId);
      changed = true;
    } else if (expiresMs - nowMs <= 3 * 24 * 60 * 60 * 1000 && info.expiryNoticeFor !== info.expiresAt) {
      info.expiryNoticeFor = info.expiresAt;
      changed = true;
      result.notified.push(userId);
      if (notify) {
        await notify({ userId, expiresAt: info.expiresAt, lang: store.overlays[userId]?.lang || 'es' }).catch(() => {});
      }
    }
  }
  if (changed) saveStore();
  return result;
}

// Quitar el acceso también borra el overlay: el enlace deja de funcionar.
function revokeAccess(userId) {
  const store = loadStore();
  const id = String(userId);
  const hadAccess = Boolean(store.access[id]);
  const hadOverlay = Boolean(store.overlays[id]);
  delete store.access[id];
  delete store.overlays[id];
  if (hadAccess || hadOverlay) saveStore();
  return { hadAccess, hadOverlay };
}

// Pedidos del overlay: quedan registrados en el panel de la dueña,
// sin DM. Anti-spam: un pedido por persona cada 24 h.
function addRequest({ userId, tag, guildName, guildId }) {
  const store = loadStore();
  const now = Date.now();
  const recent = store.requests.some((r) => r.userId === String(userId)
    && now - new Date(r.requestedAt).getTime() < 24 * 60 * 60 * 1000);
  if (recent) return { ok: false, reason: 'recent' };
  const request = {
    id: crypto.randomBytes(8).toString('hex'),
    userId: String(userId),
    tag: String(tag || ''),
    guildName: String(guildName || ''),
    guildId: guildId ? String(guildId) : null,
    requestedAt: new Date(now).toISOString(),
    status: 'pending',
  };
  store.requests.push(request);
  saveStore();
  return { ok: true, request };
}

function listRequests() {
  return loadStore().requests.filter((r) => r.status === 'pending');
}

function resolveRequest(id, status, resolvedBy, months = 1) {
  const store = loadStore();
  const request = store.requests.find((r) => r.id === String(id) && r.status === 'pending');
  if (!request) return null;
  request.status = status;
  request.resolvedAt = new Date().toISOString();
  request.resolvedBy = String(resolvedBy);
  saveStore();
  if (status === 'approved') grantAccess(request.userId, resolvedBy, months);
  return request;
}

function listAccess() {
  return Object.entries(loadStore().access)
    .map(([userId, info]) => ({ userId, ...info }))
    .sort((a, b) => String(a.grantedAt).localeCompare(String(b.grantedAt)));
}

// Enlace de configuración de un solo uso para el panel privado: la dueña lo
// pide por Discord y pega ahí el Client Secret directo en su servidor,
// sin que pase por el chat.
function createAdminSetupToken() {
  const token = crypto.randomBytes(24).toString('base64url');
  const store = loadStore();
  store.adminSetup = {
    tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
    expiresAt: Date.now() + 15 * 60 * 1000,
  };
  saveStore();
  return token;
}

function consumeAdminSetupToken(token) {
  const store = loadStore();
  const setup = store.adminSetup;
  if (!setup || setup.expiresAt < Date.now()) return false;
  const hash = crypto.createHash('sha256').update(String(token || '')).digest('hex');
  const ok = hash.length === setup.tokenHash.length
    && crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(setup.tokenHash));
  if (ok) {
    delete store.adminSetup;
    saveStore();
  }
  return ok;
}

function adminSetupTokenValid(token) {
  const setup = loadStore().adminSetup;
  if (!setup || setup.expiresAt < Date.now()) return false;
  const hash = crypto.createHash('sha256').update(String(token || '')).digest('hex');
  return hash.length === setup.tokenHash.length
    && crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(setup.tokenHash));
}

function saveStore() {
  writeJson(DATA_FILE, loadStore());
}

function getOverlay(userId) {
  return loadStore().overlays[userId] || null;
}

function findByToken(token) {
  if (!token || token.length < 20) return null;
  const record = Object.values(loadStore().overlays).find((o) => o.token === token) || null;
  return record && hasAccess(record.userId) ? record : null;
}

function deleteOverlay(userId) {
  const store = loadStore();
  const existed = Boolean(store.overlays[userId]);
  delete store.overlays[userId];
  saveStore();
  return existed;
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// Versión de la forma de contar. Una foto guardada sin ella viene de la fuente
// anterior y no es comparable: la primera lectura nueva solo fija el punto de partida.
const SNAPSHOT_VERSION = 2;

// Número de una temporada normal. Blizzard también publica nulo, 0 (sin
// temporada de Overwatch 2) y valores fuera de rango.
const validSeason = (n) => Number.isInteger(n) && n > 0 && n < 100;

// Al jugar 6v6 por rol, Blizzard cambia el perfil a un total aparte y pega un
// 66 a la temporada (26 → 2666). Al volver a 5v5 regresa el total normal.
function parseSeason(n) {
  if (validSeason(n)) return { season: n, mode: null };
  if (n % 100 === 66 && validSeason(Math.floor(n / 100))) return { season: Math.floor(n / 100), mode: '6v6' };
  return { season: null, mode: null };
}

// Totales de un cajón (plataforma) del perfil. Manda «all-heroes», el total
// oficial: sumar héroes pierde las partidas repartidas entre varios, porque
// Blizzard redondea y ninguno queda con la partida completa.
function careerTotals(careerStats) {
  const heroes = {};
  let official = {};
  for (const [key, categories] of Object.entries(careerStats || {})) {
    const stats = (categories || []).find((c) => c.category === 'game')?.stats || [];
    const game = Object.fromEntries(stats.map((s) => [s.key, s.value]));
    if (key === 'all-heroes') official = game;
    else heroes[key] = { played: num(game.games_played), won: num(game.games_won), lost: num(game.games_lost), time: num(game.time_played), winRate: game.win_percentage ?? null };
  }
  const sum = (field) => Object.values(heroes).reduce((total, h) => total + h[field], 0);
  const pick = (key, field) => (official[key] == null ? sum(field) : num(official[key]));
  return {
    general: {
      played: pick('games_played', 'played'),
      won: pick('games_won', 'won'),
      lost: pick('games_lost', 'lost'),
      time: pick('time_played', 'time'),
    },
    heroes,
  };
}

// Foto comparable de una plataforma del perfil: temporada, rangos y totales
// por rol/héroe.
function snapshotFrom(profile, platform = 'pc', heroRoles = {}) {
  const summary = profile?.summary;
  const comp = summary?.competitive?.[platform] || {};
  const { general, heroes } = careerTotals(profile?.stats?.[platform]?.competitive?.career_stats);
  const roles = Object.fromEntries(ROLES_LIST.map((r) => [r, { played: 0, won: 0, lost: 0, time: 0 }]));
  for (const [key, h] of Object.entries(heroes)) {
    const role = roles[heroRoles[key]];
    if (role) for (const field of Object.keys(role)) role[field] += h[field];
  }
  const { season, mode } = parseSeason(comp.season);
  return {
    v: SNAPSHOT_VERSION,
    season,
    mode,
    oddSeason: comp.season && !season ? comp.season : null,
    empty: !general.played && !general.time,
    username: summary?.username || null,
    ranks: Object.fromEntries(ROLES_LIST.map((r) => [r, comp[r] || null])),
    general,
    roles,
    heroes,
    // Cuándo actualizó Blizzard el perfil; «at» es cuándo lo leyó Athena.
    publishedAt: summary?.last_updated_at ? new Date(summary.last_updated_at * 1000).toISOString() : null,
    at: new Date().toISOString(),
  };
}

// Una foto por plataforma, con una sola consulta: el perfil trae las dos.
async function fetchSnapshots(playerId) {
  const [profile, heroes] = await Promise.all([
    getPlayerCompetitive(playerId),
    heroesByKey().catch(() => heroesCache.byKey), // sin la lista solo falta el rol automático
  ]);
  const heroRoles = Object.fromEntries(Object.values(heroes).map((h) => [h.key, h.role]));
  return Object.fromEntries(PLATFORMS.map((platform) => [platform, snapshotFrom(profile, platform, heroRoles)]));
}

async function heroesByKey() {
  if (Date.now() - heroesCache.time < 60 * 60 * 1000 && Object.keys(heroesCache.byKey).length) {
    return heroesCache.byKey;
  }
  const heroes = await getHeroes('es');
  heroesCache = {
    time: Date.now(),
    byKey: Object.fromEntries(heroes.map((h) => [h.key, h])),
  };
  return heroesCache.byKey;
}

function newToken() {
  return crypto.randomBytes(24).toString('base64url');
}

// Reactivar con el mismo BattleTag conserva la franja, los totales y los
// ajustes; con otro, parte de cero y solo mantiene el enlace y el lector.
function createOverlay({ userId, player, role, lang, snapshots }) {
  const store = loadStore();
  const previous = store.overlays[userId];
  const same = Boolean(previous?.player?.id) && previous.player.id.toLowerCase() === player.id.toLowerCase();
  const chosenRole = ROLES_LIST.includes(role) ? role : null;
  const record = same ? { ...previous, player } : {
    userId,
    player,
    platform: 'pc',
    role: 'support',
    lang: ['es', 'en'].includes(lang) ? lang : previous?.lang === 'en' ? 'en' : 'es',
    autoRole: true,
    readerMode: previous?.readerMode !== false,
    manualRoleAt: null,
    token: previous?.token || newToken(),
    readerKeyHash: previous?.readerKeyHash || null,
    liveRole: previous?.liveRole || null,
    createdAt: previous?.createdAt || new Date().toISOString(),
    snapshot: null,
    matches: [],
  };
  if (chosenRole) Object.assign(record, { role: chosenRole, autoRole: true, manualRoleAt: null });
  applySnapshot(record, snapshots);
  store.overlays[userId] = record;
  saveStore();
  return record;
}

function rotateToken(userId) {
  const record = getOverlay(userId);
  if (!record) return null;
  record.token = newToken();
  saveStore();
  return record;
}

function addManualMatch(userId, hero, result) {
  const record = getOverlay(userId);
  if (!record || !RESULTS.includes(result)) return null;
  const match = {
    id: crypto.randomUUID(),
    hero: hero || null,
    result,
    source: 'manual',
    pending: true,
    at: new Date().toISOString(),
  };
  record.matches.push(match);
  record.matches = record.matches.slice(-50);
  saveStore();
  return match;
}

function undoLastMatch(userId) {
  const record = getOverlay(userId);
  if (!record?.matches.length) return null;
  const removed = record.matches.pop();
  saveStore();
  return removed;
}

// Posición 1 = la más reciente (la de más a la izquierda en el widget).
function correctMatch(userId, position, patch) {
  const record = getOverlay(userId);
  if (!record) return null;
  const index = record.matches.length - position;
  if (index < 0 || index >= record.matches.length) return null;
  if (patch.hero !== undefined) record.matches[index].hero = patch.hero;
  if (patch.result && RESULTS.includes(patch.result)) record.matches[index].result = patch.result;
  record.matches[index].source = 'manual';
  saveStore();
  return record.matches[index];
}

function setLangOverlay(userId, lang) {
  const record = getOverlay(userId);
  if (!record || !['es', 'en'].includes(lang)) return null;
  record.lang = lang;
  saveStore();
  return record;
}

// Modos del emblema: un rol fijo manda y apaga el modo lector hasta que
// la persona vuelva a elegirlo; el modo lector (última opción de
// /overlay rol) sigue lo que detecte el programa que lee la pantalla.
// El último rol detectado persiste: si se cierra el juego o el lector,
// la insignia se queda en ese rol hasta que el lector detecte otro o la
// persona elija un rol fijo. Sin detección nunca, manda el rol tardío.
function setRole(userId, role) {
  const record = getOverlay(userId);
  if (!record) return null;
  if (role === 'lector' || role === 'auto') {
    record.autoRole = true;
    record.readerMode = true;
    record.manualRoleAt = null;
  } else if (ROLES_LIST.includes(role)) {
    record.role = role;
    record.autoRole = false;
    record.readerMode = false;
    record.manualRoleAt = new Date().toISOString();
    // El rol fijo manda, pero el último rol del lector se conserva:
    // al volver a «Automático con el lector» se retoma tal cual.
  } else return null;
  saveStore();
  return record;
}

// Lector local de héroe/rol (Fase 2, prueba de la dueña): un programa en
// su PC reconoce el héroe en el HUD y avisa solo héroe+rol. Clave propia,
// separada del enlace de OBS, guardada como hash y revocable sin tocar
// el overlay. El último rol detectado se guarda en los datos del
// overlay y no vence: sobrevive a cerrar el juego, el lector y Athena.

function createReaderKey(userId) {
  const record = getOverlay(userId);
  if (!record) return null;
  const key = crypto.randomBytes(24).toString('base64url');
  record.readerKeyHash = crypto.createHash('sha256').update(key).digest('hex');
  saveStore();
  return key;
}

function revokeReaderKey(userId) {
  const record = getOverlay(userId);
  if (!record) return false;
  const had = Boolean(record.readerKeyHash);
  record.readerKeyHash = null;
  // Apagar el lector corta la clave, no la insignia: se queda en el
  // último rol detectado hasta que la persona elija otro modo.
  saveStore();
  return had;
}

function findByReaderKey(key) {
  if (!key || String(key).length < 20) return null;
  const hash = crypto.createHash('sha256').update(String(key)).digest('hex');
  const record = Object.values(loadStore().overlays).find((o) => {
    if (!o.readerKeyHash || o.readerKeyHash.length !== hash.length) return false;
    return crypto.timingSafeEqual(Buffer.from(o.readerKeyHash), Buffer.from(hash));
  }) || null;
  return record && hasAccess(record.userId) ? record : null;
}

// Vinculación del lector sin pegar claves (instalador de un clic):
// el programa pide un código corto, la persona lo aprueba en Discord con
// /overlay lector y el programa reclama su clave sola. El código visible
// y el secreto del programa se guardan como hash; la clave del lector se
// crea recién al reclamar, así nunca queda en claro en el servidor.
// Solo personas con overlay autorizado y vigente pueden aprobar.
const READER_PAIR_TTL_MS = 10 * 60 * 1000;
const PAIR_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sin O/0/I/1/L

function pairHash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function normalizePairCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function pruneReaderPairs(now = Date.now()) {
  const store = loadStore();
  const before = store.readerPairs.length;
  store.readerPairs = store.readerPairs.filter((p) => p.expiresAt > now);
  if (store.readerPairs.length !== before) saveStore();
}

function startReaderPair(now = Date.now()) {
  pruneReaderPairs(now);
  const store = loadStore();
  if (store.readerPairs.length >= 50) return null;
  let userCode = '';
  for (let i = 0; i < 8; i++) userCode += PAIR_ALPHABET[crypto.randomInt(PAIR_ALPHABET.length)];
  const deviceCode = crypto.randomBytes(24).toString('base64url');
  store.readerPairs.push({
    userCodeHash: pairHash(userCode),
    deviceHash: pairHash(deviceCode),
    userId: null,
    createdAt: now,
    expiresAt: now + READER_PAIR_TTL_MS,
  });
  saveStore();
  return {
    userCode: `${userCode.slice(0, 4)}-${userCode.slice(4)}`,
    deviceCode,
    expiresInSeconds: READER_PAIR_TTL_MS / 1000,
  };
}

function approveReaderPair(userId, code, now = Date.now()) {
  pruneReaderPairs(now);
  if (!hasAccess(userId) || !getOverlay(userId)) return { ok: false, reason: 'sin-acceso' };
  const normalized = normalizePairCode(code);
  if (normalized.length !== 8) return { ok: false, reason: 'codigo' };
  const store = loadStore();
  const pair = store.readerPairs.find((p) => p.userCodeHash === pairHash(normalized) && !p.userId);
  if (!pair) return { ok: false, reason: 'codigo' };
  // Una sola vinculación pendiente por persona: la nueva reemplaza a la vieja.
  store.readerPairs = store.readerPairs.filter((p) => p === pair || p.userId !== String(userId));
  pair.userId = String(userId);
  pair.approvedAt = now;
  saveStore();
  return { ok: true };
}

function claimReaderPair(deviceCode, now = Date.now()) {
  pruneReaderPairs(now);
  const store = loadStore();
  const index = store.readerPairs.findIndex((p) => p.deviceHash === pairHash(deviceCode || ''));
  if (index < 0) return { status: 'vencido' };
  const pair = store.readerPairs[index];
  if (!pair.userId) return { status: 'esperando' };
  store.readerPairs.splice(index, 1);
  saveStore();
  // Si el acceso venció o se revocó entre aprobar y reclamar, no hay clave.
  if (!hasAccess(pair.userId) || !getOverlay(pair.userId)) return { status: 'sin-acceso' };
  const key = createReaderKey(pair.userId);
  const record = getOverlay(pair.userId);
  return { status: 'ok', key, lang: record.lang === 'en' ? 'en' : 'es' };
}

function reportLiveRole(record, { hero, role } = {}, now = Date.now()) {
  if (!record || !ROLES_LIST.includes(role)) return null;
  const cleanHero = String(hero || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40) || null;
  record.liveRole = { hero: cleanHero, role, at: new Date(now).toISOString() };
  saveStore();
  return record.liveRole;
}

// Rol que muestra el widget: en modo lector, el último rol detectado,
// aunque la señal sea vieja (juego o lector cerrados). Sin detección
// nunca, o con rol fijo, manda el rol guardado de siempre.
function effectiveRole(record) {
  const live = record.liveRole;
  if (record.autoRole && record.readerMode !== false && live && ROLES_LIST.includes(live.role)) {
    return live.role;
  }
  return record.role;
}

function delta(a, b) {
  return {
    played: num(b?.played) - num(a?.played),
    won: num(b?.won) - num(a?.won),
    lost: num(b?.lost) - num(a?.lost),
    time: num(b?.time) - num(a?.time),
  };
}

// Convierte la diferencia entre dos fotos en partidas detectadas.
// El total general manda cuántas partidas fueron; los héroes dicen quién y con
// qué resultado. Si en la partida se usaron varios, el principal es el de más
// tiempo, aunque Blizzard no le sume la partida a ninguno.
function detectMatches(prev, next) {
  const general = delta(prev.general, next.general);
  if (general.played <= 0) return { matches: [], role: null };

  const draws = Math.max(0, general.played - general.won - general.lost);
  const slots = [
    ...Array(Math.max(0, general.won)).fill('win'),
    ...Array(Math.max(0, general.lost)).fill('loss'),
    ...Array(draws).fill('draw'),
  ].slice(0, general.played);
  while (slots.length < general.played) slots.push('draw');

  const heroDeltas = Object.keys({ ...prev.heroes, ...next.heroes })
    .map((key) => ({ key, ...delta(prev.heroes[key], next.heroes[key]) }))
    .filter((h) => h.played > 0 || h.won > 0 || h.lost > 0 || h.time > 0)
    .sort((a, b) => b.time - a.time);

  // Contra cero, el porcentaje de victorias de cada héroe es de estas mismas
  // partidas: con 100 % solo estuvo en victorias, y sin porcentaje en ninguna.
  const rates = Object.fromEntries(Object.entries(next.heroes).map(([key, h]) => [key, num(h.winRate)]));
  const useRates = prev === NO_TOTALS && Object.values(rates).some((rate) => rate > 0);
  const fits = (h, result) => !useRates || (result === 'win' ? rates[h.key] > 0 : rates[h.key] < 100);

  const remaining = heroDeltas.map((h) => ({ ...h }));
  const picked = slots.map(() => null);
  const take = (i, candidates) => {
    const hero = candidates.sort((a, b) => b.time - a.time || b.played - a.played)[0];
    if (!hero) return;
    picked[i] = hero.key;
    hero.played = Math.max(0, hero.played - 1);
    if (slots[i] === 'win') hero.won = Math.max(0, hero.won - 1);
    if (slots[i] === 'loss') hero.lost = Math.max(0, hero.lost - 1);
    hero.time = 0; // el tiempo ya se usó para elegir al principal
  };
  // En una tanda, primero las partidas que Blizzard sí le sumó a un héroe; las
  // que quedan (repartidas entre varios) toman al de más tiempo sin usar.
  if (slots.length > 1) {
    slots.forEach((result, i) => {
      const field = result === 'win' ? 'won' : result === 'loss' ? 'lost' : 'played';
      take(i, remaining.filter((h) => h[field] > 0));
    });
  }
  slots.forEach((result, i) => {
    if (!picked[i]) take(i, remaining.filter((h) => (h.time > 0 || h.played > 0) && fits(h, result)));
  });
  const matches = slots.map((result, i) => ({ hero: picked[i], result, source: 'auto', pending: false, at: next.at }));

  // Rol autodetectado: el rol cuyas partidas subieron más en la tanda.
  const roleDeltas = ROLES_LIST
    .map((role) => ({ role, ...delta(prev.roles[role], next.roles[role]) }))
    .filter((r) => r.played > 0 || r.time > 0)
    .sort((a, b) => b.played - a.played || b.time - a.time);
  const [first, second] = roleDeltas;
  // Con igual cantidad de partidas no se decide, salvo que nadie las sume
  // (partida repartida): ahí manda el tiempo.
  const role = first && (!second || first.played > second.played || (!first.played && first.time > second.time))
    ? first.role
    : null;

  return { matches, role };
}

// Los cajones de un overlay. El primero vive en el registro mismo, donde
// siempre estuvo (`platform` dice cuál es), y el de la otra plataforma en
// `second`: así los overlays ya activados siguen valiendo sin convertirlos.
function boxesOf(record) {
  const first = record.platform === 'console' ? 'console' : 'pc';
  return [
    { platform: first, state: record },
    { platform: first === 'pc' ? 'console' : 'pc', state: record.second || {} },
  ];
}

// La temporada actual es la más alta vista en cualquier cajón de la persona.
function currentSeason(record) {
  const seasons = boxesOf(record)
    .flatMap(({ state }) => [state.snapshot?.season, state.parked?.snapshot?.season]).filter(validSeason);
  return seasons.length ? Math.max(...seasons) : null;
}

// Todos los totales guardados (hasta cuatro: PC y consola, 5v5 y 6v6) y si
// cuentan: solo los de la temporada actual.
function totalsOf(record) {
  const season = currentSeason(record);
  return boxesOf(record).flatMap(({ platform, state }) => [state.snapshot, state.parked?.snapshot]
    .filter(Boolean)
    .map((snapshot) => ({ platform, snapshot, counts: season != null && snapshot.season === season })));
}

const NO_TOTALS = { general: {}, heroes: {}, roles: {} };
const sameTotals = (a, b) => a.general.played === b.general.played && num(a.general.time) === num(b.general.time);

const HOUR = 60 * 60 * 1000;
const since = (iso, next) => Date.parse(next.at) - Date.parse(iso);

// ¿Los totales partieron de nuevo? En una misma temporada solo suben; también
// lo delata un héroe que perdió tiempo, aunque el total general sea mayor. No
// se miran victorias y derrotas: Blizzard puede corregir un resultado.
const restarted = (prev, next) => next.general.played < num(prev.general.played)
  || next.general.time < num(prev.general.time)
  || Object.entries(prev.heroes || {}).some(([key, h]) => num(next.heroes[key]?.time) < num(h.time));

// ¿La foto trae todavía las partidas de antes, más otras?
const carries = (prev, next) => num(prev.general.played) > 0
  && next.general.played > prev.general.played && !restarted(prev, next)
  && [[prev.general, next.general], ...Object.entries(prev.heroes || {}).map(([key, h]) => [h, next.heroes[key]])]
    .every(([a, b]) => ['played', 'won', 'lost'].every((k) => num(b?.[k]) >= num(a[k])));

// Los totales de antes de la temporada nueva. Si bajaron hace poco, lo que se ve
// desde entonces ya puede ser de la nueva: lo antiguo es lo de antes de la baja.
const oldTotals = (state, next) => (
  state.peak?.droppedAt && since(state.peak.droppedAt, next) < 48 * HOUR ? state.peak : state.snapshot);

// Decide contra qué comparar una foto nueva: { ignore } si no es confiable,
// { from } si se puede comparar, o nada si solo fija el punto de partida.
function baselineFor(state, next) {
  const prev = state.snapshot;
  if (validSeason(prev.season) && next.oddSeason) return { ignore: 'especial' };
  // Un cajón que no traía número (partidas del juego original) y ahora sí
  // también estrena temporada. La 6v6 sin número previo es otro total.
  const newSeason = next.season != null && next.season !== prev.season
    && (validSeason(prev.season) || (prev.v === SNAPSHOT_VERSION && !prev.empty && !prev.oddSeason && !next.mode));
  if (newSeason) {
    if (next.season < prev.season) return { ignore: 'temporada' }; // lectura vieja
    const old = oldTotals(state, next);
    // Número nuevo con los totales antiguos: los nuevos todavía no llegan.
    if (!next.empty && sameTotals(old, next)) return { ignore: 'temporada' };
    // Los antiguos más otras partidas: contarlas contra cero las inventaría.
    // Pasado un día se acepta el total, sin llevarlo a la franja.
    if (carries(old, next)) {
      const waiting = state.ignored?.reason === 'arrastre' && since(state.ignored.since, next) >= 24 * HOUR;
      return waiting ? { reset: true } : { ignore: 'arrastre' };
    }
    // Contra cero, para no perder sus primeras partidas.
    return { from: NO_TOTALS, reset: true };
  }
  if (next.empty && num(prev.general?.played) > 0) return { ignore: 'vacio' };
  if (next.season != null && next.season === prev.season && (next.mode || null) !== (prev.mode || null)) {
    return { ignore: 'temporada' };
  }
  // Sin un punto de partida comparable no se sabe qué partidas son nuevas.
  const comparable = prev.v === SNAPSHOT_VERSION
    && (validSeason(prev.season) || (!prev.empty && next.season == null));
  if (!comparable) return {};

  const peak = state.peak;
  if (restarted(prev, next)) {
    // Puede ser un error pasajero o una temporada cuyo número aún no llega: se
    // espera una lectura más y se recuerda el total más alto.
    if (state.ignored?.reason !== 'baja') return { ignore: 'baja' };
    return { peak: { ...(peak || prev), droppedAt: next.at } };
  }
  if (!peak) return { from: prev };
  if (next.general.played <= prev.general.played) return { peak };
  // Volvió a subir. Si el tiempo jugado no supera al de antes de la baja, son
  // las mismas partidas que regresan; si lo supera, hubo partidas nuevas.
  if (next.general.time <= peak.general.time) return next.general.played < peak.general.played ? { peak } : {};
  return { from: next.general.played > peak.general.played ? peak : prev };
}

// Pone al día un cajón con su foto nueva. Devuelve { ignored } si no sirve;
// si no, contra qué comparar para sacar partidas (`from`) o si recién entra a
// contar (`entering`), que fija el punto de partida sin inventar partidas.
function updateBox(state, next) {
  // 5v5 y 6v6 por rol llevan totales separados: se guarda el que deja de verse
  // y cada uno se compara solo consigo mismo, también al cambiar de temporada.
  // Totales antiguos con otro número son una lectura a medias, que baselineFor descarta.
  const seen = state.snapshot;
  if (seen && next.season != null && validSeason(seen.season) && next.season >= seen.season && !next.empty
    && (next.mode || null) !== (seen.mode || null) && !sameTotals(oldTotals(state, next), next)
    && !(next.season !== seen.season && carries(oldTotals(state, next), next))) {
    const back = state.parked;
    state.parked = { snapshot: seen, peak: state.peak || null };
    // Una cola nunca vista fija su punto de partida, salvo que estrene
    // temporada: ahí todo lo que trae es nuevo y se compara contra cero.
    if (back || next.season === seen.season) {
      state.snapshot = back?.snapshot || null;
      state.peak = back?.peak || null;
    }
  }
  const prev = state.snapshot;
  if (!prev) {
    state.snapshot = next;
    state.ignored = null;
    return { entering: true };
  }

  const { ignore, from, peak, reset = false } = baselineFor(state, next);
  if (ignore) {
    // Se conserva todo lo mostrado; /overlay estado explica por qué.
    state.ignored = { reason: ignore, since: state.ignored?.reason === ignore ? state.ignored.since : next.at };
    return { ignored: ignore };
  }
  state.ignored = null;
  state.peak = peak || null;
  // Si el número de temporada no viene, sigue valiendo el último válido.
  state.snapshot = {
    ...next,
    season: next.season ?? prev.season ?? null,
    mode: next.season == null ? prev.mode || null : next.mode,
  };
  return { from, entering: !from && (reset || !validSeason(prev.season)) };
}

// Suma a la franja las partidas detectadas. Una registrada a mano no se
// duplica cuando el automático la detecta después: se marca como confirmada
// y se conserva el personaje que la persona eligió.
// `until`: lo registrado después de esa fecha no puede estar entre lo detectado.
function addDetected(record, matches, until = null) {
  let added = 0;
  for (const detected of matches) {
    const waiting = record.matches.filter((m) => m.pending && m.result === detected.result
      && !(until && m.at && m.at > until));
    const pending = waiting.find((m) => !detected.hero || !m.hero || m.hero === detected.hero) || waiting[0];
    if (pending) {
      pending.pending = false;
      if (!pending.hero) pending.hero = detected.hero;
    } else {
      record.matches.push({ id: crypto.randomUUID(), ...detected });
      added++;
    }
  }
  return added;
}

// El total de un cajón que entra a contar puede traer ya una partida
// registrada a mano: con mismo héroe y resultado se confirma, sin sumarla otra vez.
function confirmIncluded(record, snapshot) {
  const left = {};
  for (const m of record.matches) {
    if (!m.pending || !m.hero || (m.at && snapshot.publishedAt && m.at > snapshot.publishedAt)) continue;
    const h = snapshot.heroes?.[m.hero];
    if (!h) continue;
    left[m.hero] ??= { win: h.won, loss: h.lost, draw: h.played - h.won - h.lost };
    if (left[m.hero][m.result] > 0) {
      left[m.hero][m.result]--;
      m.pending = false;
    }
  }
}

// Aplica una lectura del perfil ({ pc, console }) a un overlay guardado.
// Cada cajón se compara solo consigo mismo. Devuelve qué cambió.
function applySnapshot(record, snapshots) {
  // La lectura funcionó, aunque sus datos no sirvan.
  record.lastError = null;
  record.failureNotified = false;
  record.second ??= {};

  const before = currentSeason(record);
  const readings = boxesOf(record)
    .filter(({ platform }) => snapshots[platform])
    .map((box) => ({ ...box, ...updateBox(box.state, snapshots[box.platform]) }));
  const season = currentSeason(record);
  const reset = before != null && season > before;
  if (reset) {
    // La barra y las últimas 10 son de la temporada. Una registrada a mano hace
    // poco puede ser de la nueva: se queda esperando su confirmación.
    record.matches = record.matches.filter((m) => m.pending && m.at && Date.now() - Date.parse(m.at) < 48 * HOUR);
    record.lastPlatform = null;
  }

  let added = 0;
  for (const { platform, state, from, entering } of readings) {
    if (season == null || state.snapshot?.season !== season) continue; // cajón de otra temporada
    if (entering) confirmIncluded(record, state.snapshot);
    if (!from) continue;
    const { matches, role } = detectMatches(from, state.snapshot);
    // Contra cero llegan también partidas de hace días.
    added += addDetected(record, matches, from === NO_TOTALS ? state.snapshot.publishedAt : null);
    if (matches.length) record.lastPlatform = platform;
    if (role && record.autoRole) record.role = role;
  }
  record.matches = record.matches.slice(-50);

  const ignored = readings.find((r) => r.ignored)?.ignored;
  return { reset, added, ...(ignored ? { ignored } : {}) };
}

// Partidas de la temporada que están en la barra pero no en la franja. Solo
// para reparar a mano un overlay que se sabe que las perdió: en uno activado a
// mitad de temporada traería también las de antes de activarlo.
function missingMatches(record) {
  const missing = totalsOf(record).filter((t) => t.counts)
    .flatMap(({ snapshot }) => detectMatches(NO_TOTALS, snapshot).matches);
  const shown = record.matches.filter((m) => !m.pending);
  const discount = (same) => {
    for (let i = shown.length - 1; i >= 0; i--) {
      const at = missing.findIndex((m) => same(m, shown[i]));
      if (at >= 0) { missing.splice(at, 1); shown.splice(i, 1); }
    }
  };
  discount((a, b) => a.result === b.result && a.hero === b.hero);
  discount((a, b) => a.result === b.result);
  return missing;
}

// Agrega las que faltan antes de las que ya están. No toca la barra.
function recoverMatches(record) {
  const missing = missingMatches(record).map((m) => ({ id: crypto.randomUUID(), ...m, recovered: true }));
  record.matches = [...missing, ...record.matches].slice(-50);
  return missing.length;
}

// Rango del emblema: el del cajón donde se detectó la última partida; si no
// hay, el que tenga más partidas de la temporada. Si ahí no hay rango en ese
// rol, el del otro. Nunca se promedian.
function rankFor(record, role) {
  const all = totalsOf(record);
  const counted = all.filter((t) => t.counts);
  const usable = counted.length ? counted : all;
  const played = (platform) => usable.filter((t) => t.platform === platform)
    .reduce((sum, t) => sum + num(t.snapshot.general?.played), 0);
  const order = [...PLATFORMS].sort((a, b) => (b === record.lastPlatform) - (a === record.lastPlatform)
    || played(b) - played(a));
  return order.flatMap((platform) => usable.filter((t) => t.platform === platform))
    .map((t) => t.snapshot.ranks?.[role]).find(Boolean) || null;
}

function displayData(record, heroes = {}, now = Date.now()) {
  const snap = record.snapshot || {};
  const role = effectiveRole(record, now);
  const counted = totalsOf(record).filter((t) => t.counts);
  const total = (field) => counted.reduce((sum, t) => sum + num(t.snapshot.general?.[field]), 0);
  const rank = rankFor(record, role);
  const pending = record.matches.filter((m) => m.pending);
  const won = total('won') + pending.filter((m) => m.result === 'win').length;
  const lost = total('lost') + pending.filter((m) => m.result === 'loss').length;
  const played = total('played') + pending.length;
  const draws = Math.max(0, played - won - lost);
  const decided = won + lost;
  const last10 = record.matches.slice(-10).reverse().map((m) => ({
    hero: m.hero,
    name: heroes[m.hero]?.name || m.hero || '?',
    portrait: heroes[m.hero]?.portrait || null,
    result: m.result,
  }));
  return {
    username: snap.username || record.player?.label || '',
    season: currentSeason(record),
    role,
    liveHero: role === record.liveRole?.role ? record.liveRole.hero : null,
    lang: record.lang === 'en' ? 'en' : 'es',
    unranked: record.lang === 'en' ? 'Unranked' : 'Sin rango',
    roleLabel: roleName(role, record.lang === 'en' ? 'en' : 'es').toUpperCase(),
    rank: rank
      ? { division: rank.division, tier: rank.tier, label: `${divisionName(rank.division, record.lang === 'en' ? 'en' : 'es')} ${rank.tier}`, icon: rank.rank_icon || null }
      : null,
    seasonTotals: {
      played,
      won,
      lost,
      draws,
      winrate: decided ? Math.round((won / decided) * 100) : null,
    },
    last10,
    emptyCells: Math.max(0, 10 - last10.length),
    updatedAt: snap.at || null,
  };
}

async function refreshOverlay(record) {
  try {
    const next = await fetchSnapshots(record.player.id);
    const result = applySnapshot(record, next);
    saveStore();
    return result;
  } catch (err) {
    // Si los datos dejan de cargar se sigue mostrando el último dato
    // conocido, sin aviso en el stream; el aviso va a la persona.
    record.lastError = err.message;
    const shouldNotify = !record.failureNotified;
    record.failureNotified = true;
    saveStore();
    if (shouldNotify && notifyFailure) {
      await notifyFailure(record, err).catch(() => {});
    }
    return { error: err };
  }
}

async function refreshAll() {
  for (const record of Object.values(loadStore().overlays)) {
    if (hasAccess(record.userId)) await refreshOverlay(record);
  }
}

function widgetHtml(token) {
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<title>Athena Overlay</title>
<style>
  *{box-sizing:border-box} html,body{margin:0;background:transparent;overflow:hidden}
  body{font-family:Arial,Helvetica,sans-serif;color:#fff}
  #widget{display:flex;align-items:center;gap:12px;width:472px;height:112px;padding:6px}
  #emblem{width:92px;height:100px;flex:0 0 92px;display:flex;align-items:center;justify-content:center}
  #emblem img{max-width:92px;max-height:100px;filter:drop-shadow(0 2px 5px rgba(0,0,0,.75))}
  #emblem .empty{width:72px;height:86px;border:3px solid #6b7280;background:rgba(55,65,81,.55);
    clip-path:polygon(50% 0,92% 18%,84% 78%,50% 100%,16% 78%,8% 18%);
    display:flex;align-items:center;justify-content:center;font-size:34px;font-weight:800;color:#d1d5db}
  #main{min-width:0;text-shadow:0 1px 4px rgba(0,0,0,.9),0 0 8px rgba(0,0,0,.55)}
  #name{font-size:21px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #rank{font-size:19px;font-weight:700;margin:2px 0 7px}
  #rank small{font-size:10px;letter-spacing:.08em;vertical-align:super;margin-left:5px}
  #strip{position:relative;width:300px;height:34px;transform:skewX(-14deg);overflow:hidden;background:rgba(0,0,0,.35)}
  .layer{position:absolute;inset:0;display:flex;transition:opacity .45s ease}
  .hidden{opacity:0}
  .cell{position:relative;flex:1;overflow:hidden;border-top:3px solid #4b5563;border-bottom:3px solid #4b5563;background:#232a33}
  .cell img{width:100%;height:100%;object-fit:cover;display:block;filter:grayscale(55%)}
  .cell::after{content:"";position:absolute;inset:0}
  .cell.win{border-color:#35b558}.cell.win::after{background:rgba(47,168,79,.45)}
  .cell.loss{border-color:#c0453a}.cell.loss::after{background:rgba(192,69,58,.45)}
  .cell.draw{border-color:#9ca3af}.cell.draw::after{background:rgba(107,114,128,.5)}
  .cell .unknown{height:100%;display:flex;align-items:center;justify-content:center;font-weight:800}
  .bar{display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;min-width:0}
  .bar.win{background:linear-gradient(90deg,#2fa84f,#35b558);justify-content:flex-end;padding-right:9px}
  .bar.loss{background:linear-gradient(90deg,#c0453a,#a83a31);justify-content:flex-start;padding-left:9px}
  .bar.draw{background:#6b7280}
  #winrate{position:absolute;right:-52px;top:3px;font-size:20px;font-weight:800;transform:skewX(14deg)}
</style></head><body>
<div id="widget">
  <div id="emblem"></div>
  <div id="main">
    <div id="name"></div>
    <div id="rank"></div>
    <div id="strip"><div class="layer" id="matches"></div><div class="layer hidden" id="season"></div><div id="winrate"></div></div>
  </div>
</div>
<script>
const token=${JSON.stringify(token)};
let showSeason=false;
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
async function load(){
  try{
    const res=await fetch('/overlay/'+encodeURIComponent(token)+'/data',{cache:'no-store'});
    if(!res.ok)return;
    const d=await res.json();
    document.getElementById('emblem').innerHTML=d.rank&&d.rank.icon
      ? '<img alt="" src="'+esc(d.rank.icon)+'">'
      : '<div class="empty">?</div>';
    document.getElementById('name').textContent=d.username;
    document.getElementById('rank').innerHTML=esc(d.rank?d.rank.label:(d.unranked||'Sin rango'))+'<small>'+esc(d.roleLabel)+'</small>';
    const cells=d.last10.map(m=>'<div class="cell '+m.result+'">'+(m.portrait?'<img alt="'+esc(m.name)+'" src="'+esc(m.portrait)+'">':'<div class="unknown">?</div>')+'</div>').join('')
      +'<div class="cell"></div>'.repeat(d.emptyCells);
    document.getElementById('matches').innerHTML=cells;
    const t=d.seasonTotals,total=Math.max(1,t.won+t.lost+t.draws);
    document.getElementById('season').innerHTML=
      '<div class="bar win" style="width:'+(t.won/total*100)+'%">'+t.won+'G</div>'
      +(t.draws?'<div class="bar draw" style="width:'+(t.draws/total*100)+'%">'+t.draws+'E</div>':'')
      +'<div class="bar loss" style="width:'+(t.lost/total*100)+'%">'+t.lost+'P</div>';
    document.getElementById('winrate').textContent=t.winrate==null?'':t.winrate+'%';
  }catch(e){/* se mantiene el último dato conocido */}
}
load();setInterval(load,15000);
setInterval(()=>{showSeason=!showSeason;
  document.getElementById('matches').classList.toggle('hidden',showSeason);
  document.getElementById('season').classList.toggle('hidden',!showSeason);
  document.getElementById('winrate').style.opacity=showSeason?'1':'0';
},5000);
</script></body></html>`;
}

function errorHtml(status, title, message) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${status} · Athena</title><style>
*{box-sizing:border-box}body{margin:0;background:#0A0F1E;color:#E8ECF6;font:16px/1.5 Inter,Arial,sans-serif}
main{max-width:560px;margin:0 auto;padding:72px 24px;text-align:center}
.code{font:700 72px/1 "Barlow Condensed",Arial,sans-serif;color:#F99E1A;letter-spacing:.04em}
h1{font:700 36px/1.05 "Barlow Condensed",Arial,sans-serif;text-transform:uppercase;margin:12px 0}
p{color:#A9B4D0}.btn{display:inline-block;margin-top:20px;padding:13px 26px;background:#F99E1A;color:#0A0F1E;
font-weight:800;text-decoration:none;text-transform:uppercase;letter-spacing:.06em}
</style></head><body><main><div class="code">${status}</div><h1>${title}</h1><p>${message}</p>
<a class="btn" href="https://soofiaa.github.io/athena-bot/">Athena</a></main></body></html>`;
}

function startOverlayServer({ port = Number(process.env.OVERLAY_PORT || 8787), host = process.env.OVERLAY_HOST || '0.0.0.0', onFailure } = {}) {
  notifyFailure = onFailure || null;
  // Límite simple por IP: el widget pide datos cada 15 s, así que 120/min
  // sobra para OBS y frena escaneos del enlace público.
  const hits = new Map();
  const rateLimited = (req) => {
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < 60 * 1000);
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 10000) hits.clear();
    return recent.length > 120;
  };
  const handleAdmin = createAdminHandler({
    listAccess,
  addRequest,
  listRequests,
  resolveRequest,
    grantAccess,
    renewAccess,
    pauseAccess,
    resumeAccess,
    revokeAccess,
    getOverlay,
    adminSetupTokenValid,
    consumeAdminSetupToken,
  });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://overlay.local');
    const match = url.pathname.match(/^\/overlay\/([^/]+)(\/data)?$/);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (rateLimited(req)) {
      res.writeHead(429, { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '60' });
      res.end(errorHtml(429, 'Demasiadas solicitudes', 'Espera un minuto y vuelve a intentarlo. / Wait a minute and try again.'));
      return;
    }
    if (await handleAdmin(req, res, url)) return;

    // Vinculación del lector: el programa pide código y después reclama
    // su clave. Sin datos de la persona hasta que aprueba en Discord.
    if (url.pathname === '/lector/vincular/iniciar' || url.pathname === '/lector/vincular/estado') {
      if (req.method !== 'POST') {
        res.writeHead(405, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false }));
        return;
      }
      let body = '';
      req.on('data', (chunk) => { body += chunk; if (body.length > 4096) req.destroy(); });
      req.on('end', () => {
        if (url.pathname === '/lector/vincular/iniciar') {
          const pair = startReaderPair();
          res.writeHead(pair ? 200 : 429, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(pair
            ? { ok: true, codigo: pair.userCode, secreto: pair.deviceCode, expiraEnSegundos: pair.expiresInSeconds }
            : { ok: false }));
          return;
        }
        let parsed = {};
        try { parsed = JSON.parse(body || '{}'); } catch { parsed = {}; }
        const claim = claimReaderPair(parsed.secreto);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(claim.status === 'ok'
          ? { ok: true, estado: 'ok', clave: claim.key, idioma: claim.lang }
          : { ok: true, estado: claim.status }));
      });
      return;
    }

    // Descarga pública del instalador del lector. El programa solo no
    // sirve de nada sin vincularlo con una cuenta autorizada, así que
    // el archivo puede ser público como cualquier descarga.
    if (url.pathname === '/lector/descargar' && req.method === 'GET') {
      const installer = process.env.LECTOR_INSTALLER_FILE
        || path.join(path.dirname(DATA_FILE), 'Athena-Lector-Setup.exe');
      fs.readFile(installer, (err, data) => {
        if (err) {
          res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(errorHtml(404, 'Instalador no disponible', 'El instalador del lector todavía no está disponible. Pide el enlace de nuevo en Discord con /overlay lector.'));
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment; filename="Athena-Lector-Setup.exe"',
          'Content-Length': data.length,
        });
        res.end(data);
      });
      return;
    }

    const lectorMatch = url.pathname.match(/^\/lector\/([^/]+)$/);
    if (lectorMatch) {
      if (req.method !== 'POST') {
        res.writeHead(405, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false }));
        return;
      }
      const record = findByReaderKey(decodeURIComponent(lectorMatch[1]));
      if (!record) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false }));
        return;
      }
      let body = '';
      req.on('data', (chunk) => { body += chunk; if (body.length > 4096) req.destroy(); });
      req.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(body || '{}'); } catch { parsed = {}; }
        const live = reportLiveRole(record, parsed);
        res.writeHead(live ? 200 : 400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: Boolean(live), role: live?.role || null }));
      });
      return;
    }
    if (url.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (!match || req.method !== 'GET') {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(errorHtml(404, 'No encontrado', 'Esta dirección no existe. / This address does not exist.'));
      return;
    }
    const record = findByToken(decodeURIComponent(match[1]));
    if (!record) {
      if (match[2]) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(errorHtml(404, 'Enlace no válido o revocado', 'Este enlace de overlay ya no funciona. Pide uno nuevo en Discord con /overlay enlace. / This overlay link no longer works. Ask for a new one in Discord with /overlay link.'));
      return;
    }
    if (match[2]) {
      const heroes = await heroesByKey().catch(() => heroesCache.byKey);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(displayData(record, heroes)));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(widgetHtml(record.token));
  });
  server.listen(port, host, () => {
    console.log(`Overlay Athena escuchando en ${host}:${port}`);
  });
  return server;
}

function overlayUrl(record) {
  const base = (process.env.OVERLAY_PUBLIC_URL || '').replace(/\/$/, '');
  return base ? `${base}/overlay/${record.token}` : `/overlay/${record.token}`;
}

module.exports = {
  ROLES_LIST,
  RESULTS,
  loadStore,
  saveStore,
  getOverlay,
  findByToken,
  deleteOverlay,
  ownerId,
  isOwner,
  hasAccess,
  grantAccess,
  renewAccess,
  pauseAccess,
  resumeAccess,
  isPaused,
  checkExpirations,
  accessActive,
  addMonths,
  revokeAccess,
  listAccess,
  addRequest,
  listRequests,
  resolveRequest,
  createAdminSetupToken,
  consumeAdminSetupToken,
  adminSetupTokenValid,
  snapshotFrom,
  fetchSnapshots,
  heroesByKey,
  createOverlay,
  rotateToken,
  addManualMatch,
  undoLastMatch,
  correctMatch,
  setRole,
  createReaderKey,
  revokeReaderKey,
  findByReaderKey,
  startReaderPair,
  approveReaderPair,
  claimReaderPair,
  READER_PAIR_TTL_MS,
  reportLiveRole,
  effectiveRole,
  setLangOverlay,
  detectMatches,
  applySnapshot,
  displayData,
  totalsOf,
  boxesOf,
  missingMatches,
  recoverMatches,
  refreshOverlay,
  refreshAll,
  widgetHtml,
  startOverlayServer,
  overlayUrl,
};
