const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getHeroes, findByName, suggest } = require('../api');
const { fetchHeroChanges } = require('../patches');
const { ROLE_COLORS, tx } = require('../locale');
const { getLang } = require('../state');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('cambios')
    .setDescription('Qué cambió de un héroe en el parche más reciente que lo menciona')
    .addStringOption((o) =>
      o.setName('heroe').setDescription('Nombre del héroe').setRequired(true).setAutocomplete(true)
    ),

  async autocomplete(interaction) {
    const heroes = await getHeroes();
    await interaction.respond(suggest(heroes, interaction.options.getFocused()));
  },

  async execute(interaction) {
    await interaction.deferReply();
    const lang = getLang(interaction.guildId);
    const t = tx(lang);

    const heroes = await getHeroes(lang).catch(() => []);
    const found = findByName(heroes, interaction.options.getString('heroe'));
    const heroName = found?.name || interaction.options.getString('heroe');

    let result;
    try {
      result = await fetchHeroChanges(lang, heroName);
    } catch (err) {
      console.error('Error en /cambios:', err.message);
      await interaction.editReply(t.changesError);
      return;
    }

    if (!result) {
      await interaction.editReply(t.changesNone(heroName));
      return;
    }

    const embed = new EmbedBuilder()
      .setTitle(t.changesTitle(heroName))
      .setURL(result.patch.url)
      .setColor(ROLE_COLORS[found?.role] || 0xf99e1a)
      .setFooter({ text: `${result.patch.date} • ${t.sourceBlizzard}` });
    if (found?.portrait) embed.setThumbnail(found.portrait);

    for (const group of result.groups.slice(0, 6)) {
      embed.addFields({ name: group.section, value: group.lines.join('\n').slice(0, 1024) });
    }

    await interaction.editReply({ embeds: [embed] });
  },
};
