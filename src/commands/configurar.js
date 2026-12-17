const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const { tx } = require('../locale');
const { getLang, getGuildConfig, setGuildConfig } = require('../state');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('configurar')
    .setDescription('Configura los avisos automáticos de Athena en este servidor')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addChannelOption((o) =>
      o
        .setName('canal')
        .setDescription('Canal donde llegan los avisos')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    )
    .addRoleOption((o) => o.setName('rol').setDescription('Rol a mencionar en los avisos (opcional)'))
    .addBooleanOption((o) => o.setName('parches').setDescription('Avisar parches nuevos'))
    .addBooleanOption((o) => o.setName('tienda').setDescription('Avisar novedades de la tienda'))
    .addBooleanOption((o) => o.setName('noticias').setDescription('Avisar temporadas y eventos')),

  async execute(interaction) {
    const lang = getLang(interaction.guildId);
    const t = tx(lang);

    if (!interaction.guildId) {
      await interaction.reply({ content: t.langNoGuild, ephemeral: true });
      return;
    }
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: t.langNoPerm, ephemeral: true });
      return;
    }

    const patch = { categories: {} };
    const channel = interaction.options.getChannel('canal');
    if (channel) patch.channelId = channel.id;
    const role = interaction.options.getRole('rol');
    if (role) patch.roleId = role.id;
    for (const key of ['parches', 'tienda', 'noticias']) {
      const value = interaction.options.getBoolean(key);
      if (value !== null) patch.categories[key] = value;
    }

    const cfg = Object.keys(patch.categories).length || patch.channelId || patch.roleId
      ? setGuildConfig(interaction.guildId, patch)
      : getGuildConfig(interaction.guildId);

    const onOff = (v) => (v ? t.configOn : t.configOff);
    const embed = new EmbedBuilder()
      .setDescription(t.configSaved)
      .setColor(0xf99e1a)
      .addFields(
        { name: t.configChannel, value: cfg.channelId ? `<#${cfg.channelId}>` : t.configNone, inline: true },
        { name: t.configRole, value: cfg.roleId ? `<@&${cfg.roleId}>` : t.configNone, inline: true },
        {
          name: t.configCategories,
          value: [
            `${t.catPatches}: ${onOff(cfg.categories.parches)}`,
            `${t.catShop}: ${onOff(cfg.categories.tienda)}`,
            `${t.catNews}: ${onOff(cfg.categories.noticias)}`,
          ].join('\n'),
        }
      );

    await interaction.reply({ embeds: [embed], ephemeral: true });
  },
};
