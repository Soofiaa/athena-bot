# Política de Privacidad (Privacy Policy)

*Última actualización: 20 de diciembre de 2026*

Esta Política de Privacidad describe cómo **Athena Bot** recopila, utiliza y almacena la información cuando se utiliza en Discord.

## 1. Información que Recopilamos
- **Datos de Discord:** El Bot procesa identificadores de mensajes, canales e interacciones necesarios para responder a los comandos de barra (`/`) y enviar avisos automáticos configurados.
- **Estado y Configuración:** El Bot almacena datos técnicos internos necesarios para su funcionamiento (como los identificadores de parches ya notificados, artículos de la tienda previamente enviados y preferencias de idioma y configuración de avisos por servidor —canal, rol y categorías— y el BattleTag que cada usuario vincule voluntariamente con `/vincular`, que puede eliminar en cualquier momento con `/vincular quitar`) en un archivo de estado local (`data/state.json`). Si un usuario activa voluntariamente `/overlay`, también se guardan su token privado de enlace, su autorización de acceso al overlay si la dueña se la otorgó, la última foto de estadísticas públicas de la temporada y las partidas detectadas o registradas a mano para el widget, en `data/overlay.json`; puede borrarlos con `/overlay revocar`.
- **Datos de Overwatch:** Al consultar perfiles mediante comandos como `/perfil` o `/rangos`, el Bot consulta la API pública OverFast. No almacenamos historiales privados de jugadores.
- **Lector de rol en vivo (opcional):** Programa que la persona instala en su propio PC si quiere que la insignia de su overlay siga su rol en vivo. Mira solo la franja de habilidades en su pantalla (abajo a la derecha), reconoce el héroe ahí mismo y envía a Athena solo héroe, rol y hora; ninguna captura sale de su computador ni se guarda. En su primer arranque, el lector descarga los íconos oficiales de las habilidades desde internet (OverFast, la misma fuente pública que usa Athena) para poder reconocer a tu héroe; no vienen dentro del instalador, y una vez al día revisa solo si hay héroes nuevos y esa descarga no envía datos de la persona. (On first launch, the reader downloads the official ability icons from the internet — OverFast, the same public source Athena uses — so it can recognize your hero; they are not included in the installer, and once a day it checks by itself for new heroes, and that download does not send any of the person's data.) Athena guarda solo el rol en vivo más reciente y la huella (hash) de la clave del lector, revocable con `/overlay lector` → Apagar el lector o desinstalando el programa. Si el acceso al overlay vence, el lector deja de ser aceptado. Descargarlo solo desde el enlace que Athena manda por mensaje privado al usar `/overlay lector`; otro enlace o archivo con el mismo nombre no es el nuestro. No graba la pantalla, no lee archivos ni toca el juego (no lee su memoria, no aprieta teclas ni clics, sin ventaja en partida). Código abierto en GitHub, repositorio de Athena, carpeta lector. El aviso «Windows protegió tu PC» es por falta de firma digital, no por virus.

## 2. Uso de la Información
La información recopilada se utiliza exclusivamente para:
- Enviar notificaciones automáticas de parches, noticias de temporada y novedades de la tienda al canal configurado.
- Responder a las consultas interactivas de los usuarios.
- Mantener la configuración de idioma y de avisos del servidor, y el BattleTag vinculado de cada usuario.

## 3. Almacenamiento y Seguridad
Los datos técnicos se almacenan localmente en el servidor o contenedor donde se ejecuta el Bot. El código fuente es público y de código abierto (*open source*), por lo que cualquier usuario puede inspeccionar cómo se manejan los datos.

## 4. Contacto
Para cualquier duda relacionada con esta política o el funcionamiento del Bot, puedes abrir una incidencia (*issue*) en el repositorio oficial de GitHub.
