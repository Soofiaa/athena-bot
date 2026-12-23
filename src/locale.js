// Traducciones: la API devuelve en español los héroes, pero no los mapas ni los modos de juego.
// Idiomas: 'es' (por defecto) y 'en'. Cada función acepta un idioma opcional.

const ROLES = { tank: 'Tanque', damage: 'Daño', support: 'Apoyo' };
const ROLES_EN = { tank: 'Tank', damage: 'Damage', support: 'Support' };

const ROLE_COLORS = { tank: 0x4a90e2, damage: 0xe2574c, support: 0x5cb85c };

const SUBROLES = {
  initiator: 'Iniciador',
  bruiser: 'Bruiser',
  stalwart: 'Resistente',
  flanker: 'Flanqueador',
  recon: 'Reconocimiento',
  sharpshooter: 'Tirador',
  specialist: 'Especialista',
  tactician: 'Táctico',
  medic: 'Médico',
  survivor: 'Superviviente',
};
const SUBROLES_EN = {
  initiator: 'Initiator',
  bruiser: 'Bruiser',
  stalwart: 'Stalwart',
  flanker: 'Flanker',
  recon: 'Recon',
  sharpshooter: 'Sharpshooter',
  specialist: 'Specialist',
  tactician: 'Tactician',
  medic: 'Medic',
  survivor: 'Survivor',
};

const MODES = {
  assault: {
    name: 'Asalto',
    description:
      'El equipo atacante debe capturar dos puntos sucesivos y el defensor intenta impedirlo. Modo inactivo de Overwatch 1, también llamado 2CP.',
  },
  'capture-the-flag': {
    name: 'Captura la bandera',
    description: 'Cada equipo intenta robar la bandera rival y llevarla a su propia base.',
  },
  clash: {
    name: 'Enfrentamiento',
    description:
      'Los equipos luchan por controlar una serie de puntos alineados; gana quien captura el punto de base del rival.',
  },
  control: {
    name: 'Control',
    description:
      'Los equipos compiten por capturar un único punto y mantenerlo para acumular progreso. Se juega al mejor de tres rondas.',
  },
  deathmatch: {
    name: 'Combate a muerte',
    description: 'Todos contra todos: gana quien consiga más eliminaciones.',
  },
  elimination: {
    name: 'Eliminación',
    description: 'Rondas sin reaparición: gana el equipo que elimina a todos los rivales.',
  },
  escort: {
    name: 'Escolta',
    description: 'El equipo atacante escolta una carga hasta su destino y el defensor intenta detenerla.',
  },
  flashpoint: {
    name: 'Punto crítico',
    description:
      'Los equipos se disputan puntos de captura repartidos por el mapa, de uno en uno. Gana el primero en capturar tres.',
  },
  hybrid: {
    name: 'Híbrido',
    description: 'El equipo atacante captura primero un punto y después escolta una carga.',
  },
  'payload-race': {
    name: 'Carrera de carga',
    description: 'Cada equipo escolta su propia carga; gana quien llega más lejos.',
  },
  'practice-range': {
    name: 'Campo de tiro',
    description: 'Zona para practicar héroes y habilidades contra bots.',
  },
  push: {
    name: 'Empuje',
    description: 'Los equipos pelean por controlar un robot y empujarlo hacia la base enemiga.',
  },
  'team-deathmatch': {
    name: 'Combate a muerte por equipos',
    description: 'Dos equipos compiten por conseguir más eliminaciones.',
  },
  workshop: {
    name: 'Taller',
    description: 'Modos personalizados creados por la comunidad con el editor del taller.',
  },
};
const MODES_EN = {
  assault: {
    name: 'Assault',
    description:
      'The attacking team must capture two successive points while the defenders try to stop them. Inactive Overwatch 1 mode, also known as 2CP.',
  },
  'capture-the-flag': {
    name: 'Capture the Flag',
    description: "Each team tries to steal the rival's flag and bring it back to their own base.",
  },
  clash: {
    name: 'Clash',
    description:
      "Teams fight to control a series of aligned points; the team that captures the rival's base point wins.",
  },
  control: {
    name: 'Control',
    description:
      'Teams compete to capture a single point and hold it to build progress. Best of three rounds.',
  },
  deathmatch: {
    name: 'Deathmatch',
    description: 'Free-for-all: the player with the most eliminations wins.',
  },
  elimination: {
    name: 'Elimination',
    description: 'No respawn rounds: the team that eliminates all rivals wins.',
  },
  escort: {
    name: 'Escort',
    description: 'The attacking team escorts a payload to its destination while the defenders try to stop it.',
  },
  flashpoint: {
    name: 'Flashpoint',
    description:
      'Teams fight over capture points spread across the map, one at a time. The first to capture three wins.',
  },
  hybrid: {
    name: 'Hybrid',
    description: 'The attacking team captures a point first and then escorts a payload.',
  },
  'payload-race': {
    name: 'Payload Race',
    description: 'Each team escorts its own payload; the one that gets furthest wins.',
  },
  'practice-range': {
    name: 'Practice Range',
    description: 'An area to practice heroes and abilities against bots.',
  },
  push: {
    name: 'Push',
    description: 'Teams fight to control a robot and push it towards the enemy base.',
  },
  'team-deathmatch': {
    name: 'Team Deathmatch',
    description: 'Two teams compete to get the most eliminations.',
  },
  workshop: {
    name: 'Workshop',
    description: 'Custom modes created by the community with the Workshop editor.',
  },
};

const DIVISIONS = {
  bronze: 'Bronce',
  silver: 'Plata',
  gold: 'Oro',
  platinum: 'Platino',
  diamond: 'Diamante',
  emerald: 'Esmeralda',
  master: 'Maestro',
  grandmaster: 'Gran Maestro',
  champion: 'Campeón',
};
const DIVISIONS_EN = {
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
  platinum: 'Platinum',
  diamond: 'Diamond',
  emerald: 'Emerald',
  master: 'Master',
  grandmaster: 'Grandmaster',
  champion: 'Champion',
};

const TABLES = {
  es: { roles: ROLES, subroles: SUBROLES, modes: MODES, divisions: DIVISIONS },
  en: { roles: ROLES_EN, subroles: SUBROLES_EN, modes: MODES_EN, divisions: DIVISIONS_EN },
};
const tables = (lang) => TABLES[lang] || TABLES.es;

const divisionName = (key, lang = 'es') =>
  tables(lang).divisions[key] || (key ? key[0].toUpperCase() + key.slice(1) : '—');
const modeName = (key, lang = 'es') => tables(lang).modes[key]?.name || key;
const modeInfo = (key, lang = 'es') => tables(lang).modes[key];
const roleName = (key, lang = 'es') => tables(lang).roles[key] || key;
const subroleName = (key, lang = 'es') => tables(lang).subroles[key] || key;

// Textos propios del bot (no vienen de la API). Cada clave tiene su versión en cada idioma.
const TEXT = {
  es: {
    apiDown: '⚠️ La API de datos de Overwatch (OverFast) no responde. Los comandos de héroes, perfiles y estadísticas pueden fallar hasta que vuelva.',
    apiUp: '✅ La API de datos de Overwatch vuelve a responder.',
    genericError: 'No pude obtener los datos ahora mismo. Intenta de nuevo en un momento.',
    sourceOverFast: 'Fuente: OverFast API',
    sourceBlizzard: 'Fuente: Blizzard',
    sourceItemShop: 'Fuente: itemshop.gg',
    page: (p, n) => `Página ${p}/${n}`,
    prev: '◀ Anterior',
    next: 'Siguiente ▶',
    inStore: 'En tienda',
    weeklyShop: 'Tienda semanal',
    season: 'Temporada',
    shopNews: (n) => `🛒 **¡Novedades en la tienda de Overwatch!** (${n} artículo${n === 1 ? '' : 's'} nuevo${n === 1 ? '' : 's'})`,
    shopMore: (n) => `…y ${n} más. Usa \`/tienda\` para verlos todos.`,
    shopNewsPacks: (packs, items) => `🛒 **¡Novedades en la tienda de Overwatch!** (${packs} pack${packs === 1 ? '' : 's'} nuevo${packs === 1 ? '' : 's'}, ${items} artículo${items === 1 ? '' : 's'})`,
    shopMorePacks: (n) => `…y ${n} pack${n === 1 ? '' : 's'} más. Usa \`/tienda\` para verlos todos.`,
    shopIncludes: (heroes) => `Incluye aspectos de ${heroes}.`,
    shopSkinsSeparate: (price) => `Aspectos también por separado: ${price} c/u`,
    shopAlsoBundle: (name, price) => `También: ${name} — ${price}`,
    shopError: (url) => `No pude leer la tienda ahora mismo. Puedes verla aquí: ${url}`,
    seasonDesc: '🎮 Nueva temporada o evento de Overwatch. Pulsa el título para leer la noticia.',
    patchNone: (url) => `No encontré notas de parche. Revisa: ${url}`,
    patchError: 'No pude obtener las notas ahora mismo. Intenta más tarde.',
    patchUntranslated: 'ℹ️ Blizzard aún no publica la traducción de este parche; por eso va en inglés.',
    patchSummaryHeroes: (n) => `Resumen · ${n} héroe${n === 1 ? '' : 's'} con cambios`,
    patchMoreHeroes: (n) => `… y ${n} héroe${n === 1 ? '' : 's'} más en la página oficial.`,
    patchFullButton: 'Ver parche completo ↗',
    heroNotFound: 'No encontré ese héroe. Empieza a escribir el nombre y elige una de las sugerencias.',
    heroRole: 'Rol',
    heroHp: 'Vida',
    heroOrigin: 'Origen',
    years: (n) => `${n} años`,
    heroStory: 'Historia',
    heroFooter: 'Fuente: OverFast API • Las cifras de daño exactas no están disponibles',
    hpLabels: { health: 'vida', armor: 'armadura', shields: 'escudos' },
    mapNotFound: 'No encontré ese mapa. Empieza a escribir el nombre y elige una de las sugerencias.',
    mapLocation: 'Ubicación',
    modes: 'Modos',
    mapsCount: (n) => `Mapas (${n})`,
    noMaps: 'Ningún mapa registrado.',
    rerollHero: '🎲 Otro héroe',
    compTitle: 'Composición sugerida',
    compFooter: 'Es una sugerencia por reglas, no un análisis estadístico',
    compMapFooter: (map, modes) => `Mapa: ${map} • Modos: ${modes} • Es una sugerencia, no un análisis estadístico`,
    compNotFound: 'No encontré ese mapa. Elige una de las sugerencias o déjalo vacío.',
    rerollComp: '🎲 Otra composición',
    triviaTitle: '🧠 Trivia de Overwatch',
    qRole: (name) => `¿A qué rol pertenece **${name}**?`,
    qSubrole: (name) => `¿Cuál es el subrol de **${name}**?`,
    qHp: (name) => `¿Cuánta vida total tiene **${name}** (vida + armadura + escudos)?`,
    qAge: (name) => `¿Cuántos años tiene **${name}**?`,
    correct: '✅ ¡Correcto!',
    wrong: '❌ Incorrecto',
    answerWas: (letter, text) => `La respuesta era **${letter}. ${text}**.`,
    nextQuestion: 'Siguiente pregunta ▶',
    playerNotFound:
      'No encontré ese perfil. Escribe el BattleTag completo (por ejemplo `Nombre#1234`) y comprueba que el perfil esté en **público** en Overwatch (Opciones > Social > Visibilidad del perfil).',
    playerAmbiguous: 'Hay varios jugadores con ese nombre. Escribe el BattleTag completo, por ejemplo `Nombre#1234`.',
    unranked: 'Sin rango',
    open: 'Abierta',
    seasonLabel: (n) => `Temporada ${n}`,
    title: 'Título',
    endorsement: 'Reconocimiento: nivel',
    statsTitle: (mode) => `Estadísticas (${mode})`,
    modeCompetitive: 'competitivo',
    modeQuickplay: 'partida rápida',
    games: 'Partidas',
    won: 'ganadas',
    wins: 'victorias',
    winrate: 'Victorias',
    playtime: 'Tiempo jugado',
    noGames: 'Sin partidas registradas en este modo.',
    topByRole: 'Héroe más usado por rol',
    topHeroes: 'Héroes más usados',
    noRanks: 'Este jugador no tiene rangos competitivos visibles.',
    rankPc: 'PC',
    rankConsole: 'Consola',
    metaNoData: 'No hay datos para esa combinación.',
    metaError: 'No pude obtener las estadísticas ahora mismo. Intenta más tarde.',
    metaAllRoles: 'Todos los roles',
    metaFooter: (mode, role) => `${mode} • ${role} • Europa, todos los rangos • Fuente: Blizzard vía OverFast`,
    metaNote: (min) => `Solo se incluyen héroes con al menos ${min} % de elección.`,
    metaSorts: { pickrate: 'Más elegidos', winrate: 'Mayor % de victorias', banrate: 'Más baneados' },
    metaModes: { competitive: 'Competitivo', quickplay: 'Partida rápida' },
    metaPicked: 'elegido',
    metaWins: 'victorias',
    metaBanned: 'baneado',
    helpTitle: '👋 ¡Hola! Soy Athena',
    helpBody:
      'Aviso las novedades de **Overwatch**: cambios del juego, tienda y noticias de temporada. Así no tienen que andar buscando.\n\n' +
      '**Para partir** (una persona administradora, una sola vez):\n' +
      '1. Escribe `/configurar` y elige el canal donde quieres mis avisos.\n' +
      '2. Si quieres cambiar el idioma, usa `/idioma`.\n' +
      'Y listo: llegan **todos** los avisos a ese canal, sin elegir nada más.\n\n' +
      '**Comandos que más se usan:** `/parche` lo último que cambió, `/tienda` lo que hay hoy en la tienda, `/perfil` tus números (primero conecta tu cuenta con `/vincular`).\n' +
      'Manual completo: https://soofiaa.github.io/athena-bot/manual.html',
    welcome:
      '👋 **¡Hola! Soy Athena**\n' +
      'Aviso las novedades de **Overwatch**: cambios del juego, tienda y noticias de temporada.\n\n' +
      '**Comandos para cualquiera:**\n' +
      '• `/parche` — últimos cambios del juego\n' +
      '• `/tienda` — lo que hay hoy\n' +
      '• `/heroe` — datos de un héroe\n' +
      '• `/meta` — héroes más jugados\n' +
      '• `/ayuda` — cómo usar el bot\n\n' +
      'Si administras el servidor, toca **Configurar / Set up** y elige idioma y canal: llegan todos los avisos, sin elegir nada más.\n' +
      '¿Haces stream? Toca **Overlay para OBS / OBS Overlay** y te muestro cómo se ve.\n' +
      'Mi página: https://soofiaa.github.io/athena-bot/\n\n' +
      '**Hi! I am Athena**\n' +
      'I post **Overwatch** news: game changes, shop and season news.\n\n' +
      '**Commands for everyone:**\n' +
      '• `/patch` — latest game changes\n' +
      '• `/shop` — today in the shop\n' +
      '• `/hero` — hero details\n' +
      '• `/meta` — most played heroes\n' +
      '• `/help` — how to use the bot\n\n' +
      'If you run this server, tap **Configurar / Set up** and pick a language and channel: all announcements arrive there.\n' +
      'Streaming? Tap **Overlay para OBS / OBS Overlay** to see how it looks.\n' +
      'My page: https://soofiaa.github.io/athena-bot/',
    langSet: (name) => `✅ Idioma cambiado a **${name}**.`,
    langNoGuild: 'Este comando solo funciona dentro de un servidor.',
    langNoPerm: 'Solo un administrador del servidor puede cambiar el idioma.',
    changesTitle: (hero) => `Cambios de ${hero}`,
    changesNone: (hero) => `No encontré cambios de **${hero}** en los parches recientes.`,
    changesError: 'No pude leer las notas de parche ahora mismo. Intenta más tarde.',
    linkedOk: (label) => `✅ BattleTag vinculado: **${label}**. Ahora \`/perfil\` y \`/rangos\` funcionan sin escribirlo.`,
    linkedRemoved: '✅ BattleTag desvinculado.',
    linkedNone: 'No tienes un BattleTag vinculado. Usa `/vincular` con tu BattleTag o escribe el jugador en el comando.',
    compareTitle: (a, b) => `${a} vs ${b}`,
    compareNeed: 'Escribe el jugador contra quien comparar, o vincula tu BattleTag con `/vincular` y compara contra alguien.',
    configSaved: '✅ Configuración de avisos guardada.',
    configChannel: 'Canal de avisos',
    configRole: 'Rol a mencionar',
    configNone: 'ninguno',
    configCategories: 'Categorías',
    configOn: 'activado',
    configOff: 'desactivado',
    catPatches: 'parches',
    catShop: 'tienda',
    catNews: 'noticias',
    cooldown: (sec) => `⏳ Espera ${sec} segundo${sec === 1 ? '' : 's'} antes de usar ese comando de nuevo.`,
    btnConfig: 'Configurar / Set up',
    btnOverlay: 'Overlay para OBS / OBS Overlay',
    panelNoAdmin: 'Esto lo puede hacer un administrador del servidor. 🙂',
    panelTitle: '**Configura Athena** (una sola vez)\n1. Elige el idioma.\n2. Elige el canal donde quieres los avisos.\nY listo: llegan todos los avisos a ese canal, sin elegir nada más.',
    panelLangPlaceholder: 'Idioma / Language',
    panelChannelPlaceholder: 'Canal de avisos / Announcements channel',
    panelDone: (canal) => `✅ Listo: los avisos llegarán a ${canal}.`,
    overlayInfo: '🎥 **Overlay para OBS**\n\nUna ventanita para tu stream que muestra tu nombre, tu rango y tus últimas 10 partidas (verde = ganada, rojo = perdida). La franja alterna sola cada pocos segundos entre tus últimas 10 partidas y tu registro de la temporada competitiva: cuántas llevas ganadas y perdidas, con tu porcentaje de victorias. En las imágenes se ven las dos vistas.\n\nSe pone en OBS con un enlace, sin instalar nada. Cuando te aprueben: 1) copia el enlace privado que te llega por DM, 2) en OBS ve a Fuentes y aprieta +, 3) elige Navegador, 4) pega el enlace y ajusta el tamaño y la posición a tu gusto. El overlay puede ir en español o inglés: eliges el idioma al activarlo o con `/overlay idioma`. Solo necesitas tu BattleTag vinculado con `/vincular` y tu perfil de Overwatch público.\n\nLas imágenes son un ejemplo: así se vería con tu nombre, tu rango y los héroes que jugaste en cada partida.\n\nOjo: el historial se empieza a armar desde que activas el overlay. Las partidas que jugaste antes no aparecen; la franja se va llenando con cada partida nueva, así que al principio puede verse vacía o con pocas casillas.\n\nCuesta **US$3 al mes** por PayPal. La autorización es manual: la dueña revisa cada pedido. Al pagar por PayPal, escribe tu nombre de Discord en la nota del pago, para poder comprobar tu transferencia y autorizarte.',
    btnOverlayAsk: 'Pedir el overlay',
    overlaySent: '✅ ¡Pedido registrado! Queda guardado y la dueña lo revisa en su panel; la autorización es manual, así que puede demorar un poco. Si te aprueban, el overlay cuesta **US$3 al mes** por PayPal y te llegará el enlace con las instrucciones de pago.',
    overlayWait: 'Ya pediste el overlay hace poco 🙂. Tu pedido sigue en revisión; puedes volver a pedirlo mañana.',
    overlayFail: 'No pude enviar tu pedido en este momento 😔. No es tu culpa: inténtalo de nuevo más tarde.',
  },
  en: {
    apiDown: '⚠️ The Overwatch data API (OverFast) is not responding. Hero, profile and stats commands may fail until it recovers.',
    apiUp: '✅ The Overwatch data API is responding again.',
    genericError: "I couldn't get the data right now. Please try again in a moment.",
    sourceOverFast: 'Source: OverFast API',
    sourceBlizzard: 'Source: Blizzard',
    sourceItemShop: 'Source: itemshop.gg',
    page: (p, n) => `Page ${p}/${n}`,
    prev: '◀ Previous',
    next: 'Next ▶',
    inStore: 'In store',
    weeklyShop: 'Weekly shop',
    season: 'Season',
    shopNews: (n) => `🛒 **New Overwatch shop items!** (${n} new item${n === 1 ? '' : 's'})`,
    shopMore: (n) => `…and ${n} more. Use \`/shop\` to see them all.`,
    shopNewsPacks: (packs, items) => `🛒 **New Overwatch shop items!** (${packs} new pack${packs === 1 ? '' : 's'}, ${items} item${items === 1 ? '' : 's'})`,
    shopMorePacks: (n) => `…and ${n} more pack${n === 1 ? '' : 's'}. Use \`/shop\` to see them all.`,
    shopIncludes: (heroes) => `Includes skins for ${heroes}.`,
    shopSkinsSeparate: (price) => `Skins also sold separately: ${price} each`,
    shopAlsoBundle: (name, price) => `Also: ${name} — ${price}`,
    shopError: (url) => `I couldn't read the shop right now. You can see it here: ${url}`,
    seasonDesc: '🎮 New Overwatch season or event. Click the title to read the news.',
    patchNone: (url) => `I couldn't find any patch notes. Check: ${url}`,
    patchError: "I couldn't get the patch notes right now. Try again later.",
    patchUntranslated: "ℹ️ Blizzard hasn't published the translation of this patch yet, so it's shown in English.",
    patchSummaryHeroes: (n) => `Summary · ${n} hero${n === 1 ? '' : 'es'} changed`,
    patchMoreHeroes: (n) => `… and ${n} more hero${n === 1 ? '' : 'es'} on the official page.`,
    patchFullButton: 'Read full patch notes ↗',
    heroNotFound: "I couldn't find that hero. Start typing the name and pick one of the suggestions.",
    heroRole: 'Role',
    heroHp: 'HP',
    heroOrigin: 'Origin',
    years: (n) => `${n} years old`,
    heroStory: 'Story',
    heroFooter: 'Source: OverFast API • Exact damage figures are not available',
    hpLabels: { health: 'health', armor: 'armor', shields: 'shields' },
    mapNotFound: "I couldn't find that map. Start typing the name and pick one of the suggestions.",
    mapLocation: 'Location',
    modes: 'Modes',
    mapsCount: (n) => `Maps (${n})`,
    noMaps: 'No maps listed.',
    rerollHero: '🎲 Another hero',
    compTitle: 'Suggested composition',
    compFooter: 'This is a rule-based suggestion, not a statistical analysis',
    compMapFooter: (map, modes) => `Map: ${map} • Modes: ${modes} • This is a suggestion, not a statistical analysis`,
    compNotFound: "I couldn't find that map. Pick one of the suggestions or leave it empty.",
    rerollComp: '🎲 Another composition',
    triviaTitle: '🧠 Overwatch Trivia',
    qRole: (name) => `What role does **${name}** belong to?`,
    qSubrole: (name) => `What is the subrole of **${name}**?`,
    qHp: (name) => `What is **${name}**'s total HP (health + armor + shields)?`,
    qAge: (name) => `How old is **${name}**?`,
    correct: '✅ Correct!',
    wrong: '❌ Wrong',
    answerWas: (letter, text) => `The answer was **${letter}. ${text}**.`,
    nextQuestion: 'Next question ▶',
    playerNotFound:
      'I couldn\'t find that profile. Enter the full BattleTag (for example `Name#1234`) and check that the profile is **public** in Overwatch (Options > Social > Profile visibility).',
    playerAmbiguous: 'Several players have that name. Enter the full BattleTag, for example `Name#1234`.',
    unranked: 'Unranked',
    open: 'Open',
    seasonLabel: (n) => `Season ${n}`,
    title: 'Title',
    endorsement: 'Endorsement: level',
    statsTitle: (mode) => `Stats (${mode})`,
    modeCompetitive: 'competitive',
    modeQuickplay: 'quick play',
    games: 'Games',
    won: 'won',
    wins: 'wins',
    winrate: 'Win rate',
    playtime: 'Playtime',
    noGames: 'No games recorded in this mode.',
    topByRole: 'Most played hero by role',
    topHeroes: 'Most played heroes',
    noRanks: 'This player has no visible competitive ranks.',
    rankPc: 'PC',
    rankConsole: 'Console',
    metaNoData: 'No data for that combination.',
    metaError: "I couldn't get the stats right now. Try again later.",
    metaAllRoles: 'All roles',
    metaFooter: (mode, role) => `${mode} • ${role} • Europe, all ranks • Source: Blizzard via OverFast`,
    metaNote: (min) => `Only heroes with at least ${min} % pick rate are included.`,
    metaSorts: { pickrate: 'Most picked', winrate: 'Highest win rate', banrate: 'Most banned' },
    metaModes: { competitive: 'Competitive', quickplay: 'Quick Play' },
    metaPicked: 'picked',
    metaWins: 'wins',
    metaBanned: 'banned',
    helpTitle: '👋 Hi! I am Athena',
    helpBody:
      'I post **Overwatch** news: game changes, shop and season news, so you do not have to go looking.\n\n' +
      '**To start** (an administrator, just once):\n' +
      '1. Type `/configurar` and pick the channel for my announcements.\n' +
      '2. To change the language, use `/idioma`.\n' +
      'Done: **all** announcements arrive in that channel, nothing else to pick.\n\n' +
      '**Most used commands:** `/parche` the latest changes, `/tienda` what is in the shop today, `/perfil` your numbers (connect your account first with `/vincular`).\n' +
      'Full manual: https://soofiaa.github.io/athena-bot/manual.html',
    welcome:
      '👋 **¡Hola! Soy Athena**\n' +
      'Aviso las novedades de **Overwatch**: cambios del juego, tienda y noticias de temporada.\n\n' +
      '**Comandos para cualquiera:**\n' +
      '• `/parche` — últimos cambios del juego\n' +
      '• `/tienda` — lo que hay hoy\n' +
      '• `/heroe` — datos de un héroe\n' +
      '• `/meta` — héroes más jugados\n' +
      '• `/ayuda` — cómo usar el bot\n\n' +
      'Si administras el servidor, toca **Configurar / Set up** y elige idioma y canal: llegan todos los avisos, sin elegir nada más.\n' +
      '¿Haces stream? Toca **Overlay para OBS / OBS Overlay** y te muestro cómo se ve.\n' +
      'Mi página: https://soofiaa.github.io/athena-bot/\n\n' +
      '**Hi! I am Athena**\n' +
      'I post **Overwatch** news: game changes, shop and season news.\n\n' +
      '**Commands for everyone:**\n' +
      '• `/patch` — latest game changes\n' +
      '• `/shop` — today in the shop\n' +
      '• `/hero` — hero details\n' +
      '• `/meta` — most played heroes\n' +
      '• `/help` — how to use the bot\n\n' +
      'If you run this server, tap **Configurar / Set up** and pick a language and channel: all announcements arrive there.\n' +
      'Streaming? Tap **Overlay para OBS / OBS Overlay** to see how it looks.\n' +
      'My page: https://soofiaa.github.io/athena-bot/',
    langSet: (name) => `✅ Language changed to **${name}**.`,
    langNoGuild: 'This command only works inside a server.',
    langNoPerm: 'Only a server administrator can change the language.',
    changesTitle: (hero) => `${hero} changes`,
    changesNone: (hero) => `I couldn't find changes for **${hero}** in recent patches.`,
    changesError: "I couldn't read the patch notes right now. Try again later.",
    linkedOk: (label) => `✅ BattleTag linked: **${label}**. Now \`/perfil\` and \`/rangos\` work without typing it.`,
    linkedRemoved: '✅ BattleTag unlinked.',
    linkedNone: "You don't have a linked BattleTag. Use `/vincular` with your BattleTag or type the player in the command.",
    compareTitle: (a, b) => `${a} vs ${b}`,
    compareNeed: 'Type the player to compare against, or link your BattleTag with `/vincular` and compare against someone.',
    configSaved: '✅ Announcement settings saved.',
    configChannel: 'Announcement channel',
    configRole: 'Role to mention',
    configNone: 'none',
    configCategories: 'Categories',
    configOn: 'on',
    configOff: 'off',
    catPatches: 'patches',
    catShop: 'shop',
    catNews: 'news',
    cooldown: (sec) => `⏳ Wait ${sec} second${sec === 1 ? '' : 's'} before using that command again.`,
    btnConfig: 'Configurar / Set up',
    btnOverlay: 'Overlay para OBS / OBS Overlay',
    panelNoAdmin: 'Only a server administrator can do this. 🙂',
    panelTitle: '**Set up Athena** (just once)\n1. Pick the language.\n2. Pick the channel for announcements.\nDone: all announcements arrive there, nothing else to pick.',
    panelLangPlaceholder: 'Idioma / Language',
    panelChannelPlaceholder: 'Canal de avisos / Announcements channel',
    panelDone: (canal) => `✅ Done: announcements will arrive in ${canal}.`,
    overlayInfo: '🎥 **OBS Overlay**\n\nA little window for your stream showing your name, your rank and your last 10 matches (green = win, red = loss). The strip switches on its own every few seconds between your last 10 matches and your competitive season record: how many you have won and lost, with your win percentage. Both views are shown in the images.\n\nYou add it to OBS with a link, nothing to install. Once approved: 1) copy the private link sent to you by DM, 2) in OBS go to Sources and click +, 3) choose Browser, 4) paste the link and adjust the size and position however you like. The overlay can be in English or Spanish: pick the language when you activate it or with `/overlay idioma`. You just need your BattleTag linked with `/vincular` and a public Overwatch profile.\n\nThe images are an example: that is how it would look with your name, your rank and the heroes you played in each match.\n\nHeads up: your history starts building from the moment you activate the overlay. Matches you played before will not show up; the strip fills in with every new match, so at first it may look empty or have just a few boxes.\n\nIt costs **US$3 a month**, via PayPal. Approval is manual: the owner reviews every request. When you pay via PayPal, write your Discord name in the payment note so your transfer can be verified and approved.',
    btnOverlayAsk: 'Ask for the overlay',
    overlaySent: '✅ Request registered! It is saved and the owner reviews it in her panel; approval is manual, so it may take a little while. If approved, the overlay costs **US$3 a month**, via PayPal and you will get the link with payment instructions.',
    overlayWait: 'You already asked for the overlay recently 🙂. Your request is still being reviewed; you can ask again tomorrow.',
    overlayFail: 'I could not send your request right now 😔. It is not your fault: please try again later.',
  },
};

// Textos del bot en un idioma; si falta una clave, usa español.
const tx = (lang) => ({ ...TEXT.es, ...(TEXT[lang] || {}) });

// Traducción de números según el idioma (1.234,5 frente a 1,234.5)
const numberLocale = (lang) => (lang === 'en' ? 'en-US' : 'es-ES');

module.exports = {
  LANGS: Object.keys(TEXT),
  ROLES,
  ROLE_COLORS,
  SUBROLES,
  MODES,
  modeName,
  modeInfo,
  roleName,
  subroleName,
  divisionName,
  tx,
  numberLocale,
};
