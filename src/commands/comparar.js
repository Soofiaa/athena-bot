const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { resolvePlayer, getPlayerSummary, getPlayerStats, getHeroes } = require('../api');
const { divisionName, tx } = require('../locale');
const { getLang, getLinkedPlayer } = require('../state');
const { playerErrorMessage, num, hours } = require('./perfil');

const DIVISION_ORDER = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'master', 'grandmaster', 'champion'];

// Mejor rango competitivo (PC) entre los roles, como texto y como puntaje comparable
function bestRank(summary, lang) {
  const pc = summary.competitive?.pc;
  if (!pc) return { text: tx(lang).unranked, score: -1 };
  let best = null;
  for (const key of ['tank', 'damage', 'support', 'open']) {
    const r = pc[key];
    if (!r) continue;
    const score = DIVISION_ORDER.indexOf(r.division) * 10 + (6 - (r.tier || 5));
    if (!best || score > best.score) best = { text: `${divisionName(r.division, lang)} ${r.tier}`, score };
  }
  return best || { text: tx(lang).unranked, score: -1 };
}

async function playerSide(player, lang, heroInfo) {
  const summary = await getPlayerSummary(player.id);
  let stats = null;
  try {
    stats = await getPlayerStats(player.id, 'competitive');
  } catch (err) {
    if (err.status !== 404) throw err;
  }
  const g = stats?.general;
  const top = Object.entries(stats?.heroes || {})
    .filter(([, s]) => s.time_played > 0)
    .sort((a, b) => b[1].time_played - a[1].time_played)[0];
  return {
    label: summary.username || player.label,
    rank: bestRank(summary, lang),
    games: g?.games_played || 0,
    winrate: g?.winrate ?? null,
    kda: g?.kda ?? null,
    time: g?.time_played || 0,
    topHero: top ? heroInfo[top[0]]?.name || top[0] : null,
  };
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('comparar')
    .setDescription('Compara dos jugadores: rango, victorias, KDA y héroe más usado')
    .addStringOption((o) =>
      o.setName('jugador').setDescription('BattleTag del jugador a comparar, por ejemplo Nombre#1234').setRequired(true)
    )
    .addStringOption((o) =>
      o.setName('contra').setDescription('BattleTag del otro jugador (por defecto, tu BattleTag vinculado)')
    ),

  async execute(interaction) {
    await interaction.deferReply();
    const lang = getLang(interaction.guildId);
    const t = tx(lang);

    try {
      const a = await resolvePlayer(interaction.options.getString('jugador'));
      const contraInput = interaction.options.getString('contra');
      const linked = getLinkedPlayer(interaction.user.id);
      if (!contraInput && !linked) {
        await interaction.editReply(t.compareNeed);
        return;
      }
      const b = contraInput ? await resolvePlayer(contraInput) : linked;

      const heroes = await getHeroes(lang).catch(() => []);
      const heroInfo = Object.fromEntries(heroes.map((h) => [h.key, h]));
      const [sideA, sideB] = await Promise.all([playerSide(a, lang, heroInfo), playerSide(b, lang, heroInfo)]);

      const row = (label, va, vb) => `**${label}:** ${va} — ${vb}`;
      const pct = (v) => (v === null ? '—' : `${num(v, 1, lang)} %`);
      const embed = new EmbedBuilder()
        .setTitle(t.compareTitle(sideA.label, sideB.label))
        .setColor(0xf99e1a)
        .setDescription(
          [
            row(lang === 'en' ? 'Best rank (PC)' : 'Mejor rango (PC)', sideA.rank.text, sideB.rank.text),
            row(t.games, num(sideA.games, 0, lang), num(sideB.games, 0, lang)),
            row(t.winrate, pct(sideA.winrate), pct(sideB.winrate)),
            row('KDA', sideA.kda === null ? '—' : num(sideA.kda, 2, lang), sideB.kda === null ? '—' : num(sideB.kda, 2, lang)),
            row(t.playtime, hours(sideA.time, lang), hours(sideB.time, lang)),
            row(lang === 'en' ? 'Most played hero' : 'Héroe más usado', sideA.topHero || '—', sideB.topHero || '—'),
          ].join('\n')
        )
        .setFooter({ text: `${t.modeCompetitive} • ${t.sourceOverFast}` });

      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      const msg = playerErrorMessage(err, lang);
      if (!msg) throw err;
      await interaction.editReply(msg);
    }
  },
};
