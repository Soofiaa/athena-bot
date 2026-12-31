const crypto = require('crypto');
const path = require('path');
const { readJson, writeJson } = require('./storage');

// Panel privado de Athena: solo la dueña, entrando con Discord (OAuth2).
// La página no se enlaza desde el sitio público y cualquier otra cuenta
// recibe acceso denegado aunque conozca la dirección.

const SESSION_COOKIE = 'athena_admin';
const STATE_COOKIE = 'athena_admin_state';
const SESSION_MS = 12 * 60 * 60 * 1000;

function secretFile() {
  return process.env.ADMIN_SECRET_FILE
    || path.join(path.dirname(process.env.OVERLAY_DATA_FILE || path.join(__dirname, '..', 'data', 'overlay.json')), 'admin-secret.json');
}

const SECRET_MODE = 0o600;

function storedClientSecret() {
  try {
    const data = readJson(secretFile(), {
      isValid: (d) => typeof d.discordClientSecret === 'string',
      mode: SECRET_MODE,
    });
    return data?.discordClientSecret || '';
  } catch (err) {
    // Sin secreto el panel queda cerrado. Solo el código: nunca el contenido.
    console.error(`Panel: no pude leer el secreto guardado (${err.code || err.name}).`);
    return '';
  }
}

function saveClientSecret(secret) {
  writeJson(secretFile(), { discordClientSecret: secret }, { mode: SECRET_MODE });
}

function config() {
  const publicUrl = (process.env.OVERLAY_PUBLIC_URL || '').replace(/\/$/, '');
  return {
    clientId: process.env.CLIENT_ID || '',
    clientSecret: process.env.DISCORD_CLIENT_SECRET || storedClientSecret(),
    botToken: process.env.DISCORD_TOKEN || '',
    ownerId: String(process.env.OVERLAY_OWNER_ID || '').trim(),
    redirectUri: process.env.ADMIN_REDIRECT_URI || (publicUrl ? `${publicUrl}/admin/callback` : ''),
    sessionSecret: process.env.ADMIN_SESSION_SECRET || process.env.DISCORD_CLIENT_SECRET || '',
  };
}

function isConfigured() {
  const c = config();
  return Boolean(c.clientId && c.clientSecret && c.ownerId && c.redirectUri && c.sessionSecret);
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function sign(value, secret = config().sessionSecret) {
  return crypto.createHmac('sha256', secret).update(value).digest('base64url');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function makeSession(userId) {
  const payload = Buffer.from(JSON.stringify({ userId, exp: Date.now() + SESSION_MS })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readSession(req) {
  const raw = parseCookies(req)[SESSION_COOKIE];
  if (!raw || !config().sessionSecret) return null;
  const [payload, signature] = raw.split('.');
  if (!payload || !safeEqual(signature, sign(payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.userId || data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

function csrfToken(session) {
  return sign(`csrf:${session.userId}:${session.exp}`);
}

function isSnowflake(value) {
  return /^\d{17,20}$/.test(String(value || '').trim());
}

function cookie(name, value, maxAgeSeconds) {
  return `${name}=${encodeURIComponent(value)}; Path=/admin; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

function send(res, status, body, type = 'text/html; charset=utf-8', headers = {}) {
  res.writeHead(status, { 'Content-Type': type, ...headers });
  res.end(body);
}

function wantsJson(req) {
  return req.headers['x-admin-fetch'] === '1';
}

function sendJson(res, status, data) {
  send(res, status, JSON.stringify(data), 'application/json; charset=utf-8');
}

function page(title, body, wide = false) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${title} · Athena</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:Inter,Arial,sans-serif;background:#07111f;color:#eef4ff}
main{max-width:760px;margin:0 auto;padding:48px 20px}main.wide{max-width:1120px}h1{font-size:34px;margin:0 0 8px}
.sub{color:#a9bad2;line-height:1.5}.card{background:#0d1c31;border:1px solid #213a5c;border-radius:18px;padding:24px;margin-top:24px}
label{display:block;font-weight:700;margin-bottom:8px}input,select{width:100%;padding:13px 14px;border-radius:10px;border:1px solid #335176;background:#07111f;color:#fff;font-size:16px}
button,.btn{display:inline-block;border:0;border-radius:10px;padding:12px 18px;background:#f47b20;color:#fff;font-weight:800;cursor:pointer;text-decoration:none}
button.secondary{background:#213a5c}button.danger{background:#8f2d2d}.row{display:flex;gap:12px;align-items:center;justify-content:space-between;padding:14px 0;border-top:1px solid #213a5c;flex-wrap:wrap}
.row:first-child{border-top:0}.muted{color:#93a7c2;font-size:14px}.ok{color:#65d98a}.err{color:#ff8f8f}
form.inline{display:inline}.btns{display:flex;gap:10px;flex-wrap:wrap}.cols{display:grid;grid-template-columns:1fr 1fr;gap:24px;align-items:start}@media(max-width:820px){.cols{grid-template-columns:1fr}}h2{margin-top:0}.actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
.summary-strip{display:grid;grid-template-columns:repeat(5,1fr);gap:14px;margin-top:24px}.summary-card{background:#0d1c31;border:1px solid #213a5c;border-radius:16px;padding:18px 20px}.summary-card span{display:block;color:#93a7c2;font-size:14px}.summary-card strong{display:block;color:#f47b20;font-size:30px;line-height:1.15;margin-top:4px}
.tabs{display:flex;gap:10px;margin-top:24px;flex-wrap:wrap}.tabs button{background:#213a5c;color:#eef4ff}.tabs button.active{background:#f47b20;color:#fff}.badge{display:inline-block;background:#fff;color:#b3540a;border-radius:999px;padding:1px 9px;margin-left:8px;font-size:13px}.tabpane{display:none}.tabpane.on{display:block}
.searchbox{margin:0 0 8px}.searchbox label{font-size:14px}.no-results{display:none;color:#93a7c2;padding:16px 0 4px}.result-count{color:#93a7c2;font-size:14px;margin-top:10px}.warn{color:#ffc46b;font-weight:700}.expired{color:#ff8f8f;font-weight:700}select{padding:11px;border-radius:10px;border:1px solid #335176;background:#07111f;color:#fff;font-size:15px}.months{display:flex;gap:8px;align-items:center;flex-wrap:nowrap}.months select{width:104px;flex:0 1 104px;min-width:84px;padding:10px 8px}
.pill{display:inline-block;border-radius:999px;padding:3px 10px;font-size:13px;font-weight:700;background:#213a5c;color:#cfe0f5;white-space:nowrap}.pill.expired{background:#8f2d2d;color:#ffd7d7}.pill.soon{background:#8a5a12;color:#ffe2ad}.pill.none{background:#1d4d33;color:#b9f0cd}.pill.paused{background:#334155;color:#cbd5e1}
.crow{border-top:1px solid #213a5c;padding:10px 0}.crow:first-child{border-top:0}
.crow-head{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;width:100%}
.crow .acts{display:none;gap:8px;flex-wrap:nowrap;overflow-x:auto;align-items:center;margin-top:10px;background:#0a1830;border:1px solid #213a5c;border-radius:12px;padding:10px}
.crow.open .acts{display:flex}
.crow .acts form{display:flex;gap:8px;align-items:center;min-width:0}
.crow .acts button{padding:10px 10px;font-size:13px;white-space:nowrap}
.crow .acts .btns{flex-wrap:nowrap;gap:8px}
@media(max-width:400px){.crow .acts,.crow .acts form{flex-wrap:wrap}}
button.expandable{width:100%;text-align:left;background:none;color:#eef4ff;padding:2px 0;font-weight:400;border-radius:8px}
button.expandable .chev{color:#f47b20;font-weight:800;font-size:20px;line-height:1}
.crow.open button.expandable .chev{transform:rotate(90deg);display:inline-block}
@media(max-width:820px){.summary-strip{grid-template-columns:repeat(2,1fr)}}@media(max-width:640px){.summary-strip{grid-template-columns:1fr}.summary-card{display:flex;align-items:center;justify-content:space-between}.summary-card strong{margin-top:0}}
</style><noscript><style>.crow .acts{display:flex}button.expandable .chev{display:none}</style></noscript></head><body><main${wide ? ' class="wide"' : ''}>${body}</main></body></html>`;
}

async function discordUser(userId) {
  const { botToken } = config();
  if (!botToken) return null;
  const res = await fetch(`https://discord.com/api/v10/users/${userId}`, {
    headers: { Authorization: `Bot ${botToken}` },
  }).catch(() => null);
  if (!res?.ok) return null;
  return res.json();
}

function monthsSelect(name = 'months', selected = '1') {
  const sel = (v) => (String(selected) === String(v) ? ' selected' : '');
  return `<select name="${name}" aria-label="Meses">${[1, 2, 3, 6, 12].map((m) => `<option value="${m}"${sel(m)}>${m} ${m === 1 ? 'mes' : 'meses'}</option>`).join('')}<option value="none"${sel('none')}>Sin vencimiento</option></select>`;
}


function adminScript(clearTemporaryMsg) {
  return `<script>
  function showTab(name, btn) {
    document.querySelectorAll('.tabpane').forEach((el) => el.classList.toggle('on', el.id === 'tab-' + name));
    document.querySelectorAll('.tabs button').forEach((el) => el.classList.toggle('active', el === btn || el.dataset.tab === name));
  }
  function toggleCrow(btn) {
    const crow = btn.closest('.crow');
    if (!crow) return;
    const open = crow.classList.toggle('open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function filterList(prefix, value) {
    const q = String(value || '').trim().toLowerCase();
    let shown = 0;
    document.querySelectorAll('#' + prefix + '-list .searchable').forEach((el) => {
      const match = !q || (el.dataset.search || '').includes(q);
      el.style.display = match ? '' : 'none';
      if (match) shown += 1;
    });
    const empty = document.getElementById(prefix + '-empty');
    if (empty) empty.style.display = q && shown === 0 ? 'block' : 'none';
    const count = document.getElementById(prefix + '-count');
    if (count) count.textContent = q ? shown + (shown === 1 ? ' resultado' : ' resultados') : '';
  }
  function showNotice(text, ok) {
    const el = document.getElementById('admin-msg');
    if (!el) return;
    el.textContent = text || '';
    el.className = ok ? 'ok' : 'err';
    el.hidden = !text;
  }
  async function refreshPanel(notice, ok) {
    const activeTab = document.querySelector('.tabs button.active')?.dataset.tab || 'pedidos';
    const searches = {
      'req-search': document.getElementById('req-search')?.value || '',
      'auth-search': document.getElementById('auth-search')?.value || '',
    };
    const res = await fetch('/admin?partial=1', { headers: { 'X-Admin-Fetch': '1' } });
    if (!res.ok) throw new Error('refresh');
    document.getElementById('admin-app').innerHTML = await res.text();
    showTab(activeTab);
    for (const [id, value] of Object.entries(searches)) {
      const input = document.getElementById(id);
      if (input && value) {
        input.value = value;
        filterList(id === 'req-search' ? 'req' : 'auth', value);
      }
    }
    showNotice(notice, ok);
  }
  document.addEventListener('submit', async (event) => {
    const form = event.target;
    const action = form.getAttribute('action') || '';
    if (action !== '/admin/access' && action !== '/admin/requests') return;
    event.preventDefault();
    const buttons = form.querySelectorAll('button');
    buttons.forEach((b) => { b.disabled = true; });
    try {
      const body = new URLSearchParams(new FormData(form));
      const submitter = event.submitter;
      if (submitter && submitter.name) body.set(submitter.name, submitter.value);
      const res = await fetch(action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Admin-Fetch': '1' },
        body,
      });
      const data = await res.json().catch(() => null);
      if (!data) throw new Error('respuesta');
      await refreshPanel(data.message, data.ok);
    } catch {
      buttons.forEach((b) => { b.disabled = false; });
      showNotice('No se pudo completar la acción. Revisa tu conexión e inténtalo de nuevo.', false);
    }
  });
  ${clearTemporaryMsg ? "setTimeout(() => { showNotice('', true); const u = new URL(location.href); u.searchParams.delete('msg'); u.searchParams.delete('tmp'); history.replaceState(null, '', u); }, 5000);" : ''}
  </script>`;
}

function createAdminHandler({ listAccess, grantAccess, renewAccess, pauseAccess, resumeAccess, revokeAccess, getOverlay, adminSetupTokenValid, consumeAdminSetupToken, listRequests, resolveRequest }) {
  return async function handleAdmin(req, res, url) {
    if (!url.pathname.startsWith('/admin')) return false;
    const c = config();

    if (url.pathname === '/admin/setup' && req.method === 'GET') {
      const token = url.searchParams.get('token') || '';
      if (!adminSetupTokenValid?.(token)) {
        send(res, 403, page('Enlace no válido', '<h1>Enlace no válido</h1><p class="sub">Pide uno nuevo con <code>/overlay acceso panel</code> en Discord.</p>'));
        return true;
      }
      send(res, 200, page('Configurar panel privado', `
        <h1>Configurar panel privado</h1>
        <p class="sub">Pega el <strong>Client Secret</strong> de Athena. Queda guardado solo en tu servidor y este enlace se usa una sola vez.</p>
        <section class="card"><form method="post" action="/admin/setup">
          <input type="hidden" name="token" value="${token.replace(/[^A-Za-z0-9_-]/g, '')}">
          <label for="secret">Client Secret de Discord</label>
          <input id="secret" name="secret" type="password" autocomplete="off" required>
          <div class="actions"><button type="submit">Guardar y activar panel</button></div>
        </form></section>`));
      return true;
    }

    if (url.pathname === '/admin/setup' && req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
      const secret = String(form.get('secret') || '').trim();
      if (!secret || !consumeAdminSetupToken?.(form.get('token'))) {
        send(res, 403, page('Enlace no válido', '<h1>Enlace no válido</h1><p class="sub">Pide uno nuevo con <code>/overlay acceso panel</code> en Discord.</p>'));
        return true;
      }
      saveClientSecret(secret);
      send(res, 302, '', 'text/plain', { Location: '/admin' });
      return true;
    }

    if (!isConfigured()) {
      send(res, 503, page('Panel no configurado', `
        <h1>Panel privado de Athena</h1>
        <p class="sub">Todavía falta terminar la configuración de acceso con Discord en el servidor.</p>`));
      return true;
    }

    if (url.pathname === '/admin/login' && req.method === 'GET') {
      const state = crypto.randomBytes(24).toString('base64url');
      const auth = new URL('https://discord.com/oauth2/authorize');
      auth.searchParams.set('client_id', c.clientId);
      auth.searchParams.set('response_type', 'code');
      auth.searchParams.set('redirect_uri', c.redirectUri);
      auth.searchParams.set('scope', 'identify');
      auth.searchParams.set('state', state);
      send(res, 302, '', 'text/plain', {
        Location: auth.toString(),
        'Set-Cookie': cookie(STATE_COOKIE, state, 600),
      });
      return true;
    }

    if (url.pathname === '/admin/callback' && req.method === 'GET') {
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      const expected = parseCookies(req)[STATE_COOKIE];
      if (!code || !state || !safeEqual(state, expected)) {
        send(res, 400, page('Acceso denegado', '<h1>Acceso denegado</h1><p class="sub">La solicitud de ingreso no es válida. Vuelve a intentarlo.</p>'));
        return true;
      }
      const tokenRes = await fetch('https://discord.com/api/v10/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: c.clientId,
          client_secret: c.clientSecret,
          grant_type: 'authorization_code',
          code,
          redirect_uri: c.redirectUri,
        }),
      }).catch(() => null);
      const token = tokenRes?.ok ? await tokenRes.json().catch(() => null) : null;
      if (!token?.access_token) {
        send(res, 502, page('No se pudo entrar', '<h1>No se pudo entrar</h1><p class="sub">Discord no completó el ingreso. Inténtalo de nuevo.</p>'));
        return true;
      }
      const meRes = await fetch('https://discord.com/api/v10/users/@me', {
        headers: { Authorization: `Bearer ${token.access_token}` },
      }).catch(() => null);
      const me = meRes?.ok ? await meRes.json().catch(() => null) : null;
      if (!me || String(me.id) !== c.ownerId) {
        send(res, 403, page('Acceso denegado', '<h1>Acceso denegado</h1><p class="sub">Este panel es solo para la dueña de Athena.</p>'));
        return true;
      }
      send(res, 302, '', 'text/plain', {
        Location: '/admin',
        'Set-Cookie': [cookie(SESSION_COOKIE, makeSession(me.id), SESSION_MS / 1000), cookie(STATE_COOKIE, '', 0)],
      });
      return true;
    }

    if (url.pathname === '/admin/logout' && req.method === 'POST') {
      send(res, 302, '', 'text/plain', { Location: '/admin', 'Set-Cookie': cookie(SESSION_COOKIE, '', 0) });
      return true;
    }

    const session = readSession(req);
    if (!session || String(session.userId) !== c.ownerId) {
      send(res, 200, page('Panel privado', `
        <h1>Panel privado de Athena</h1>
        <p class="sub">Autoriza quién puede usar el overlay. Solo la dueña puede entrar.</p>
        <div class="card"><a class="btn" href="/admin/login">Entrar con Discord</a></div>`));
      return true;
    }

    const csrf = csrfToken(session);

    if (url.pathname === '/admin/access' && req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
      if (!safeEqual(form.get('csrf'), csrf)) {
        if (wantsJson(req)) sendJson(res, 403, { ok: false, message: 'Acceso denegado. Recarga la página e inténtalo de nuevo.' });
        else send(res, 403, page('Acceso denegado', '<h1>Acceso denegado</h1>'));
        return true;
      }
      const action = form.get('action');
      const userId = String(form.get('user_id') || '').trim();
      let message = '';
      let temporary = false;
      let ok = true;
      if (!isSnowflake(userId)) {
        ok = false; message = 'Ese ID de Discord no se ve válido.';
      } else if (action === 'grant') {
        if (userId === c.ownerId) { ok = false; message = 'Tú ya tienes acceso siempre.'; }
        else {
          const user = await discordUser(userId);
          if (!user) { ok = false; message = 'No encontré esa cuenta de Discord.'; }
          else if (user.bot) { ok = false; message = 'Esa cuenta es un bot; el acceso es para personas.'; }
          else {
            temporary = grantAccess(userId, session.userId, form.get('months'));
            message = form.get('months') === 'none'
              ? `Acceso autorizado para ${user.global_name || user.username}, sin vencimiento.`
              : `Acceso autorizado para ${user.global_name || user.username} por ${form.get('months') || 1} mes(es).`;
          }
        }
      } else if (action === 'renew') {
        const entry = renewAccess ? renewAccess(userId, form.get('months'), session.userId) : null;
        ok = Boolean(entry);
        message = entry
          ? (entry.expiresAt ? `Renovado: acceso hasta el ${new Date(entry.expiresAt).toLocaleDateString('es-CL')}.` : 'Acceso sin vencimiento.')
          : 'No se pudo renovar.';
      } else if (action === 'pause') {
        if (userId === c.ownerId) { ok = false; message = 'No puedes pausarte el acceso a ti misma.'; }
        else {
          const entry = pauseAccess ? pauseAccess(userId, session.userId) : null;
          ok = Boolean(entry);
          message = entry
            ? 'Acceso pausado. Su overlay no se muestra y su vencimiento queda congelado.'
            : 'Esa persona no tiene un acceso activo para pausar.';
        }
      } else if (action === 'resume') {
        const entry = resumeAccess ? resumeAccess(userId, session.userId) : null;
        ok = Boolean(entry);
        message = entry
          ? (entry.expiresAt ? `Acceso reanudado: vence el ${new Date(entry.expiresAt).toLocaleDateString('es-CL')}.` : 'Acceso reanudado, sin vencimiento.')
          : 'Esa persona no está pausada.';
      } else if (action === 'revoke') {
        if (userId === c.ownerId) { ok = false; message = 'No puedes quitarte el acceso a ti misma.'; }
        else {
          const result = revokeAccess(userId);
          ok = Boolean(result.hadAccess || result.hadOverlay);
          message = result.hadAccess || result.hadOverlay
            ? 'Acceso quitado. Su enlace de overlay ya no funciona.'
            : 'Esa persona no tenía acceso.';
        }
      }
      if (wantsJson(req)) sendJson(res, ok ? 200 : 400, { ok, message });
      else send(res, 302, '', 'text/plain', { Location: `/admin?msg=${encodeURIComponent(message)}${temporary ? '&tmp=1' : ''}` });
      return true;
    }

    if (url.pathname === '/admin/requests' && req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
      if (!safeEqual(form.get('csrf'), csrf)) {
        if (wantsJson(req)) sendJson(res, 403, { ok: false, message: 'Acceso denegado. Recarga la página e inténtalo de nuevo.' });
        else send(res, 403, page('Acceso denegado', '<h1>Acceso denegado</h1>'));
        return true;
      }
      const action = form.get('action');
      const resolved = resolveRequest(form.get('request_id'), action === 'approve' ? 'approved' : 'rejected', session.userId, form.get('months'));
      const message = resolved
        ? (action === 'approve' ? `Pedido aprobado: ${resolved.tag} ya puede activar su overlay.` : `Pedido rechazado: ${resolved.tag}.`)
        : 'Ese pedido ya no está pendiente.';
      if (wantsJson(req)) sendJson(res, resolved ? 200 : 400, { ok: Boolean(resolved), message });
      else send(res, 302, '', 'text/plain', { Location: `/admin?msg=${encodeURIComponent(message)}` });
      return true;
    }

    if (url.pathname === '/admin' && req.method === 'GET') {
      const allowed = [...listAccess()].sort((a, b) => {
        const ta = a.expiresAt ? new Date(a.expiresAt).getTime() : Infinity;
        const tb = b.expiresAt ? new Date(b.expiresAt).getTime() : Infinity;
        return ta - tb;
      });
      const esc = (v) => String(v || '').replace(/[<>&"]/g, '');
      const rows = [];
      let activeOverlays = 0;
      for (const entry of allowed) {
        const user = await discordUser(entry.userId);
        const overlay = getOverlay(entry.userId);
        const name = user ? (user.global_name || user.username) : 'Cuenta de Discord';
        const paused = entry.status === 'paused';
        const expired = !paused && (entry.status === 'expired' || (entry.expiresAt && new Date(entry.expiresAt).getTime() <= Date.now()));
        if (overlay && !paused && !expired) activeOverlays += 1;
        const searchText = esc(`${name} ${user?.username || ''} ${entry.userId} ${overlay?.player?.label || ''}${paused ? ' pausada' : ''}`).toLowerCase();
        // Pausada: los días restantes quedan congelados desde que se pausó.
        const frozenAt = paused && entry.pausedAt ? new Date(entry.pausedAt).getTime() : Date.now();
        const daysLeft = entry.expiresAt ? Math.ceil((new Date(entry.expiresAt).getTime() - frozenAt) / 86400000) : null;
        const expiryDate = entry.expiresAt ? new Date(entry.expiresAt).toLocaleDateString('es-CL') : null;
        const monthsText = entry.months ? ` · ${entry.months} ${entry.months === 1 ? 'mes' : 'meses'}` : '';
        // La pastilla lleva el estado; el texto solo agrega el detalle que
        // la pastilla no muestra, para no repetir la misma información.
        const expiryDetail = paused
          ? (entry.expiresAt
            ? ` · quedan ${daysLeft} ${daysLeft === 1 ? 'día' : 'días'} congelados${monthsText}`
            : ' · sin vencimiento')
          : !entry.expiresAt
            ? ''
            : expired
              ? ` · venció el ${expiryDate}`
              : daysLeft <= 7
                ? ` · hasta el ${expiryDate} (${daysLeft} ${daysLeft === 1 ? 'día' : 'días'})${monthsText}`
                : ` · quedan ${daysLeft} días${monthsText}`;
        const pill = paused
          ? '<span class="pill paused">Pausada</span>'
          : expired
            ? '<span class="pill expired">Vencida</span>'
            : !entry.expiresAt
              ? '<span class="pill none">Sin vencimiento</span>'
              : daysLeft <= 7
                ? '<span class="pill soon">Vence pronto</span>'
                : `<span class="pill">${expiryDate}</span>`;
        const overlayText = paused && overlay ? 'overlay pausado' : overlay ? 'overlay activo' : 'sin overlay todavía';
        const pauseForm = expired ? '' : `
          <form class="inline" method="post" action="/admin/access">
            <input type="hidden" name="csrf" value="${csrf}">
            <input type="hidden" name="action" value="${paused ? 'resume' : 'pause'}">
            <input type="hidden" name="user_id" value="${entry.userId}">
            <button class="secondary" type="submit">${paused ? 'Reanudar' : 'Pausar'}</button>
          </form>`;
        rows.push(`<div class="crow searchable" data-search="${searchText}"><button type="button" class="expandable" aria-expanded="false" onclick="toggleCrow(this)"><span class="crow-head"><span><strong>${esc(name)}</strong><span class="muted" style="display:block">ID ${entry.userId}${overlay?.player?.label ? ` · ${esc(overlay.player.label)}` : ''} · ${overlayText}${expiryDetail}</span></span><span class="btns">${pill}<span class="chev" aria-hidden="true">›</span></span></span></button>
          <div class="acts">
          <form class="inline months" method="post" action="/admin/access">
            <input type="hidden" name="csrf" value="${csrf}">
            <input type="hidden" name="action" value="renew">
            <input type="hidden" name="user_id" value="${entry.userId}">
            ${monthsSelect()}
            <button type="submit">${expired ? 'Reactivar' : entry.expiresAt ? 'Renovar' : 'Poner'}</button>
          </form>${pauseForm}
          <form class="inline" method="post" action="/admin/access" onsubmit="return confirm('¿Quitar el acceso de ${esc(name)}? Se borra su overlay y su enlace deja de funcionar.')">
            <input type="hidden" name="csrf" value="${csrf}">
            <input type="hidden" name="action" value="revoke">
            <input type="hidden" name="user_id" value="${entry.userId}">
            <button class="danger" type="submit" title="Quitar acceso">Quitar</button>
          </form></div></div>`);
      }
      const pending = [...(listRequests ? listRequests() : [])].sort((a, b) => new Date(a.requestedAt) - new Date(b.requestedAt));
      const activeCount = allowed.filter((e) => e.status !== 'expired' && e.status !== 'paused' && (!e.expiresAt || new Date(e.expiresAt).getTime() > Date.now())).length;
      const pausedCount = allowed.filter((e) => e.status === 'paused').length;
      const expiringSoon = allowed.filter((e) => e.expiresAt && e.status !== 'expired' && e.status !== 'paused' && new Date(e.expiresAt).getTime() > Date.now() && new Date(e.expiresAt).getTime() - Date.now() <= 7 * 86400000).length;
      const requestRows = pending.map((r) => `<div class="crow searchable" data-search="${esc(`${r.tag} ${r.userId} ${r.guildName || ''}`).toLowerCase()}"><button type="button" class="expandable" aria-expanded="false" onclick="toggleCrow(this)"><span class="crow-head"><span><strong>${esc(r.tag)}</strong><span class="muted" style="display:block">ID ${r.userId}${r.guildName ? ` · desde ${esc(r.guildName)}` : ''} · ${new Date(r.requestedAt).toLocaleString('es-CL')}</span></span><span class="btns"><span class="pill soon">Pendiente</span><span class="chev" aria-hidden="true">›</span></span></span></button>
          <div class="acts"><form class="inline" method="post" action="/admin/requests">
            <input type="hidden" name="csrf" value="${csrf}">
            <input type="hidden" name="request_id" value="${r.id}">
            <span class="btns months">${monthsSelect()}<button type="submit" name="action" value="approve">Autorizar</button>
            <button class="danger" type="submit" name="action" value="reject">Rechazar</button></span>
          </form></div></div>`);
      const msg = url.searchParams.get('msg');
      const temporary = url.searchParams.get('tmp') === '1';
      const panel = `
        <h1>Acceso al overlay</h1>
        <p class="sub">Solo las personas autorizadas aquí pueden activar su overlay. Pausar apaga su overlay y congela su vencimiento sin borrarla; quitar el acceso también borra su overlay y revoca su enlace.</p>
        <p class="ok" id="admin-msg" role="status" aria-live="polite"${msg ? '' : ' hidden'}>${msg ? msg.replace(/[<>&"]/g, '') : ''}</p>
        <div class="summary-strip" aria-label="Resumen">
          <div class="summary-card"><span>Pedidos pendientes</span><strong>${pending.length}</strong></div>
          <div class="summary-card"><span>Personas autorizadas</span><strong>${activeCount}</strong></div>
          <div class="summary-card"><span>Vencen pronto</span><strong>${expiringSoon}</strong></div>
          <div class="summary-card"><span>Pausadas</span><strong>${pausedCount}</strong></div>
          <div class="summary-card"><span>Overlays activos</span><strong>${activeOverlays}</strong></div>
        </div>
        <div class="tabs" role="tablist">
          <button type="button" class="active" data-tab="pedidos" onclick="showTab('pedidos',this)">Pedidos${pending.length ? `<span class="badge">${pending.length}</span>` : ''}</button>
          <button type="button" data-tab="autorizados" onclick="showTab('autorizados',this)">Autorizados</button>
        </div>
        <div class="tabpane on" id="tab-pedidos"><section class="card">
          <h2>Pedidos pendientes${pending.length ? ` (${pending.length})` : ''}</h2>
          <div class="searchbox"><label for="req-search">Buscar pedido pendiente</label>
          <input id="req-search" type="search" placeholder="Nombre, ID o servidor…" oninput="filterList('req', this.value)">
          <div class="result-count" id="req-count" aria-live="polite"></div></div>
          <div id="req-list">${requestRows.length ? requestRows.join('') : '<p class="muted">No hay pedidos esperando.</p>'}
          <div class="no-results" id="req-empty">No hay resultados para esa búsqueda.</div></div>
        </section></div>
        <div class="tabpane" id="tab-autorizados"><div class="cols">
        <div><section class="card">
          <h2>Autorizar a alguien</h2>
          <form method="post" action="/admin/access">
            <input type="hidden" name="csrf" value="${csrf}">
            <input type="hidden" name="action" value="grant">
            <label for="user_id">ID de Discord de la persona</label>
            <input id="user_id" name="user_id" inputmode="numeric" autocomplete="off" placeholder="123456789012345678" required>
            <p class="muted">En Discord: clic derecho sobre su nombre → Copiar ID de usuario. Necesita tener activado el modo desarrollador.</p>
            <div class="months">${monthsSelect()}<button type="submit">Autorizar</button></div>
          </form>
        </section></div>
        <div><section class="card">
          <h2>Personas autorizadas</h2>
          <div class="searchbox"><label for="auth-search">Buscar persona autorizada</label>
          <input id="auth-search" type="search" placeholder="Nombre o ID…" oninput="filterList('auth', this.value)">
          <div class="result-count" id="auth-count" aria-live="polite"></div></div>
          <div id="auth-list">${rows.length ? rows.join('') : '<p class="muted">Nadie más tiene acceso todavía.</p>'}
          <div class="no-results" id="auth-empty">No hay resultados para esa búsqueda.</div></div>
        </section></div>
        </div></div>
        <form method="post" action="/admin/logout" class="actions"><button class="secondary" type="submit">Cerrar sesión</button></form>`;
      if (url.searchParams.get('partial') === '1') {
        send(res, 200, panel);
        return true;
      }
      send(res, 200, page('Acceso al overlay', `<div id="admin-app">${panel}</div>${adminScript(msg && temporary)}`, true));
      return true;
    }

    send(res, 404, page('No encontrado', '<h1>No encontrado</h1><p class="sub">Esta dirección del panel no existe.</p><p><a class="btn" href="/admin">Volver al panel</a></p>'));
    return true;
  };
}

module.exports = {
  createAdminHandler,
  isConfigured,
  isSnowflake,
  saveClientSecret,
  storedClientSecret,
  makeSession,
  readSession,
  csrfToken,
};
