const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getHeroes, findByName, suggest } = require('../api');
const { getLinkedPlayer, getLang } = require('../state');
const {
  createOverlay,
  deleteOverlay,
  fetchSnapshots,
  getOverlay,
  addManualMatch,
  undoLastMatch,
  correctMatch,
  setRole,
  setLangOverlay,
  rotateToken,
  displayData,
  totalsOf,
  boxesOf,
  heroesByKey,
  overlayUrl,
  isOwner,
  hasAccess,
  grantAccess,
  revokeAccess,
  listAccess,
  createAdminSetupToken,
  revokeReaderKey,
  approveReaderPair,
} = require('../overlay');
const { playerErrorMessage } = require('./perfil');

// Si la persona pegó un código, quiere vincular, aunque el campo accion
// haya quedado en «Descargar» (Discord lo esconde en «+1 más»).
function accionLector(accion, codigo) {
  if (codigo) return 'vincular';
  return accion || 'descargar';
}

const roleChoices = [
  { name: 'Tanque', value: 'tank', name_localizations: { 'en-US': 'Tank', 'en-GB': 'Tank' } },
  { name: 'Daño', value: 'damage', name_localizations: { 'en-US': 'Damage', 'en-GB': 'Damage' } },
  { name: 'Apoyo', value: 'support', name_localizations: { 'en-US': 'Support', 'en-GB': 'Support' } },
];
// En /overlay rol la última opción es el programa que lee la pantalla.
const roleModeChoices = [
  ...roleChoices,
  {
    name: 'Automático con el lector',
    value: 'lector',
    name_localizations: { 'en-US': 'Automatic with the reader', 'en-GB': 'Automatic with the reader' },
  },
];
const resultChoices = [
  { name: 'Ganada', value: 'win' },
  { name: 'Perdida', value: 'loss' },
  { name: 'Empate', value: 'draw' },
];
const resultLabel = { win: 'ganada', loss: 'perdida', draw: 'empate' };

// Lo delicado (enlaces privados) va por DM para que quede guardado en el
// chat privado con Athena. Si la persona tiene los DMs cerrados, cae a la
// respuesta efímera de siempre, que solo ve quien usó el comando.
async function sendSensitive(interaction, content) {
  try {
    await interaction.user.send(content);
    return true;
  } catch {
    return false;
  }
}

// Discord permite 2000 caracteres por mensaje: las guías largas van en
// partes, en orden, y si una parte falla se avisa para caer al respaldo corto.
async function sendSensitiveParts(interaction, parts) {
  try {
    for (const part of parts) await interaction.user.send(part);
    return true;
  } catch {
    return false;
  }
}

// Guía corta que llega por DM al activar: enlace + cómo dejarlo en el stream.
function activationGuide(label, url) {
  return [
    `✅ **Overlay activado para ${label}**`,
    '',
    `🔗 Tu enlace privado: ${url}`,
    'No lo compartas: quien tenga el enlace puede ver tu widget.',
    '',
    '**Para ponerlo en tu stream (OBS)**',
    '1. En Fuentes presiona **+** → **Navegador**.',
    '2. Pega tu enlace privado en URL.',
    '3. Ancho **472**, alto **112**. Acepta.',
    '4. Muévelo a una esquina donde no tape el juego. El fondo es transparente.',
    '',
    '**Cómo se actualiza**',
    '• Tu rango y la barra de temporada salen de tu perfil público de Overwatch: déjalo en público.',
    '• Las últimas 10 partidas parten vacías y se llenan solas con tus competitivas, con unos minutos de retraso.',
    '• ¿Quieres que una partida aparezca al instante? Usa `/overlay registrar`.',
    '• La franja alterna sola entre tus últimas 10 y tu récord de temporada.',
    '',
    '**Comandos útiles**',
    '• `/overlay lector` — opcional: un programita para tu PC que pone la insignia de tu rol en vivo, automático en cada partida.',
    '• `/overlay rol` — cambia el rol del emblema o vuelve al automático.',
    '• `/overlay idioma` — pone el overlay en español o inglés.',
    '• `/overlay estado` — revisa cómo va tu overlay.',
    '• `/overlay enlace` — te reenvío tu enlace por aquí.',
    '• `/overlay revocar` — borra tu overlay y mata el enlace.',
  ].join('\n');
}

const ignoredReason = {
  vacio: 'tu perfil llegó sin competitivas (¿quedó privado?)',
  temporada: 'el número de temporada y los totales de tu perfil no calzan todavía',
  baja: 'Blizzard muestra menos partidas que antes, y Athena espera otra lectura antes de cambiar tu barra',
  arrastre: 'tu perfil ya dice la temporada nueva, pero sus totales parecen incluir partidas de la anterior',
  especial: 'tu perfil muestra un número de temporada que Athena no conoce, y no se mezcla con la normal',
};

// Texto de /overlay estado. Las fechas van como <t:…>: Discord las muestra en
// la hora local de quien lee.
function statusLines(record, heroes = {}) {
  const d = displayData(record, heroes);
  const boxes = boxesOf(record);
  const totals = totalsOf(record).filter((t) => t.snapshot.general?.played > 0);
  const counted = totals.filter((t) => t.counts)
    .sort((a, b) => (a.platform === b.platform ? (a.snapshot.mode === '6v6') - (b.snapshot.mode === '6v6') : 0));
  const publishedAt = boxes.map(({ state }) => state.snapshot?.publishedAt).filter(Boolean).sort().at(-1);
  const place = (platform) => (platform === 'console' ? 'consola' : 'PC');
  const epoch = (iso) => Math.floor(Date.parse(iso) / 1000);
  const lines = [
    `**${d.username}** · ${d.rank ? d.rank.label : 'Sin rango'} · ${d.roleLabel}`,
  ];
  if (record.lastError) {
    lines.push(`⚠️ Última lectura falló (${record.lastError}); el widget sigue mostrando el último dato conocido.`);
  } else {
    for (const { platform, state } of boxes) {
      // Un cajón que igual no se suma no preocupa a nadie si llega vacío.
      if (!state.ignored || (state.ignored.reason === 'vacio' && !totals.some((t) => t.counts && t.platform === platform))) continue;
      lines.push(`⚠️ ${place(platform)}: desde <t:${epoch(state.ignored.since)}:f> ${ignoredReason[state.ignored.reason]}. Athena conserva su último dato bueno.`);
    }
  }
  lines.push('', `**Temporada ${d.season ?? '—'}**`,
    `${d.seasonTotals.won} ganadas · ${d.seasonTotals.draws} empates · ${d.seasonTotals.lost} perdidas${d.seasonTotals.winrate == null ? '' : ` · ${d.seasonTotals.winrate}%`}`);
  if (counted.length) {
    const parts = counted.map(({ platform, snapshot: s }) => `${place(platform)} ${s.mode === '6v6' ? '6v6 por rol' : '5v5'} (${s.general.won}G · ${s.general.lost}P)`);
    lines.push(`Tu barra suma: ${parts.join(' + ')}.`);
  }
  lines.push('', `**Últimas partidas** (${d.last10.length} de 10, más reciente primero)`);
  if (d.last10.length) {
    const mark = { win: '🟢', loss: '🔴', draw: '⚪' };
    const word = { win: 'ganada', loss: 'perdida', draw: 'empate' };
    for (const m of d.last10) lines.push(`${mark[m.result] || '⚪'} ${m.name} · ${word[m.result] || m.result}`);
  } else {
    lines.push('Todavía no hay partidas registradas en la franja.');
  }
  lines.push('', '**Actualización**');
  const chile = publishedAt ? new Intl.DateTimeFormat('es-CL', {
    timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(publishedAt)).replace(',', '') : null;
  lines.push(publishedAt
    ? `Blizzard actualizó tu perfil el ${chile} hora de Chile (<t:${epoch(publishedAt)}:R>). Si jugaste después, falta que Blizzard publique esas partidas; Athena las suma sola cuando aparezcan.`
    : 'Blizzard no informa cuándo actualizó tu perfil. Si falta una partida, puede que todavía no la publique.');
  if (!counted.some((t) => t.snapshot.mode === '6v6')) {
    lines.push('La 6v6 por rol también cuenta, si Blizzard la publica en tu perfil. Si la jugaste y no aparece aquí, es Blizzard quien no la muestra: Athena no la descarta.');
  }
  for (const { platform, state } of boxes) {
    const only6v6 = state.snapshot?.mode === '6v6' && state.parked?.snapshot?.season !== state.snapshot.season
      && counted.some((t) => t.snapshot === state.snapshot);
    if (only6v6) lines.push(`En ${place(platform)}, Blizzard muestra ahora solo la 6v6 por rol. Si también jugaste 5v5, se sumará cuando vuelva a mostrarlo.`);
  }
  return lines;
}

async function resolveHero(input) {
  if (!input) return null;
  const heroes = await getHeroes('es');
  return findByName(heroes, input) || null;
}

// Guía del lector en 3 mensajes (descarga+instalación / por qué+cómo
// funciona / seguridad), cada uno bajo el límite de 2000 de Discord.
function lectorGuideParts(en, downloadUrl) {
  return en ? [
    [
          '🎯 **Athena reader: your badge follows your role live** (optional)',
          '',
          'Without it, Athena learns your role after the match, with a delay. With the reader, the badge changes by itself while you play. It only looks at the ability icon strip of your screen (bottom right), on your PC, and sends Athena just your hero and role. No screenshots leave your computer.',
          '',
          `⬇️ Download: ${downloadUrl}`,
          'The reader is included with your overlay (US$3/month); there is no extra charge.',
          '',
          '**Install (once)**',
          '1. Double-click the downloaded file and accept. It installs just for your user, no admin needed.',
          '2. Windows may warn about an unknown publisher: click **More info** → **Run anyway**. That happens because the program is new and unsigned.',
          '3. The reader opens and shows a code. On its first launch, the reader downloads the official ability icons from the internet (OverFast, the same public source Athena uses) so it can recognize your hero; they are not included in the installer, and once a day it checks by itself for new heroes. In Discord use `/overlay lector`, pick **Link with code** and paste it.',
          '4. Done. It does not start with Windows: open it from the Start menu when you are going to play, and it works by itself in every match. It only looks at your screen while Overwatch is in the foreground. If you close its window, it stays in the taskbar, next to the clock: right-click its icon → **Show** or **Quit**.',
    ].join('\n'),
    [
          '**Why a reader, instead of just pasting a link like in LoL?** Because Riot does publish League of Legends match history match by match, so sites and overlays can read it without installing anything. Blizzard decided not to do that in Overwatch: outside the game it only publishes totals from your public profile, with no ordered match list and no word on which hero you are playing right now. That is why Athena rebuilds your last matches by comparing totals, with a small delay, and the optional reader looks at your ability icons on your own PC so the role badge is right live. If Blizzard opened that data up, the reader would not be needed.',
          '',
          '**How it works and how long it takes:** it only looks at the ability icon strip on your PC, recognizes the hero by comparing it with the official icons, gets the role from that and tells Athena. When you enter a match the badge is set in about 2 to 4 seconds, same as switching hero within the same role; it needs to see at least two abilities ready, so with several on cooldown it can take longer. The role stays locked during the match so your death replay or spectating a teammate cannot change it; between matches it releases after about 1 minute in the menu, so the next match already starts with the right role. In open queue, switching role mid-match takes about 45 seconds to be accepted, because of that same protection. It is ideal for role-queue competitive. If you close the game, your overlay stays on the last role the reader detected.',
    ].join('\n'),
    [
          '**Is it safe?** Download it only from the link Athena sends you by private message when you use `/overlay lector`; if someone sends you another link or a file with the same name, do not open it, it is not ours. It only looks at the strip of your screen where your abilities are, on your own PC: it sends no screenshots, does not record your screen and does not read your files. It does not touch the game: it does not read its memory, press keys or click, and gives you no advantage in a match; it only tells Athena your hero and your role. Its code is open on GitHub, in the Athena repository, lector folder. Windows may warn "Windows protected your PC" because the program is new and has no digital signature yet; that does not mean it has a virus. You can turn it off with `/overlay lector` → Turn the reader off and uninstall it from Windows Settings; without the reader, your overlay keeps working with the usual delay.',
    ].join('\n'),
  ] : [
    [
          '🎯 **Lector de Athena: tu insignia sigue tu rol en vivo** (opcional)',
          '',
          'Sin el lector, Athena sabe tu rol después de la partida, con retraso. Con el lector, la insignia cambia sola mientras juegas. Solo mira la franja de tus habilidades en tu pantalla (abajo a la derecha), en tu PC, y le avisa a Athena solo tu héroe y tu rol. Ninguna captura sale de tu computador.',
          '',
          `⬇️ Descarga: ${downloadUrl}`,
          'El lector viene incluido con tu overlay (US$3 al mes); no tiene costo extra.',
          '',
          '**Instalar (una sola vez)**',
          '1. Doble clic al archivo descargado y acepta. Se instala solo para tu usuario, sin pedir administrador.',
          '2. Windows puede avisar de un editor desconocido: toca **Más información** → **Ejecutar de todas formas**. Pasa porque el programa es nuevo y no tiene firma pagada.',
          '3. El lector se abre y muestra un código. En su primer arranque, el lector descarga los íconos oficiales de las habilidades desde internet (OverFast, la misma fuente pública que usa Athena) para poder reconocer a tu héroe; no vienen dentro del instalador, y una vez al día revisa solo si hay héroes nuevos. En Discord usa `/overlay lector`, elige **Vincular con código** y pégalo.',
          '4. Listo. No parte con Windows: ábrelo desde el menú Inicio cuando vayas a jugar y funciona solo en cada partida. Solo mira tu pantalla cuando Overwatch está en primer plano. Si cierras su ventana, sigue en la barra de tareas, junto al reloj: clic derecho en su ícono → **Mostrar** o **Salir**.',
    ].join('\n'),
    [
          '**¿Por qué un lector y no solo pegar un enlace como en LoL?** Porque Riot sí publica el historial partida por partida de League of Legends, y por eso existen sitios y overlays que lo leen sin instalar nada. Blizzard decidió no hacerlo en Overwatch: fuera del juego solo publica totales de tu perfil público, sin la lista de partidas en orden ni qué héroe estás jugando ahora. Por eso Athena reconstruye tus últimas partidas comparando totales, con un poco de retraso, y el lector opcional mira los íconos de tus habilidades en tu propio PC para que la insignia de rol sea correcta en vivo. Si Blizzard abriera esos datos, el lector no haría falta.',
          '',
          '**Cómo funciona y cuánto demora:** mira solo la franja de tus habilidades en tu PC, reconoce el héroe comparándola con los íconos oficiales, de ahí sale el rol y le avisa a Athena. Al entrar a una partida la insignia se pone en unos 2 a 4 segundos, igual que al cambiar de héroe en el mismo rol; necesita ver al menos dos habilidades listas, así que con varias enfriándose puede demorar más. El rol queda fijado dentro de la partida para que la repetición de tu muerte o espectar a un compañero no lo cambie; entre partidas se suelta tras cerca de 1 minuto en el menú, y la siguiente partida ya parte con el rol correcto. En cola abierta, cambiar de rol dentro de la misma partida demora unos 45 segundos en aceptarse, por esa misma protección. Es ideal para competitivo por rol. Si cierras el juego, tu overlay se queda en el último rol que detectó el lector.',
    ].join('\n'),
    [
          '**¿Es seguro?** Descárgalo solo desde el enlace que Athena te manda por mensaje privado al usar `/overlay lector`; si alguien te pasa otro enlace o archivo con el mismo nombre, no lo abras, no es el nuestro. Solo mira la franja de tu pantalla donde están tus habilidades, en tu propio PC: no manda capturas, no graba tu pantalla y no lee tus archivos. No toca el juego: no lee su memoria, no aprieta teclas ni clics, no te da ninguna ventaja en partida; solo avisa a Athena tu héroe y tu rol. Su código está abierto en GitHub, en el repositorio de Athena, carpeta lector. Windows puede avisar «Windows protegió tu PC» porque el programa es nuevo y aún no tiene firma digital; no significa que tenga un virus. Puedes apagarlo con `/overlay lector` → Apagar el lector y desinstalarlo desde Configuración de Windows; sin el lector, tu overlay sigue funcionando con el retraso normal.',
    ].join('\n'),
  ];
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('overlay')
    .setDescription('Widget privado para OBS con tu rango, temporada y últimas 10 partidas')
    .addSubcommand((s) => s
      .setName('activar')
      .setDescription('Activa tu overlay usando tu BattleTag vinculado')
      .addStringOption((o) => o.setName('rol').setDescription('Rol inicial del emblema').addChoices(...roleChoices)))
    .addSubcommand((s) => s
      .setName('idioma')
      .setDescription('Cambia el idioma del overlay (español o inglés)')
      .addStringOption((o) => o.setName('idioma').setDescription('Idioma del overlay').setRequired(true)
        .addChoices({ name: 'Español', value: 'es' }, { name: 'English', value: 'en' })))
    .addSubcommand((s) => s.setName('enlace').setDescription('Muestra tu enlace privado para OBS'))
    .addSubcommand((s) => s
      .setName('rol')
      .setDescription('Rol fijo del emblema, o automático con el lector que lee tu pantalla')
      .addStringOption((o) => o.setName('rol').setDescription('Rol a mostrar').setRequired(true)
        .addChoices(...roleModeChoices)))
    .addSubcommand((s) => s
      .setName('registrar')
      .setDescription('Registra una partida a mano para que aparezca al instante')
      .addStringOption((o) => o.setName('heroe').setDescription('Personaje principal').setRequired(true).setAutocomplete(true))
      .addStringOption((o) => o.setName('resultado').setDescription('Resultado').setRequired(true).addChoices(...resultChoices)))
    .addSubcommand((s) => s
      .setName('corregir')
      .setDescription('Corrige una partida de las últimas 10 (1 = la más reciente)')
      .addIntegerOption((o) => o.setName('posicion').setDescription('Posición desde la izquierda').setRequired(true).setMinValue(1).setMaxValue(10))
      .addStringOption((o) => o.setName('heroe').setDescription('Personaje correcto').setAutocomplete(true))
      .addStringOption((o) => o.setName('resultado').setDescription('Resultado correcto').addChoices(...resultChoices)))
    .addSubcommand((s) => s.setName('deshacer').setDescription('Quita la última partida registrada'))
    .addSubcommand((s) => s.setName('estado').setDescription('Muestra cómo va tu overlay'))
    .addSubcommand((s) => s.setName('revocar').setDescription('Revoca tu enlace y borra tu overlay'))
    .addSubcommand((s) => s
      .setName('lector')
      .setDescription('Lector opcional que pone el rol de tu insignia en vivo, automático')
      .addStringOption((o) => o.setName('accion').setDescription('Descargar el lector, vincularlo con su código o apagarlo')
        .addChoices(
          { name: 'Descargar el lector', value: 'descargar', name_localizations: { 'en-US': 'Download the reader', 'en-GB': 'Download the reader' } },
          { name: 'Vincular con código', value: 'vincular', name_localizations: { 'en-US': 'Link with code', 'en-GB': 'Link with code' } },
          { name: 'Apagar el lector', value: 'revocar', name_localizations: { 'en-US': 'Turn the reader off', 'en-GB': 'Turn the reader off' } },
        ))
      .addStringOption((o) => o.setName('codigo').setDescription('Código que muestra el lector, por ejemplo ABCD-2345')))
    .addSubcommandGroup((g) => g
      .setName('acceso')
      .setDescription('Administra quién puede usar el overlay (solo la dueña)')
      .addSubcommand((s) => s
        .setName('permitir')
        .setDescription('Autoriza a una persona a usar el overlay')
        .addUserOption((o) => o.setName('usuario').setDescription('Persona a autorizar').setRequired(true)))
      .addSubcommand((s) => s
        .setName('quitar')
        .setDescription('Quita el acceso y borra el overlay de esa persona')
        .addUserOption((o) => o.setName('usuario').setDescription('Persona a la que quitar el acceso').setRequired(true)))
      .addSubcommand((s) => s.setName('lista').setDescription('Muestra quién tiene acceso'))
      .addSubcommand((s) => s.setName('panel').setDescription('Enlace privado de configuración del panel web'))),

  async autocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== 'heroe') return interaction.respond([]);
    const heroes = await getHeroes('es').catch(() => []);
    return interaction.respond(suggest(heroes, focused.value));
  },

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const group = interaction.options.getSubcommandGroup(false);
    const userId = interaction.user.id;
    const record = getOverlay(userId);

    if (group === 'acceso') {
      if (!isOwner(userId)) {
        await interaction.reply({ content: 'Solo la dueña del bot puede administrar el acceso al overlay.', ephemeral: true });
        return;
      }
      if (sub === 'panel') {
        const base = (process.env.OVERLAY_PUBLIC_URL || '').replace(/\/$/, '');
        const token = createAdminSetupToken();
        const content = [
          `Panel privado: ${base}/admin`,
          `Enlace de configuración de un solo uso (15 minutos): ${base}/admin/setup?token=${token}`,
          'Úsalo solo si todavía falta guardar el Client Secret. No compartas ese enlace.',
        ].join('\n');
        const sent = await sendSensitive(interaction, content);
        await interaction.reply({
          content: sent
            ? '📩 Te mandé el enlace del panel por mensaje privado.'
            : `No pude mandarte un DM (¿los tienes cerrados?). Te lo dejo aquí, solo lo ves tú:\n${content}`,
          ephemeral: true,
        });
        return;
      }
      if (sub === 'lista') {
        const allowed = listAccess();
        await interaction.reply({
          content: allowed.length
            ? ['Personas con acceso al overlay:', ...allowed.map((a) => `• <@${a.userId}>`)].join('\n')
            : 'Nadie más tiene acceso todavía. Autoriza con `/overlay acceso permitir`.',
          ephemeral: true,
        });
        return;
      }
      const target = interaction.options.getUser('usuario', true);
      if (target.bot) {
        await interaction.reply({ content: 'Esa cuenta es un bot; el acceso es para personas.', ephemeral: true });
        return;
      }
      if (sub === 'permitir') {
        if (isOwner(target.id)) {
          await interaction.reply({ content: 'Tú ya tienes acceso siempre, como dueña.', ephemeral: true });
          return;
        }
        const added = grantAccess(target.id, userId);
        await interaction.reply({
          content: added
            ? `✅ <@${target.id}> ya puede usar el overlay. Que vincule su BattleTag con \`/vincular\` y active con \`/overlay activar\`.`
            : `<@${target.id}> ya tenía acceso.`,
          ephemeral: true,
        });
        return;
      }
      if (sub === 'quitar') {
        if (isOwner(target.id)) {
          await interaction.reply({ content: 'No puedes quitarte el acceso a ti misma como dueña.', ephemeral: true });
          return;
        }
        const { hadAccess, hadOverlay } = revokeAccess(target.id);
        await interaction.reply({
          content: hadAccess || hadOverlay
            ? `✅ Acceso quitado a <@${target.id}>${hadOverlay ? ' y su overlay fue borrado; su enlace ya no funciona' : ''}.`
            : `<@${target.id}> no tenía acceso.`,
          ephemeral: true,
        });
        return;
      }
      return;
    }

    if (!hasAccess(userId)) {
      await interaction.reply({
        content: 'El overlay es por invitación y todavía no tienes acceso. Pídele a la dueña del bot que te autorice.',
        ephemeral: true,
      });
      return;
    }

    if (sub === 'activar') {
      const player = getLinkedPlayer(userId);
      if (!player) {
        await interaction.reply({
          content: 'Primero vincula tu BattleTag con `/vincular`. El overlay usa ese perfil y debe estar público.',
          ephemeral: true,
        });
        return;
      }
      await interaction.deferReply({ ephemeral: true });
      try {
        const snapshots = await fetchSnapshots(player.id);
        const created = createOverlay({
          userId,
          player,
          role: interaction.options.getString('rol'),
          lang: interaction.options.getString('idioma') || (interaction.guildId ? getLang(interaction.guildId) : 'es'),
          snapshots,
        });
        const dmContent = activationGuide(player.label, overlayUrl(created));
        const sent = await sendSensitive(interaction, dmContent);
        await interaction.editReply(sent
          ? `✅ Overlay activado para **${player.label}**. Te mandé tu enlace privado por mensaje privado.`
          : `✅ Overlay activado para **${player.label}**. No pude mandarte un DM (¿los tienes cerrados?), así que te dejo el enlace aquí, solo lo ves tú:\n${dmContent}`);
      } catch (err) {
        const msg = playerErrorMessage(err, 'es');
        await interaction.editReply(msg || 'No pude leer tu perfil. Revisa que esté público e inténtalo de nuevo en unos minutos.');
      }
      return;
    }

    if (!record) {
      await interaction.reply({ content: 'Todavía no tienes overlay. Actívalo con `/overlay activar`.', ephemeral: true });
      return;
    }


    if (sub === 'lector') {
      const en = record.lang === 'en';
      const accion = accionLector(
        interaction.options.getString('accion'),
        interaction.options.getString('codigo'),
      );
      if (accion === 'revocar') {
        revokeReaderKey(userId);
        await interaction.reply({
          content: en
            ? '✅ Reader turned off. Your overlay goes back to the usual automatic role. You can also uninstall the program from Windows Settings.'
            : '✅ Lector apagado. Tu overlay vuelve al rol automático de siempre. También puedes desinstalar el programa desde la Configuración de Windows.',
          ephemeral: true,
        });
        return;
      }
      if (accion === 'vincular') {
        const codigo = interaction.options.getString('codigo');
        if (!codigo) {
          await interaction.reply({
            content: en
              ? 'Open the reader on your PC: it shows a code like ABCD-2345. Then use `/overlay lector` with **Link with code** and paste that code.'
              : 'Abre el lector en tu PC: muestra un código como ABCD-2345. Después usa `/overlay lector` con **Vincular con código** y pega ese código.',
            ephemeral: true,
          });
          return;
        }
        const result = approveReaderPair(userId, codigo);
        await interaction.reply({
          content: result.ok
            ? (en
              ? '✅ Linked. The reader on your PC connects by itself in a few seconds; from then on your badge follows your role live, with nothing to press.'
              : '✅ Vinculado. El lector de tu PC se conecta solo en unos segundos; desde ahí tu insignia sigue tu rol en vivo, sin apretar nada.')
            : (en
              ? 'That code did not work: it may have expired (they last 10 minutes) or been typed wrong. Check the code in the reader window and try again.'
              : 'Ese código no funcionó: puede haber vencido (duran 10 minutos) o estar mal copiado. Revisa el código en la ventana del lector e inténtalo de nuevo.'),
          ephemeral: true,
        });
        return;
      }
      const publicBase = (process.env.OVERLAY_PUBLIC_URL || '').replace(/\/$/, '');
      const downloadUrl = process.env.LECTOR_DOWNLOAD_URL
        || (publicBase ? `${publicBase}/lector/descargar` : '/lector/descargar');
      const parts = lectorGuideParts(en, downloadUrl);
      const sent = await sendSensitiveParts(interaction, parts);
      const manualUrl = 'https://soofiaa.github.io/athena-bot/manual.html';
      await interaction.reply({
        content: sent
          ? (en ? '📩 I sent you the reader download and steps by private message.' : '📩 Te mandé la descarga del lector y los pasos por mensaje privado.')
          : (en
            ? `I could not DM you (are DMs closed?). Download the reader here, only you can see it: ${downloadUrl}\nStep by step and safety details: ${manualUrl}`
            : `No pude mandarte un DM (¿los tienes cerrados?). Descarga el lector aquí, solo lo ves tú: ${downloadUrl}\nPaso a paso y detalles de seguridad: ${manualUrl}`),
        ephemeral: true,
      });
      return;
    }

    if (sub === 'idioma') {
      const lang = interaction.options.getString('idioma');
      setLangOverlay(userId, lang);
      await interaction.reply({
        content: lang === 'en'
          ? '✅ Overlay language set to English. It will update in OBS in a few seconds.'
          : '✅ Idioma del overlay cambiado a español. Se actualiza en OBS en unos segundos.',
        ephemeral: true,
      });
      return;
    }

    if (sub === 'enlace') {
      const content = `Tu enlace privado para OBS: ${overlayUrl(record)}\nNo lo compartas. Si se filtra, usa \`/overlay revocar\` y vuelve a activarlo.`;
      const sent = await sendSensitive(interaction, content);
      await interaction.reply({
        content: sent
          ? '📩 Te mandé tu enlace privado por mensaje privado.'
          : `No pude mandarte un DM (¿los tienes cerrados?). Te lo dejo aquí, solo lo ves tú:\n${content}`,
        ephemeral: true,
      });
      return;
    }

    if (sub === 'rol') {
      const role = interaction.options.getString('rol');
      const en = record.lang === 'en';
      setRole(userId, role);
      let content;
      if (role === 'lector') {
        content = record.readerKeyHash
          ? (en
            ? '✅ Automatic with the reader: your badge follows the role the program detects on your screen, live in every match. If you close the game, your overlay stays on the last role the reader detected.'
            : '✅ Automático con el lector: tu insignia sigue el rol que el programa detecte en tu pantalla, en vivo en cada partida. Si cierras el juego, tu overlay se queda en el último rol que detectó el lector.')
          : (en
            ? '✅ Automatic with the reader is on, but you have not linked the reader yet, so for now the badge uses the usual delayed role.\nTo get it live: use `/overlay lector` → **Download the reader**, install it with a double click, and link it with the code it shows. It takes a minute, once.'
            : '✅ Automático con el lector quedó activado, pero todavía no vinculas el lector, así que por ahora la insignia usa el rol tardío de siempre.\nPara tenerla en vivo: usa `/overlay lector` → **Descargar el lector**, instálalo con doble clic y vincúlalo con el código que muestra. Es un minuto, una sola vez.');
      } else {
        content = en
          ? '✅ Badge role fixed. The reader will not change it until you pick **Automatic with the reader** again.'
          : '✅ Rol del emblema fijo. El lector no lo va a cambiar hasta que vuelvas a elegir **Automático con el lector**.';
      }
      await interaction.reply({ content, ephemeral: true });
      return;
    }

    if (sub === 'registrar' || sub === 'corregir') {
      await interaction.deferReply({ ephemeral: true });
      const heroInput = interaction.options.getString('heroe');
      const hero = heroInput ? await resolveHero(heroInput) : null;
      if (heroInput && !hero) {
        await interaction.editReply('No encontré ese personaje. Elige uno de la lista.');
        return;
      }
      if (sub === 'registrar') {
        const result = interaction.options.getString('resultado');
        addManualMatch(userId, hero.key, result);
        await interaction.editReply(`✅ Partida ${resultLabel[result]} con **${hero.name}** registrada. Ya debería verse en OBS.`);
      } else {
        const position = interaction.options.getInteger('posicion');
        const corrected = correctMatch(userId, position, {
          ...(hero ? { hero: hero.key } : {}),
          result: interaction.options.getString('resultado') || undefined,
        });
        await interaction.editReply(corrected
          ? `✅ Partida en la posición ${position} corregida.`
          : 'No hay una partida en esa posición todavía.');
      }
      return;
    }

    if (sub === 'deshacer') {
      const removed = undoLastMatch(userId);
      await interaction.reply({
        content: removed ? '✅ Última partida quitada del overlay.' : 'No hay partidas registradas para quitar.',
        ephemeral: true,
      });
      return;
    }

    if (sub === 'estado') {
      const heroes = await heroesByKey().catch(() => ({}));
      const lines = statusLines(record, heroes);
      const embed = new EmbedBuilder()
        .setColor(0xf99e1a)
        .setTitle(lines[0].replace(/\*\*/g, ''))
        .setFooter({ text: 'Athena · Overlay' });
      let field = null;
      for (const line of lines.slice(1)) {
        const head = line.match(/^\*\*(.+)\*\*(.*)$/);
        if (head) {
          if (field) embed.addFields(field);
          field = { name: head[1] + head[2], value: '' };
        } else if (field) {
          field.value += (field.value ? '\n' : '') + line;
        } else if (line) {
          embed.setDescription((embed.data.description ? embed.data.description + '\n' : '') + line);
        }
      }
      if (field) embed.addFields(field);
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (sub === 'revocar') {
      deleteOverlay(userId);
      await interaction.reply({ content: '✅ Overlay borrado y enlace revocado.', ephemeral: true });
    }
  },
};

module.exports.sendSensitive = sendSensitive;
module.exports.statusLines = statusLines;
module.exports.activationGuide = activationGuide;
module.exports.accionLector = accionLector;
module.exports.lectorGuideParts = lectorGuideParts;
module.exports.sendSensitiveParts = sendSensitiveParts;
