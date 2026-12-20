/* Athena — idioma ES/EN, pestañas de avisos y comandos por categoría. Sin dependencias. */
(function () {
  var I = {
    es: {
      nav1: 'Cómo funciona', nav2: 'Comandos', nav3: 'Manual', langLabel: 'Idioma', tabsLabel: 'Ejemplos de avisos', catLabel: 'Categorías de comandos',
      eyebrow: 'Bot de Discord para Overwatch', h1: 'El parche de Overwatch, directo a tu Discord.',
      sub: 'Notas de parche, tienda y estadísticas de Overwatch en tu servidor, en español o inglés.',
      cta1: 'Invitar a Discord', cta2: 'Manual de uso', today: 'Hoy', mockNote: 'Vista de ejemplo: el contenido es ilustrativo.',
      stepsH: 'Tres pasos y listo', s1t: 'Invita', s1d: 'Elige tu servidor y autoriza a Athena.', s2t: 'Configura', s2d: 'Elige el canal de avisos, el idioma y las categorías.', s3t: 'Listo', s3d: 'Los avisos llegan solos, sin duplicados.',
      cmdH: 'Comandos', cmdSub: '19 comandos, agrupados por lo que hacen.',
      trustH: 'Lo que Athena promete', r1t: 'Tu idioma', r1d: 'Los avisos salen en el idioma que elegiste para el servidor.', r2t: 'Tus categorías', r2d: 'Solo recibes las categorías que activaste en /configurar.', r3t: 'Sin duplicados', r3d: 'Cada aviso se publica una sola vez.',
      ctaH: 'Súmala a tu servidor', legal: 'Bot de comunidad, no afiliado a Blizzard Entertainment.', supTag: 'Opcional', supTitle: 'Apoya mi trabajo', supText: 'Si el bot te sirve, puedes apoyarme. No es necesario: usarlo y compartirlo ya ayuda.', supBtn: '♡ Donar por PayPal', supIg: '@sofia.menzel.dev', privacy: 'Privacidad', terms: 'Términos', signing: 'Política de firma de código',
      title: 'Athena — Bot de Discord para Overwatch', desc: 'Notas de parche, tienda y estadísticas de Overwatch en tu Discord, en español o inglés.',
      chips: ['19 comandos', 'ES / EN', 'Avisos automáticos'],
      tabs: { patch: 'Parche', shop: 'Tienda', meta: 'Meta' },
      embeds: {
        patch: { title: 'Notas del parche', rows: [['Tracer', 'Ajustes al arma y a la recarga.'], ['Mercy', 'Ajustes a la resurrección.'], ['General', 'Correcciones de errores y estabilidad.']], foot: 'Publicado solo, una vez, en tu canal de avisos.' },
        shop: { title: 'Tienda de hoy', rows: [['Destacado', 'Lote de temporada con skin y extras.'], ['Diario', 'Rotación de objetos individuales.'], ['Aviso', 'Se publica cuando la tienda cambia.']], foot: 'Categoría: tienda' },
        meta: { title: 'Meta actual', rows: [['Selección', 'Los héroes más elegidos por rol.'], ['Victorias', 'Los héroes que más ganan.'], ['Baneos', 'Los héroes más vetados.']], foot: 'Comando: /meta' }
      },
      cats: { srv: 'Avisos y servidor', ply: 'Jugador', gam: 'Juego' },
      cmds: {
        srv: [['/parche', 'Notas del último parche, en tu idioma.'], ['/cambios', 'Cambios de un héroe en el parche más reciente que lo menciona.'], ['/tienda', 'La tienda actual de Overwatch.'], ['/ayuda', 'Cómo usar el bot.'], ['/configurar', 'Canal de avisos, idioma y categorías del servidor.'], ['/idioma', 'Idioma del bot en el servidor.']],
        ply: [['/vincular', 'Vincula tu BattleTag.'], ['/perfil', 'Tu perfil de Overwatch.'], ['/rangos', 'Tus rangos por rol.'], ['/comparar', 'Compara tu perfil con otro jugador.'], ['/overlay', 'Tu widget para OBS, con autorización.']],
        gam: [['/heroe', 'Ficha completa de un héroe.'], ['/mapa', 'Información de un mapa.'], ['/modo', 'Modos de juego.'], ['/comp', 'Composición sugerida de equipo.'], ['/lore', 'Historia de un héroe.'], ['/random', 'Un héroe al azar.'], ['/trivia', 'Trivia de Overwatch.'], ['/meta', 'El meta actual.']]
      }
    },
    en: {
      nav1: 'How it works', nav2: 'Commands', nav3: 'Manual', langLabel: 'Language', tabsLabel: 'Alert examples', catLabel: 'Command categories',
      eyebrow: 'Discord bot for Overwatch', h1: 'Overwatch patches, straight to your Discord.',
      sub: 'Patch notes, shop and Overwatch stats in your server, in Spanish or English.',
      cta1: 'Add to Discord', cta2: 'User manual', today: 'Today', mockNote: 'Example view: the content is illustrative.',
      stepsH: 'Three steps and done', s1t: 'Invite', s1d: 'Pick your server and authorize Athena.', s2t: 'Set up', s2d: 'Choose the alerts channel, language and categories.', s3t: 'Done', s3d: 'Alerts arrive on their own, without duplicates.',
      cmdH: 'Commands', cmdSub: '19 commands, grouped by what they do.',
      trustH: 'What Athena promises', r1t: 'Your language', r1d: 'Alerts go out in the language you chose for the server.', r2t: 'Your categories', r2d: 'You only get the categories you turned on in /settings.', r3t: 'No duplicates', r3d: 'Each alert is posted only once.',
      ctaH: 'Add her to your server', legal: 'Community bot, not affiliated with Blizzard Entertainment.', supTag: 'Optional', supTitle: 'Support my work', supText: 'If the bot helps you, you can support me. No need to: using it and sharing it already helps.', supBtn: '♡ Donate via PayPal', supIg: '@sofia.menzel.dev', privacy: 'Privacy', terms: 'Terms', signing: 'Code signing policy',
      title: 'Athena — Discord bot for Overwatch', desc: 'Overwatch patch notes, shop and stats in your Discord, in Spanish or English.',
      chips: ['19 commands', 'ES / EN', 'Auto announcements'],
      tabs: { patch: 'Patch', shop: 'Shop', meta: 'Meta' },
      embeds: {
        patch: { title: 'Patch notes', rows: [['Tracer', 'Weapon and reload adjustments.'], ['Mercy', 'Resurrect adjustments.'], ['General', 'Bug fixes and stability.']], foot: 'Posted on its own, once, in your alerts channel.' },
        shop: { title: "Today's shop", rows: [['Featured', 'Seasonal bundle with a skin and extras.'], ['Daily', 'Rotation of individual items.'], ['Notice', 'Posted when the shop changes.']], foot: 'Category: shop' },
        meta: { title: 'Current meta', rows: [['Pick rate', 'Most picked heroes by role.'], ['Win rate', 'Heroes that win the most.'], ['Bans', 'Most banned heroes.']], foot: 'Command: /meta' }
      },
      cats: { srv: 'Alerts and server', ply: 'Player', gam: 'Game' },
      cmds: {
        srv: [['/patch', 'Latest patch notes, in your language.'], ['/changes', "A hero's changes in the most recent patch that mentions them."], ['/shop', 'The current Overwatch shop.'], ['/help', 'How to use the bot.'], ['/settings', 'Alerts channel, language and categories for the server.'], ['/language', 'Bot language for the server.']],
        ply: [['/link', 'Link your BattleTag.'], ['/profile', 'Your Overwatch profile.'], ['/ranks', 'Your ranks by role.'], ['/compare', 'Compare your profile with another player.'], ['/overlay', 'Your OBS widget, with approval.']],
        gam: [['/hero', 'Full hero card.'], ['/map', 'Info on a map.'], ['/mode', 'Game modes.'], ['/comp', 'Suggested team composition.'], ['/lore', "A hero's backstory."], ['/random', 'A random hero.'], ['/trivia', 'Overwatch trivia.'], ['/meta', 'The current meta.']]
      }
    }
  };
  var state = { lang: 'es', tab: 'patch', cat: 'srv' };
  try { var saved = localStorage.getItem('athena-lang'); if (saved === 'es' || saved === 'en') state.lang = saved; } catch (e) {}

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var all = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  function pills(host, map, current, key) {
    host.textContent = '';
    Object.keys(map).forEach(function (id) {
      var b = el('button', null, map[id]);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(id === current));
      b.addEventListener('click', function () { state[key] = id; render(); });
      host.appendChild(b);
    });
  }

  function render() {
    var t = I[state.lang];
    document.documentElement.lang = state.lang;
    document.title = t.title;
    var md = $('meta[name=description]'); if (md) md.setAttribute('content', t.desc);
    all('[data-t]').forEach(function (n) { n.textContent = t[n.getAttribute('data-t')]; });
    all('[data-a]').forEach(function (n) { n.setAttribute('aria-label', t[n.getAttribute('data-a')]); });
    all('[data-lang]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-lang') === state.lang)); });

    var chips = $('#chips'); chips.textContent = '';
    t.chips.forEach(function (c) { chips.appendChild(el('span', null, c)); });

    pills($('#heroTabs'), t.tabs, state.tab, 'tab');
    var e = t.embeds[state.tab], box = $('#embed'); box.textContent = '';
    box.appendChild(el('span', 't', e.title));
    e.rows.forEach(function (r) {
      var d = el('div'); d.appendChild(el('span', 'n', r[0])); d.appendChild(el('span', 'x', r[1])); box.appendChild(d);
    });
    box.appendChild(el('span', 'f', e.foot));

    var catLabels = {};
    Object.keys(t.cats).forEach(function (k) { catLabels[k] = t.cats[k] + ' · ' + t.cmds[k].length; });
    pills($('#cats'), catLabels, state.cat, 'cat');
    var list = $('#cmds'); list.textContent = '';
    t.cmds[state.cat].forEach(function (c) {
      var card = el('div', 'card cmd'); card.appendChild(el('code', null, c[0])); card.appendChild(el('span', null, c[1])); list.appendChild(card);
    });
  }

  all('[data-lang]').forEach(function (b) {
    b.addEventListener('click', function () {
      state.lang = b.getAttribute('data-lang');
      try { localStorage.setItem('athena-lang', state.lang); } catch (e) {}
      render();
    });
  });
  render();
})();
