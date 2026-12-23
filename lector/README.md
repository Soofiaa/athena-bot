# Athena Lector

Programa opcional para Windows, para personas con el overlay de Athena
autorizado. Pone la insignia del rol que estás jugando **en vivo y
automático en cada partida**, sin apretar nada.

Sin el lector, Athena sabe tu rol después de la partida, con retraso.
Con el lector, la insignia cambia sola mientras juegas.

## Instalar (una sola vez)

1. En Discord usa `/overlay lector` → **Descargar el lector** y baja
   `Athena-Lector-Setup.exe`.
2. Doble clic y acepta. Se instala solo para tu usuario, sin pedir
   administrador.
3. Windows puede avisar de un editor desconocido: toca **Más
   información** → **Ejecutar de todas formas**. Pasa porque el programa
   es nuevo y no tiene firma pagada.
4. El lector se abre y muestra un código. En Discord usa
   `/overlay lector` → **Vincular con código** y pégalo.
5. Listo. No parte con Windows: cuando vayas a jugar, ábrelo desde el
   menú Inicio (**Athena Lector**) y funciona solo. Solo mira tu
   pantalla cuando Overwatch está en primer plano; sin el juego al
   frente no captura nada.
6. Al abrirse por primera vez descarga los retratos de los héroes
   desde internet, una sola vez (necesita internet para eso). No van
   dentro del instalador. Después los revisa solo una vez por semana,
   así un héroe nuevo aparece sin reinstalar.

## Usarlo

- Puedes cerrar su ventana con la X: sigue trabajando desde su ícono
  junto al reloj. Si no ves el ícono, está en la flechita **^**.
- Clic derecho en ese ícono → **Mostrar** para ver la ventana, o
  **Salir** para cerrarlo de verdad. Abrirlo de nuevo desde el menú
  Inicio también muestra la ventana.
- Si vienes de una versión anterior que partía con Windows, instalar
  esta quita ese inicio automático.

## Qué mira y qué envía

- Mira solo la esquina del retrato de tu héroe en tu pantalla, cada 1 o
  2 segundos, en tu propio PC. Da lo mismo en qué monitor juegues.
- Reconoce el héroe comparándolo con los retratos oficiales y le avisa
  a Athena solo **héroe y rol**.
- Ninguna captura sale de tu computador: se procesa ahí y se descarta.
- No toca el juego: ni memoria, ni teclas, ni clics.
- Si no hay señal (lector cerrado, menús), el overlay se queda en el
  último rol detectado. El rol fijo de `/overlay rol` manda sobre el lector
  hasta que vuelvas a elegir **Automático con el lector**.

## Apagar o desinstalar

- Pausa desde la ventana del lector, o apágalo en Discord con
  `/overlay lector` → **Apagar el lector**.
- Desinstálalo desde Configuración de Windows → Aplicaciones →
  Athena Lector. Tu overlay sigue funcionando igual sin él.
- Si tu acceso al overlay vence, el lector deja de avisar solo.

## Para desarrollar

- `lector.py` — ventana, bandeja, vinculación por código y avisos.
- `windows.py` — todo lo que se le pide a Windows: si Overwatch está en
  primer plano, copiar el pedacito de pantalla y una sola copia abierta.
- `detector.py` — reconocimiento del retrato y búsqueda automática de
  la zona según resolución.
- `descargar_plantillas.py` — baja los retratos de héroes de OverFast
  solo para probar el detector en local o en CI. No se empaquetan en
  el instalador: el lector los descarga en su primer arranque a
  `%APPDATA%\AthenaLector\plantillas` y los actualiza solo una vez por
  semana, así un héroe nuevo aparece sin reinstalar.
- `version_info.txt` — datos de versión del `.exe` para PyInstaller.
- `prueba_detector.py` — autoprueba con los retratos reales.
- `prueba_lector.py` — autoprueba de la lógica (avisos, vinculación,
  retratos dañados, monitores), sin juego, internet ni Windows.
- `instalador.nsi` — instalador NSIS por usuario. El `.exe` se compila
  con PyInstaller (`--version-file version_info.txt`, sin `--add-data`
  de plantillas: los retratos no van en el paquete) y Athena sirve la
  descarga en `/lector/descargar`.
  El workflow de GitHub Actions para automatizar la compilación quedó
  preparado pero no subido: la integración de GitHub no tiene permiso
  de workflows, así que hay que agregarlo una vez desde la web.

### Probar a mano en Windows antes de publicar

1. Clic derecho en el ícono junto al reloj: aparece **Mostrar** y
   **Salir**. **Mostrar** trae la ventana al frente.
2. **Salir**: en el Administrador de tareas no queda `Athena-Lector.exe`,
   y abrirlo de nuevo desde el menú Inicio funciona.
3. Con Overwatch: reconoce el héroe en 2 a 4 segundos. Repetir con dos
   monitores, con el juego en el segundo, y con la escala de Windows en
   125 % o más.
4. Instalar encima de una 1.2.1 y reiniciar: ya no parte solo, y la
   vinculación se conserva.
