const { SlashCommandBuilder } = require('discord.js');
const { getHeroes, findByName, suggest } = require('../api');
const { getLinkedPlayer, getLang } = require('../state');
const {
  createOverlay,
  deleteOverlay,
  fetchSnapshot,
  getOverlay,
  addManualMatch,
  undoLastMatch,
  correctMatch,
  setRole,
  setLangOverlay,
  rotateToken,
  displayData,
  heroesByKey,
  overlayUrl,
  isOwner,
  hasAccess,
  grantAccess,
  revokeAccess,
  listAccess,
  createAdminSetupToken,
  createReaderKey,
  revokeReaderKey,
} = require('../overlay');
const { playerErrorMessage } = require('./perfil');

const roleChoices = [
  { name: 'Tanque', value: 'tank' },
  { name: 'Daño', value: 'damage' },
  { name: 'Apoyo', value: 'support' },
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
    '• `/overlay rol` — cambia el rol del emblema o vuelve al automático.',
    '• `/overlay idioma` — pone el overlay en español o inglés.',
    '• `/overlay estado` — revisa cómo va tu overlay.',
    '• `/overlay enlace` — te reenvío tu enlace por aquí.',
    '• `/overlay revocar` — borra tu overlay y mata el enlace.',
  ].join('\n');
}

async function resolveHero(input) {
  if (!input) return null;
  const heroes = await getHeroes('es');
  return findByName(heroes, input) || null;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('overlay')
    .setDescription('Widget privado para OBS con tu rango, temporada y últimas 10 partidas')
    .addSubcommand((s) => s
      .setName('activar')
      .setDescription('Activa tu overlay usando tu BattleTag vinculado')
      .addStringOption((o) => o.setName('rol').setDescription('Rol inicial del emblema').addChoices(...roleChoices))
      .addStringOption((o) => o.setName('plataforma').setDescription('Plataforma del rango (por defecto PC)')
        .addChoices({ name: 'PC', value: 'pc' }, { name: 'Consola', value: 'console' })))
    .addSubcommand((s) => s
      .setName('idioma')
      .setDescription('Cambia el idioma del overlay (español o inglés)')
      .addStringOption((o) => o.setName('idioma').setDescription('Idioma del overlay').setRequired(true)
        .addChoices({ name: 'Español', value: 'es' }, { name: 'English', value: 'en' })))
    .addSubcommand((s) => s.setName('enlace').setDescription('Muestra tu enlace privado para OBS'))
    .addSubcommand((s) => s
      .setName('rol')
      .setDescription('Cambia el rol del emblema al instante o vuelve al automático')
      .addStringOption((o) => o.setName('rol').setDescription('Rol a mostrar').setRequired(true)
        .addChoices(...roleChoices, { name: 'Automático', value: 'auto' })))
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
      .setDescription('Clave del lector local de héroe/rol (solo la dueña, en prueba)')
      .addStringOption((o) => o.setName('accion').setDescription('Crear una clave nueva o revocar la actual')
        .addChoices({ name: 'Crear clave', value: 'crear' }, { name: 'Revocar clave', value: 'revocar' })))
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
        const platform = interaction.options.getString('plataforma') || 'pc';
        const snapshot = await fetchSnapshot(player.id, platform);
        const created = createOverlay({
          userId,
          player,
          platform,
          role: interaction.options.getString('rol') || 'support',
          lang: interaction.options.getString('idioma') || (interaction.guildId ? getLang(interaction.guildId) : 'es'),
          snapshot,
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
      if (!isOwner(userId)) {
        await interaction.reply({ content: 'El lector de héroe está en prueba solo para la dueña del bot.', ephemeral: true });
        return;
      }
      if (interaction.options.getString('accion') === 'revocar') {
        revokeReaderKey(userId);
        await interaction.reply({ content: '✅ Clave del lector revocada. El overlay vuelve al rol automático de siempre.', ephemeral: true });
        return;
      }
      const key = createReaderKey(userId);
      const base = (process.env.OVERLAY_PUBLIC_URL || '').replace(/\/$/, '');
      const content = [
        '🔑 **Clave de tu lector de héroe** (nueva; la anterior dejó de funcionar)',
        '',
        'Pégala una sola vez en el archivo `lector-config.json` de la carpeta del lector, así:',
        '```json',
        JSON.stringify({ servidor: base, clave: key }, null, 2),
        '```',
        'No la compartas: quien la tenga puede cambiar el rol que muestra tu overlay. Para matarla, usa `/overlay lector` con la opción Revocar clave.',
      ].join('\n');
      const sent = await sendSensitive(interaction, content);
      await interaction.reply({
        content: sent
          ? '📩 Te mandé la clave del lector por mensaje privado.'
          : `No pude mandarte un DM (¿los tienes cerrados?). Te la dejo aquí, solo la ves tú:\n${content}`,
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
      setRole(userId, role);
      await interaction.reply({
        content: role === 'auto'
          ? '✅ El emblema volverá a cambiar solo según el rol que juegues.'
          : '✅ Rol del emblema cambiado. Quedará fijo hasta que elijas Automático.',
        ephemeral: true,
      });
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
      const d = displayData(record, heroes);
      await interaction.reply({
        content: [
          `**${d.username}** · ${d.rank ? d.rank.label : 'Sin rango'} ${d.roleLabel}`,
          `Temporada ${d.season ?? '—'}: ${d.seasonTotals.won}G · ${d.seasonTotals.draws}E · ${d.seasonTotals.lost}P${d.seasonTotals.winrate == null ? '' : ` · ${d.seasonTotals.winrate}%`}`,
          `Últimas 10 registradas: ${d.last10.length}/10`,
          record.lastError ? `⚠️ Última lectura falló (${record.lastError}); el widget sigue mostrando el último dato conocido.` : 'Datos al día según la última lectura.',
        ].join('\n'),
        ephemeral: true,
      });
      return;
    }

    if (sub === 'revocar') {
      deleteOverlay(userId);
      await interaction.reply({ content: '✅ Overlay borrado y enlace revocado.', ephemeral: true });
    }
  },
};

module.exports.sendSensitive = sendSensitive;
module.exports.activationGuide = activationGuide;
