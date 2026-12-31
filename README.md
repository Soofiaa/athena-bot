# Athena — Bot de Discord para Overwatch

![Athena](assets/athena-logo.svg)

Bot público de Discord para Overwatch: avisa parches, tienda y noticias
en el idioma de cada servidor (español latinoamericano o inglés, desde
las fuentes oficiales de Blizzard), y responde consultas de héroes,
mapas, perfiles, rangos y meta. Sin avisos duplicados.

**Bot de comunidad, no afiliado a Blizzard Entertainment.**
*Community bot, not affiliated with Blizzard Entertainment.*

- 🌐 Sitio y manual: https://soofiaa.github.io/athena-bot/
- ➕ Invitar a tu servidor: https://discord.com/oauth2/authorize?client_id=1564012426653868124
- 📖 Manual de uso: https://soofiaa.github.io/athena-bot/manual.html
- 🔒 Privacidad: https://soofiaa.github.io/athena-bot/privacy.html
- 📄 Términos: https://soofiaa.github.io/athena-bot/terms.html

La invitación es solo a servidor (no a usuario) y pide permisos mínimos:
ver canales, enviar mensajes, insertar enlaces y usar comandos de barra
diagonal.

## Avisos automáticos

Cada 30 minutos revisa las fuentes oficiales y anuncia una sola vez por
servidor, en su idioma:

- **Parches**: notas oficiales de Blizzard (es-mx para servidores en
  español, en-us para servidores en inglés).
- **Tienda**: rotación actual con imágenes.
- **Noticias**: temporadas y eventos de mitad de ciclo.

Con `/configurar` cada servidor elige canal de avisos, rol opcional a
mencionar (nunca `@everyone`) y qué categorías recibir.

## Comandos (19)

- `/ayuda`: qué hace Athena y cómo partir.
- `/parche`: última nota de parche oficial, en el idioma del servidor.
- `/cambios`: qué cambió de un héroe en el parche más reciente que lo menciona.
- `/tienda`: tienda actual con imágenes.
- `/heroe`: ficha de un héroe (rol, vida, origen, historia, habilidades y perks).
- `/lore`: historia y datos de un héroe.
- `/mapa` y `/modo`: mapas, ubicación y modos de juego.
- `/random`: héroe al azar, opcionalmente de un rol.
- `/comp`: composición sugerida (1 tanque, 2 daño, 2 apoyo). Es una regla sencilla, no un análisis estadístico.
- `/trivia`: pregunta de opción múltiple generada con datos de los héroes.
- `/meta`: héroes más elegidos, con más victorias o más baneados (competitivo o partida rápida, opcionalmente por rol). Usa cifras de Blizzard para la región Europa y todos los rangos, sin ajustar por rango ni mapa.
- `/vincular`: guarda tu BattleTag para usar `/perfil` y `/rangos` sin escribirlo (`/vincular quitar` lo borra).
- `/perfil` y `/rangos`: perfil público de un jugador (BattleTag, p. ej. `Nombre#1234`), con rangos por rol, estadísticas y héroes más usados.
- `/comparar`: compara dos jugadores (rango, victorias, KDA, héroe más usado).
- `/configurar` (administradores): canal de avisos, rol a mencionar y categorías (parches, tienda, noticias) por servidor.
- `/idioma` (administradores): idioma del bot por servidor (español latino o inglés), incluidos parches y noticias oficiales.
- `/overlay`: widget para OBS con rango, barra de temporada y últimas 10 partidas detectadas o registradas a mano. Es por invitación: la dueña (`OVERLAY_OWNER_ID`) autoriza con `/overlay acceso permitir` y puede quitar el acceso con `/overlay acceso quitar`, lo que borra el overlay y revoca el enlace. Requiere BattleTag vinculado y perfil público; cada enlace lleva un token revocable con `/overlay revocar`. Suma PC y consola, 5v5 y 6v6 por rol, siempre que sean de la temporada actual (la más alta que muestre el perfil); no pregunta plataforma. Reactivarlo con el mismo BattleTag conserva la franja y los totales. Al empezar una temporada, sus primeras partidas entran a la franja aunque lleguen juntas; si los totales bajan sin que cambie la temporada, espera una lectura más y nunca agrega partidas por esa baja.
  - Si un overlay perdió las primeras partidas de su temporada, `node src/recuperar-franja.js "Nombre#1234"` muestra cuáles faltan sin guardar nada y entrega el código para aplicarlo con Athena detenida.

Los datos de héroes, mapas y perfiles vienen de la
[API OverFast](https://overfast-api.tekrop.fr), con caché y límite de
peticiones por persona para que el bot no se caiga.

## Privacidad

Athena **no lee el contenido de los mensajes**: solo procesa
identificadores de canales e interacciones para responder comandos y
enviar los avisos configurados. Guarda la configuración de cada servidor
el BattleTag de quien se vincula y, si activa el overlay, su enlace privado y las partidas detectadas o registradas para ese widget. **Al expulsar el bot de un servidor,
los ajustes de ese servidor se borran de inmediato.** Detalle en la
[política de privacidad](https://soofiaa.github.io/athena-bot/privacy.html).

## Code signing policy

Estamos postulando a la firma gratuita de código abierto de SignPath
para el instalador de Windows de Athena Lector; todavía no está
aceptada, así que por ahora el instalador aún no va firmado. Cuando se
acepte, el editor que muestre Windows pasará a ser SignPath Foundation.
*We are applying for SignPath's free open-source code signing for the
Athena Lector Windows installer; it has not been accepted yet, so for
now the installer is still unsigned. Once accepted, the publisher shown
by Windows will become SignPath Foundation.*

Free code signing provided by SignPath.io, certificate by SignPath Foundation.
Firma de código gratuita provista por SignPath.io, certificado de SignPath Foundation.

- Authors: Sofia Menzel ([@Soofiaa](https://github.com/Soofiaa))
- Reviewers: Sofia Menzel ([@Soofiaa](https://github.com/Soofiaa)) — every change proposed by non-committers is reviewed before merging.
- Approvers: Sofia Menzel ([@Soofiaa](https://github.com/Soofiaa)) — every signing request will be approved manually before a release is signed.

Athena Lector solo mira la franja de tus habilidades en tu pantalla
(abajo a la derecha), en tu propio PC; las capturas se procesan localmente y se
descartan, y solo se envían tu héroe y tu rol a Athena después de que
tú vinculas el lector. Detalle en la
[política de privacidad](https://soofiaa.github.io/athena-bot/privacy.html).
Descarga Athena Lector solo desde el enlace que Athena te manda por
mensaje privado de Discord o desde las releases de este repositorio;
cualquier otra copia no es nuestra. Política completa (ES/EN):
https://soofiaa.github.io/athena-bot/manual.html#code-signing-policy

## Requisitos

- Node.js 18 o superior
- Una aplicación de bot en el [Discord Developer Portal](https://discord.com/developers/applications)

## Configuración

1. Instala las dependencias:
   ```
   npm install
   ```
2. Copia `.env.example` como `.env` y completa los valores:
   - `DISCORD_TOKEN`: en el portal, Bot > Reset Token.
   - `CLIENT_ID`: en el portal, General Information > Application ID.
   - `CHANNEL_ID`: clic derecho en el canal > Copiar ID (activa el modo desarrollador en Ajustes de Discord). Es el canal de avisos por defecto si un servidor no usa `/configurar`.
   - `GUILD_ID` (opcional): ID de tu servidor, para que los comandos aparezcan al instante.
3. Invita el bot a tu servidor con los scopes `bot` y `applications.commands`, y permisos para ver canales, enviar mensajes, insertar enlaces y usar comandos de barra diagonal.
4. Registra los comandos (una sola vez, o cada vez que cambies los comandos):
   ```
   npm run deploy
   ```
5. Inicia el bot:
   ```
   npm start
   ```

Con Docker: `docker compose up -d --build` (incluye healthcheck real:
el contenedor se marca unhealthy si el bot deja de responder a Discord).

## Cómo funciona

- Cada `CHECK_INTERVAL_MINUTES` minutos (30 por defecto) lee las fuentes oficiales de Blizzard.
- La primera vez solo guarda lo actual, sin publicarlo.
- Cada aviso enviado se registra en `data/state.json`, así no se repite al reiniciar.
- Si Blizzard cambia el formato de su página, el bot dejará de encontrar parches y lo mostrará en la consola. En ese caso hay que ajustar `src/patches.js`.

### Respaldo y recuperación de datos

- `state.json`, `overlay.json` y `admin-secret.json` se guardan de forma atómica y cada uno tiene un respaldo `.bak` con el último guardado bueno.
- Si uno se daña, Athena lo aparta como `<archivo>.corrupto-<fecha>`, lo avisa en la consola (líneas que empiezan con `Datos:`) y sigue desde el respaldo.
- Si tampoco hay respaldo válido, parte vacío, pero el archivo dañado queda en `data/`. Para recuperarlo: detén el bot, repara la copia, guárdala con el nombre original, borra el `.bak` y vuelve a iniciar.
- Las copias `.corrupto-*` pueden tener datos personales y no se borran solas: elimínalas cuando ya no hagan falta.
- Si un archivo existe pero no se puede leer (permisos o disco), Athena muestra el error en vez de partir vacía.

## Estructura

```
src/index.js            Bot principal: avisos automáticos, /parche, /tienda, /noticias
src/patches.js          Lectura y resumen de las notas oficiales de Blizzard
src/shop.js             Lectura de la tienda (itemshop.gg)
src/api.js              Cliente de la API OverFast, con caché
src/storage.js          Guardado atómico, respaldo y recuperación de los archivos de data/
src/cache.js            Caché con TTL y deduplicación de peticiones
src/locale.js           Traducciones de roles, subroles, modos y divisiones
src/state.js            Avisos enviados, configuración por servidor y BattleTags vinculados
src/overlay.js          Widget privado OBS, detección de partidas y servidor web
src/deploy-commands.js  Registra los comandos slash en Discord
src/commands/           Un archivo por comando de consulta
```

## Licencia

MIT. Ver [LICENSE](LICENSE).
