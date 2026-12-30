require('dotenv').config();
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  Events,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  StringSelectMenuBuilder,
  ChannelSelectMenuBuilder,
  ChannelType,
  PermissionFlagsBits,
  AttachmentBuilder,
} = require('discord.js');
const { fetchPatches, patchNotesUrl, buildPatchPayload } = require('./patches');
const { loadState, saveState, getLang, setLang, configuredGuilds, getGuildConfig, setGuildConfig, deleteGuild, alreadyWelcomed, markWelcomed, getWelcomeMessage, setWelcomeMessage } = require('./state');
const { writeAtomic } = require('./storage');
const { fetchShop, groupItems, groupTitle, groupDescription, SHOP_URL, OFFICIAL_SHOP_URL } = require('./shop');
const { onStatusChange, getHeroes } = require('./api');
const { fetchNews, isSeasonNews } = require('./news');
const { tx, numberLocale } = require('./locale');
const { startOverlayServer, refreshAll, checkExpirations } = require('./overlay');

const NEWS_INTERVAL_MS = 6 * 60 * 60 * 1000; // las temporadas no cambian cada 30 min: revisar cada 6 h

// Embeds de un pack: el primero lleva título/precio/descripción y los demás
// solo imagen, todos con la misma URL para que Discord los junte en galería.
function packEmbeds(group, sectionTitle, lang = 'es') {
  const items = group.items.filter((i) => i.image).slice(0, 10);
  const shown = items.length ? items : [group.head];
  return shown.map((item, i) => {
    const e = new EmbedBuilder().setURL(SHOP_URL).setColor(0xf99e1a);
    if (i === 0) {
      e.setTitle(groupTitle(group, lang).slice(0, 256))
        .setDescription(groupDescription(group, sectionTitle, lang));
    }
    if (item.image) e.setImage(item.image);
    return e;
  });
}

// Una página de /tienda = un pack con su galería; botones entre packs.
function shopPage(section, page, lang = 'es') {
  const t = tx(lang);
  const groups = groupItems(section.items);
  const pages = Math.max(groups.length, 1);
  const current = Math.min(Math.max(page, 0), pages - 1);
  const embeds = packEmbeds(groups[current], section.title, lang);
  embeds[0].setFooter({
    text: `${section.title === 'Seasonal Packs' ? t.season : t.weeklyShop} • ${t.page(current + 1, pages)} • ${t.sourceItemShop}`,
  });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('shop_prev').setLabel(t.prev).setStyle(ButtonStyle.Secondary).setDisabled(current === 0),
    new ButtonBuilder().setCustomId('shop_next').setLabel(t.next).setStyle(ButtonStyle.Secondary).setDisabled(current >= pages - 1)
  );
  return { embeds, components: pages > 1 ? [row] : [] };
}

const { DISCORD_TOKEN, CHANNEL_ID } = process.env;
const INTERVAL_MS = Number(process.env.CHECK_INTERVAL_MINUTES || 30) * 60 * 1000;

if (!DISCORD_TOKEN || !CHANNEL_ID) {
  console.error('Falta DISCORD_TOKEN o CHANNEL_ID en el archivo .env');
  process.exit(1);
}

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// Payload del parche: resumen con foto de cada héroe a la izquierda y
// botón a la página oficial. Si OverFast no responde, va sin retratos.
async function patchPayload(patch, lang = 'es', heroesApi) {
  const heroes = heroesApi ?? (await getHeroes(lang).catch(() => []));
  return buildPatchPayload(patch, heroes, lang);
}

// Destinos de los avisos automáticos: los servidores configurados con /configurar.
// Si ninguno está configurado, se usa el canal del .env (comportamiento original).
async function announcementTargets(category) {
  let targets = configuredGuilds();
  if (!targets.length && CHANNEL_ID) {
    const channel = await client.channels.fetch(CHANNEL_ID).catch(() => null);
    if (channel) {
      targets = [{ guildId: channel.guildId, channelId: CHANNEL_ID, ...getGuildConfig(channel.guildId) }];
    }
  }
  return targets
    .filter((target) => !category || target.categories[category])
    .map((target) => ({ ...target, lang: getLang(target.guildId) }));
}

// Envía un mensaje a cada destino, mencionando su rol si tiene uno (nunca @everyone).
async function sendToTargets(targets, build) {
  for (const target of targets) {
    const channel = await client.channels.fetch(target.channelId);
    const payload = build(target);
    if (target.roleId) {
      payload.content = [`<@&${target.roleId}>`, payload.content].filter(Boolean).join('\n');
      payload.allowedMentions = { roles: [target.roleId] };
    }
    await channel.send(payload);
  }
}

// Busca parches nuevos y los publica en los canales configurados. Solo envía los que no se han enviado.
async function checkPatches() {
  try {
    const targets = await announcementTargets('parches');
    const langs = [...new Set(targets.map((target) => target.lang))];
    if (!langs.length) langs.push(getLang(null));

    // Un fetch por idioma; los IDs de parche son los mismos en ambos
    const byLang = {};
    const heroesByLang = {};
    for (const lang of langs) {
      byLang[lang] = await fetchPatches(lang);
      heroesByLang[lang] = await getHeroes(lang).catch(() => []);
    }
    const patches = byLang[langs[0]];
    if (patches.length === 0) {
      console.warn('No se encontraron parches en la página. ¿Cambió el formato?');
      return;
    }

    const state = loadState();

    // Primera ejecución: guarda los parches actuales sin publicarlos para no llenar el canal.
    if (state.seen.length === 0) {
      saveState({ ...state, seen: patches.map((patch) => patch.key) });
      console.log(`Primera ejecución: ${patches.length} parches registrados, ninguno enviado.`);
      return;
    }

    const seen = new Set(state.seen);
    // Compatibilidad: los avisos antiguos guardaron solo el id; ese id ya
    // enviado cuenta como visto para todas sus entradas, sin reenviar nada.
    // Las entradas nuevas se deduplican por clave única (id + tipo), para
    // que dos entradas con el mismo id no se tapen entre sí.
    const nuevos = patches
      .filter((patch) => !seen.has(patch.key) && !seen.has(patch.id))
      .reverse(); // del más antiguo al más nuevo
    if (nuevos.length === 0) return;

    for (const patch of nuevos) {
      const payloads = {};
      for (const lang of langs) {
        const localized = byLang[lang].find((candidate) => candidate.key === patch.key) || patch;
        payloads[lang] = await patchPayload(localized, lang, heroesByLang[lang]);
      }
      await sendToTargets(targets, (target) => payloads[target.lang]);
      // Guarda después de cada envío para no repetir si falla a mitad
      const current = loadState();
      saveState({ ...current, seen: [...current.seen, patch.key] });
      console.log(`Parche enviado: ${patch.title}`);
    }
  } catch (err) {
    console.error('Error revisando parches:', err.message);
  }
}

// Avisa de noticias nuevas de temporada o mitad de temporada, en el idioma de cada servidor.
// La primera vez solo guarda las actuales.
async function checkSeasons() {
  try {
    const targets = await announcementTargets('noticias');
    const langs = [...new Set(targets.map((target) => target.lang))];
    if (!langs.length) langs.push(getLang(null));

    const byLang = {};
    for (const lang of langs) byLang[lang] = (await fetchNews(lang)).filter(isSeasonNews);
    const season = byLang[langs[0]];
    if (season.length === 0) {
      console.warn('No se encontraron noticias de temporada. ¿Cambió el formato de la página?');
      return;
    }

    const state = loadState();
    if (!state.news) {
      saveState({ ...state, news: season.map((n) => n.id) });
      console.log(`Temporadas registradas (${season.length} noticias), ninguna enviada.`);
      return;
    }

    const seen = new Set(state.news);
    const nuevas = season.filter((n) => !seen.has(n.id)).reverse(); // del más antiguo al más nuevo
    if (nuevas.length === 0) return;

    for (const n of nuevas) {
      await sendToTargets(targets, (target) => {
        const localized = byLang[target.lang].find((candidate) => candidate.id === n.id) || n;
        const date = localized.date
          ? new Date(localized.date).toLocaleDateString(numberLocale(target.lang), {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })
          : null;
        const embed = new EmbedBuilder()
          .setTitle(localized.title.slice(0, 256))
          .setURL(localized.url)
          .setDescription(tx(target.lang).seasonDesc)
          .setColor(0xf99e1a)
          .setFooter({ text: `${date ? `${date} • ` : ''}${tx(target.lang).sourceBlizzard}` });
        return { embeds: [embed] };
      });

      // Se guarda después de cada envío para no repetir si falla a mitad
      const current = loadState();
      saveState({ ...current, news: [...(current.news || []), n.id] });
      console.log(`Temporada/evento enviado: ${n.title}`);
    }
  } catch (err) {
    console.error('Error revisando temporadas:', err.message);
  }
}

// Secciones de la tienda que se vigilan (la de Esports se ignora)
const WATCHED_SECTIONS = ['Overwatch Shop', 'Seasonal Packs'];
const MAX_NEW_PACKS = 10; // un mensaje por pack, tope de mensajes por aviso

// Compara la tienda con la última revisión y publica solo los artículos nuevos.
async function checkShop() {
  try {
    const sections = await fetchShop();
    const watched = sections.filter((section) => WATCHED_SECTIONS.includes(section.title));

    // Si falta la tienda semanal, la página probablemente cambió: no tocar nada
    if (!watched.some((section) => section.title === 'Overwatch Shop')) {
      console.warn('No se encontró la tienda semanal. ¿Cambió el formato de la página?');
      return;
    }

    const current = [];
    for (const section of watched) {
      for (const item of section.items) {
        current.push({ key: `${section.title}|${item.name}`, section: section.title, item });
      }
    }

    const state = loadState();
    const keys = current.map((entry) => entry.key);

    // Primera ejecución: guarda la tienda actual sin publicarla
    if (!state.shop) {
      saveState({ ...state, shop: keys });
      console.log(`Tienda registrada (${keys.length} artículos), ninguno enviado.`);
      return;
    }

    const before = new Set(state.shop);
    const nuevos = current.filter((entry) => !before.has(entry.key));
    if (nuevos.length === 0) return;

    const targets = await announcementTargets('tienda');
    // Packs con al menos un artículo nuevo; si solo cambió un aspecto de un
    // pack conocido, se anuncia el pack completo igual, una sola vez.
    const newKeys = new Set(nuevos.map((entry) => entry.key));
    const newGroups = [];
    for (const section of watched) {
      for (const group of groupItems(section.items)) {
        if (group.items.some((item) => newKeys.has(`${section.title}|${item.name}`))) {
          newGroups.push({ section: section.title, group });
        }
      }
    }
    const shown = newGroups.slice(0, MAX_NEW_PACKS);

    for (const target of targets) {
      const t = tx(target.lang);
      const channel = await client.channels.fetch(target.channelId);
      for (let i = 0; i < shown.length; i++) {
        const payload = { embeds: packEmbeds(shown[i].group, shown[i].section, target.lang) };
        if (i === 0) {
          payload.content = t.shopNewsPacks(newGroups.length, nuevos.length);
          if (target.roleId) {
            payload.content = `<@&${target.roleId}>\n${payload.content}`;
            payload.allowedMentions = { roles: [target.roleId] };
          }
        }
        await channel.send(payload);
      }
      if (newGroups.length > shown.length) {
        await channel.send(t.shopMorePacks(newGroups.length - shown.length));
      }
    }

    // Se guarda al final para que un fallo de envío se reintente en la siguiente revisión
    saveState({ ...loadState(), shop: keys });
    console.log(`Tienda: ${nuevos.length} artículos nuevos enviados.`);
  } catch (err) {
    console.error('Error revisando la tienda:', err.message);
  }
}

// Avisa en los canales configurados cuando la API OverFast deja de responder y cuando vuelve
onStatusChange(async ({ down }) => {
  try {
    const targets = await announcementTargets(null);
    await sendToTargets(targets, (target) => ({
      content: down ? tx(target.lang).apiDown : tx(target.lang).apiUp,
    }));
    console.log(down ? 'Aviso enviado: API caída' : 'Aviso enviado: API recuperada');
  } catch (err) {
    console.error('No pude enviar el aviso de estado:', err.message);
  }
});

// Al entrar en un servidor nuevo, se presenta en su canal de sistema (o el primero donde pueda escribir)
client.on(Events.GuildDelete, (guild) => { try { deleteGuild(guild.id); } catch {} });
async function presentarse(guild) {
  try {
    const channel = guild.systemChannel || guild.channels.cache.find((c) => c.isTextBased() && c.permissionsFor(guild.members.me)?.has('SendMessages'));
    if (channel) {
      const t = tx(getLang(guild.id));
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('athena_configurar').setLabel(t.btnConfig).setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('athena_overlay').setLabel(t.btnOverlay).setStyle(ButtonStyle.Secondary)
      );
      // Borrar bienvenidas anteriores propias en este canal.
      let borradas = 0;
      const guardada = getWelcomeMessage(guild.id);
      if (guardada && guardada.channelId === channel.id) {
        try { const m = await channel.messages.fetch(guardada.messageId); await m.delete(); borradas++; } catch {}
      }
      try {
        const historial = await channel.messages.fetch({ limit: 100 });
        for (const m of historial.values()) {
          if (m.author.id !== client.user.id) continue;
          const ids = m.components.flatMap((fila) => fila.components.map((c) => c.customId));
          if (/Soy Athena|I am Athena/.test(m.content || '') || ids.includes('athena_configurar')) {
            try { await m.delete(); borradas++; } catch {}
          }
        }
      } catch (err) { console.error(`Bienvenida ${guild.name}: no pude revisar historial:`, err.message); }
      console.log(`Bienvenida ${guild.name}: anteriores borradas=${borradas}`);
      const enviada = await channel.send({ content: t.welcome, components: [row] });
      setWelcomeMessage(guild.id, channel.id, enviada.id);
      markWelcomed(guild.id);
      console.log(`Bienvenida ${guild.name}: nueva enviada id=${enviada.id}`);
    }
  } catch (err) {
    console.error('No pude enviar la bienvenida:', err.message);
  }
}

client.on(Events.GuildCreate, presentarse);

// Latido para el healthcheck de Docker/Uptime Kuma: mientras Athena esté conectada a
// Discord escribe data/heartbeat.json cada minuto. Si el proceso se pega o se desconecta,
// el archivo envejece y el contenedor se marca unhealthy aunque siga corriendo.
const HEARTBEAT_FILE = path.join(__dirname, '..', 'data', 'heartbeat.json');
function writeHeartbeat() {
  if (!client.isReady()) return;
  try {
    // Sin respaldo: se reescribe cada minuto. Atómico para que el healthcheck no lo lea a medias.
    writeAtomic(
      HEARTBEAT_FILE,
      JSON.stringify({ time: new Date().toISOString(), tag: client.user.tag, ping: client.ws.ping })
    );
  } catch (err) {
    console.error('No pude escribir el latido:', err.message);
  }
}

client.once(Events.ClientReady, async (c) => {
  console.log(`Conectado como ${c.user.tag}`);
  // Presentarse una sola vez también en los servidores donde ya estaba.
  for (const guild of c.guilds.cache.values()) {
    if (!alreadyWelcomed(guild.id)) await presentarse(guild);
  }
  writeHeartbeat();
  setInterval(writeHeartbeat, 60 * 1000);
  checkPatches();
  checkShop();
  checkSeasons();
  setInterval(checkPatches, INTERVAL_MS);
  setInterval(checkShop, INTERVAL_MS);
  setInterval(checkSeasons, NEWS_INTERVAL_MS);
  startOverlayServer({ onFailure: async (record) => { const user = await client.users.fetch(record.userId).catch(() => null); if (user) await user.send('Athena no pudo actualizar tu overlay de OBS. El widget sigue mostrando el último dato conocido; revisa que tu perfil de Overwatch siga público.').catch(() => {}); } });
  const revisarVencimientos = () => checkExpirations({
    notify: async ({ userId, expiresAt, lang }) => {
      const user = await client.users.fetch(userId).catch(() => null);
      if (!user) return;
      const fecha = new Date(expiresAt).toLocaleDateString(lang === 'en' ? 'en-US' : 'es-CL', { timeZone: 'America/Santiago' });
      const texto = lang === 'en'
        ? `Hi! Your Athena OBS overlay access expires on ${fecha}. To renew, pay US$3 per month via PayPal (https://www.paypal.com/paypalme/sofiamenzeldev) and write your Discord name in the payment note. If it expires, the overlay link stops working until it is renewed.`
        : `¡Hola! Tu acceso al overlay de OBS de Athena vence el ${fecha}. Para renovar, paga US$3 por mes por PayPal (https://www.paypal.com/paypalme/sofiamenzeldev) y escribe tu nombre de Discord en la nota del pago. Si vence, el enlace del overlay deja de funcionar hasta renovarlo.`;
      await user.send(texto).catch(() => {});
    },
  }).catch((err) => console.error('Error revisando vencimientos:', err.message));
  revisarVencimientos();
  setInterval(revisarVencimientos, 60 * 60 * 1000);
  refreshAll().catch((err) => console.error('Error actualizando overlays:', err.message));
  setInterval(() => refreshAll().catch((err) => console.error('Error actualizando overlays:', err.message)), Number(process.env.OVERLAY_REFRESH_MINUTES || 10) * 60 * 1000);
});

const commands = new Map(require('./commands').map((c) => [c.data.name, c]));

// Cooldown por usuario y comando, para que nadie sature el bot ni las fuentes externas.
// Los comandos que descargan páginas o consultan perfiles esperan más que los livianos.
const HEAVY_COMMANDS = new Set(['parche', 'tienda', 'cambios', 'perfil', 'rangos', 'comparar', 'meta', 'vincular']);
const cooldowns = new Map();

function cooldownLeft(userId, commandName) {
  const waitMs = HEAVY_COMMANDS.has(commandName) ? 5000 : 2000;
  const key = `${userId}:${commandName}`;
  const now = Date.now();
  const last = cooldowns.get(key) || 0;
  if (now - last < waitMs) return Math.ceil((waitMs - (now - last)) / 1000);
  cooldowns.set(key, now);
  if (cooldowns.size > 5000) {
    for (const [k, time] of cooldowns) if (now - time > 60000) cooldowns.delete(k);
  }
  return 0;
}


// --- Botones de bienvenida: Configurar (admin) y Overlay para OBS ---

function panelConfig(lang) {
  const t = tx(lang);
  return {
    content: t.panelTitle,
    ephemeral: true,
    components: [
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('athena_panel_idioma')
          .setPlaceholder(t.panelLangPlaceholder)
          .addOptions(
            { label: 'Español', value: 'es' },
            { label: 'English', value: 'en' }
          )
      ),
      new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder()
          .setCustomId('athena_panel_canal')
          .setPlaceholder(t.panelChannelPlaceholder)
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      ),
    ],
  };
}


// Idioma de quien toca el botón, según su Discord: inglés o español;
// cualquier otro idioma usa el idioma configurado del servidor.
// Independiente del idioma de avisos elegido en el panel.
function langPersona(interaction) {
  const locale = String(interaction.locale || '').toLowerCase();
  if (locale.startsWith('en')) return 'en';
  if (locale.startsWith('es')) return 'es';
  return getLang(interaction.guildId);
}

async function manejarBotones(interaction) {
  const lang = langPersona(interaction);
  const t = tx(lang);
  const esAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);

  if (interaction.customId === 'athena_configurar') {
    if (!esAdmin) {
      await interaction.reply({ content: t.panelNoAdmin, ephemeral: true });
      return true;
    }
    await interaction.reply(panelConfig(lang));
    return true;
  }

  if (interaction.customId === 'athena_panel_idioma') {
    if (!esAdmin) {
      await interaction.reply({ content: t.panelNoAdmin, ephemeral: true });
      return true;
    }
    const nuevo = interaction.values[0];
    setLang(interaction.guildId, nuevo);
    await interaction.update({ ...panelConfig(lang), ephemeral: undefined });
    return true;
  }

  if (interaction.customId === 'athena_panel_canal') {
    if (!esAdmin) {
      await interaction.reply({ content: t.panelNoAdmin, ephemeral: true });
      return true;
    }
    const canalId = interaction.values[0];
    setGuildConfig(interaction.guildId, {
      channelId: canalId,
      categories: { parches: true, tienda: true, noticias: true },
    });
    await interaction.update({ content: t.panelDone(`<#${canalId}>`), components: [] });
    return true;
  }

  if (interaction.customId === 'athena_overlay') {
    // Primero explica qué es, con imagen de ejemplo; el pedido va en otro botón.
    const imagen = new AttachmentBuilder(path.join(__dirname, '..', 'assets', 'overlay-ejemplo.png'));
    const imagenTemporada = new AttachmentBuilder(path.join(__dirname, '..', 'assets', 'overlay-ejemplo-temporada.png'));
    await interaction.reply({
      content: t.overlayInfo,
      files: [imagen, imagenTemporada],
      ephemeral: true,
      components: [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('athena_overlay_pedir').setLabel(t.btnOverlayAsk).setStyle(ButtonStyle.Primary)
        ),
      ],
    });
    return true;
  }

  if (interaction.customId === 'athena_overlay_pedir') {
    // El pedido queda registrado en el panel de la dueña, sin DM.
    const { addRequest } = require('./overlay');
    const result = addRequest({
      userId: interaction.user.id,
      tag: interaction.user.tag,
      guildName: interaction.guild?.name || '',
      guildId: interaction.guildId,
    });
    await interaction.reply({
      content: result.ok ? t.overlaySent : t.overlayWait,
      ephemeral: true,
    });
    return true;
  }

  return false;
}

client.on(Events.InteractionCreate, async (interaction) => {
  // Botones y menús de la bienvenida (persistentes por customId)
  if (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isChannelSelectMenu()) {
    try {
      if (await manejarBotones(interaction)) return;
    } catch (err) {
      console.error('Error en botones de bienvenida:', err.message);
    }
    return;
  }

  // Autocompletado de nombres (héroes, mapas)
  if (interaction.isAutocomplete()) {
    try {
      await commands.get(interaction.commandName)?.autocomplete?.(interaction);
    } catch (err) {
      console.error(`Error en autocompletado de /${interaction.commandName}:`, err.message);
      await interaction.respond([]).catch(() => {});
    }
    return;
  }

  if (!interaction.isChatInputCommand()) return;

  const wait = cooldownLeft(interaction.user.id, interaction.commandName);
  if (wait > 0) {
    await interaction.reply({
      content: tx(getLang(interaction.guildId)).cooldown(wait),
      ephemeral: true,
    });
    return;
  }

  // Comandos de consulta (/heroe, /mapa, /modo, /random)
  const command = commands.get(interaction.commandName);
  if (command) {
    try {
      await command.execute(interaction);
    } catch (err) {
      console.error(`Error en /${interaction.commandName}:`, err.message);
      const msg = tx(getLang(interaction.guildId)).genericError;
      if (interaction.deferred || interaction.replied) await interaction.editReply(msg).catch(() => {});
      else await interaction.reply({ content: msg, ephemeral: true }).catch(() => {});
    }
    return;
  }

  if (interaction.commandName === 'parche') {
    await interaction.deferReply();
    const lang = getLang(interaction.guildId);
    try {
      const [latest] = await fetchPatches(lang);
      if (!latest) {
        await interaction.editReply(tx(lang).patchNone(patchNotesUrl(lang)));
        return;
      }
      await interaction.editReply(await patchPayload(latest, lang));
    } catch (err) {
      console.error('Error en /parche:', err.message);
      await interaction.editReply(tx(lang).patchError);
    }
  }

  if (interaction.commandName === 'tienda') {
    await interaction.deferReply();
    const lang = getLang(interaction.guildId);
    try {
      const sections = await fetchShop();
      if (sections.length === 0) throw new Error('No se encontraron secciones');

      const wanted = interaction.options.getString('seccion') || 'Overwatch Shop';
      const section = sections.find((s) => s.title === wanted) || sections[0];

      let page = 0;
      const message = await interaction.editReply(shopPage(section, page, lang));

      // Los botones funcionan 5 minutos y solo para quien usó el comando
      const collector = message.createMessageComponentCollector({
        componentType: ComponentType.Button,
        time: 5 * 60 * 1000,
        filter: (i) => i.user.id === interaction.user.id,
      });

      collector.on('collect', async (i) => {
        page += i.customId === 'shop_next' ? 1 : -1;
        await i.update(shopPage(section, page, lang));
      });

      collector.on('end', () => {
        interaction.editReply({ components: [] }).catch(() => {});
      });
    } catch (err) {
      console.error('Error en /tienda:', err.message);
      await interaction.editReply(tx(lang).shopError(OFFICIAL_SHOP_URL));
    }
  }
});

client.login(DISCORD_TOKEN);
