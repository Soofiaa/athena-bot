const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getLang } = require('../state');
const { tx } = require('../locale');

// /ayuda: qué hace Athena y cómo partir, en lenguaje simple.
module.exports = {
  data: new SlashCommandBuilder()
    .setName('ayuda')
    .setDescription('Qué hace Athena y cómo partir'),

  async execute(interaction) {
    const t = tx(getLang(interaction.guildId));
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setTitle(t.helpTitle)
          .setDescription(t.helpBody)
          .setColor(0xf99e1a),
      ],
      ephemeral: true,
    });
  },
};
