const { SlashCommandBuilder } = require('discord.js');
const { resolvePlayer, getPlayerSummary } = require('../api');
const { tx } = require('../locale');
const { getLang, setLinkedPlayer } = require('../state');
const { playerErrorMessage } = require('./perfil');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('vincular')
    .setDescription('Vincula tu BattleTag para usar /perfil y /rangos sin escribirlo')
    .addStringOption((o) =>
      o.setName('jugador').setDescription('Tu BattleTag, por ejemplo Nombre#1234')
    )
    .addBooleanOption((o) =>
      o.setName('quitar').setDescription('Desvincula tu BattleTag actual')
    ),

  async execute(interaction) {
    const lang = getLang(interaction.guildId);
    const t = tx(lang);

    if (interaction.options.getBoolean('quitar')) {
      setLinkedPlayer(interaction.user.id, null);
      await interaction.reply({ content: t.linkedRemoved, ephemeral: true });
      return;
    }

    const input = interaction.options.getString('jugador');
    if (!input) {
      await interaction.reply({ content: t.linkedNone, ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });
    try {
      const player = await resolvePlayer(input);
      // Verifica que el perfil exista y sea público antes de guardarlo
      await getPlayerSummary(player.id);
      setLinkedPlayer(interaction.user.id, player);
      await interaction.editReply(t.linkedOk(player.label));
    } catch (err) {
      const msg = playerErrorMessage(err, lang);
      if (!msg) throw err;
      await interaction.editReply(msg);
    }
  },
};
