// Nombres y descripciones en inglés para los comandos slash.
// Discord muestra cada comando en el idioma de la persona: en español
// /parche, en inglés /patch. El nombre interno sigue siendo el español.
const EN = {
  parche: ['patch', 'Show the latest Overwatch patch notes'],
  cambios: ['changes', "A hero's changes in the most recent patch that mentions them"],
  tienda: ['shop', "Show today's Overwatch shop with images"],
  noticias: ['news', 'Season and mid-season news'],
  vincular: ['link', 'Link your BattleTag to use /profile and /ranks without typing it'],
  perfil: ['profile', "A player's profile: ranks, stats and most played heroes"],
  rangos: ['ranks', "A player's competitive ranks in each role"],
  comparar: ['compare', 'Compare your profile with another player'],
  meta: ['meta', 'Most picked, most winning or most banned heroes'],
  mapa: ['map', 'Details about a map'],
  lore: ['lore', "A hero's story"],
  random: ['random', 'Pick a random hero, optionally by role'],
  trivia: ['trivia', 'Overwatch hero trivia question'],
  heroe: ['hero', "A hero's full details"],
  modo: ['mode', 'Explain a game mode and list its maps'],
  comp: ['comp', 'Suggested team composition'],
  idioma: ['language', 'Bot language for the server'],
  configurar: ['settings', 'Alerts channel, language and categories for the server'],
  ayuda: ['help', 'What Athena does and how to start'],
  overlay: ['overlay', 'OBS overlay: rank, season record and last 10 matches'],
  // Subcomandos y opciones frecuentes
  activar: ['activate', 'Activate your OBS overlay'],
  desactivar: ['deactivate', 'Deactivate your OBS overlay'],
  estado: ['status', 'Your overlay status'],
  enlace: ['link', 'Get your private OBS link again'],
  lector: ['reader', 'Optional reader that sets your badge role live, automatically'],
  accion: ['action', 'Download the reader, link it with its code, or turn it off'],
  codigo: ['code', 'Code shown by the reader, for example ABCD-2345'],
  nombre: ['name', 'Name'],
  jugador: ['player', 'BattleTag, for example Name#1234'],
  contra: ['against', "The other player's BattleTag"],
  canal: ['channel', 'Channel for announcements'],
  rol: ['role', 'Role'],
  modo_opcion: ['mode', 'Game mode'],
  orden: ['sort', 'How to sort'],
  seleccion: ['selection', 'Language'],
  seccion: ['section', 'Which section to show'],
  quitar: ['remove', 'Unlink your current BattleTag'],
  parches: ['patches', 'Announce new patches'],
  noticias_opcion: ['news', 'Announce season news and events'],
  tienda_opcion: ['shop', 'Announce shop news'],
};

function localize(node) {
  if (!node || typeof node !== 'object') return node;
  const entry = EN[node.name];
  if (entry) {
    node.name_localizations = { 'en-US': entry[0], 'en-GB': entry[0] };
    if (node.description) {
      node.description_localizations = { 'en-US': entry[1], 'en-GB': entry[1] };
    }
  }
  for (const opt of node.options || []) localize(opt);
  return node;
}

function localizeCommands(commands) {
  return commands.map((c) => localize(JSON.parse(JSON.stringify(c))));
}

module.exports = { localizeCommands, EN };
