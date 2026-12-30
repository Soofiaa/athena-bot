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
6. Al abrirse por primera vez descarga los íconos de las habilidades
   desde internet (demora cerca de un minuto). No van dentro del
   instalador. Después revisa solo, una vez al día, si hay héroes
   nuevos, y una vez por semana si cambió alguna habilidad. Sin
   internet sigue funcionando con lo que ya descargó.

## Usarlo

- Puedes cerrar su ventana con la X: sigue trabajando desde su ícono
  junto al reloj. Si no ves el ícono, está en la flechita **^**.
- Clic derecho en ese ícono → **Mostrar** para ver la ventana, o
  **Salir** para cerrarlo de verdad. Abrirlo de nuevo desde el menú
  Inicio también muestra la ventana.
- Si vienes de una versión anterior que partía con Windows, instalar
  esta quita ese inicio automático.

## Qué mira y qué envía

- Mira solo la franja de tus habilidades en tu pantalla (abajo a la
  derecha, cerca del 3 % de la pantalla), cada 1 o 2 segundos, en tu
  propio PC. Da lo mismo en qué monitor juegues.
- Reconoce el héroe comparándola con los íconos oficiales y le avisa a
  Athena solo **héroe y rol**. La apariencia que uses no influye.
- Ninguna captura sale de tu computador: se procesa ahí y se descarta.
- No toca el juego: ni memoria, ni teclas, ni clics.
- Si no hay señal (lector cerrado, menús), el overlay se queda en el
  último rol detectado. El rol fijo de `/overlay rol` manda sobre el lector
  hasta que vuelvas a elegir **Automático con el lector**.

## Qué no reconoce (y qué hace en esos casos)

Ante la duda no cambia nada: tu insignia se queda en el último rol.

- **Menos de dos habilidades listas**: no decide héroe nuevo. Si ya te
  había reconocido, mantiene tu rol. Una habilidad enfriando, bloqueada
  o que estás manteniendo apretada (tarjeta rosada) puede no contar.
- **D.Va sin meka**: no se ven sus habilidades, así que mantiene Tanque.
- **Echo duplicando**: ve las habilidades del héroe copiado, pero la
  copia dura 15 segundos y otro rol necesita 45, así que mantiene Daño.
- **Repetición de muerte y espectar**: tampoco llegan a los 45 segundos
  seguidos. Si espectas más que eso a alguien de otro rol, sí cambia: es
  igual a cambiar de rol en cola abierta y no hay cómo distinguirlo.
- **Pantallas que no son 16:9** (ultrapanorámicas) y **el tamaño del HUD
  cambiado en el juego**: sin probar.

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
- `detector.py` — reconocimiento del héroe por sus habilidades y rol
  fijado dentro de la partida.
- `iconos.py` — descarga y actualización de los íconos de OverFast
  (`/heroes` y `/heroes/{héroe}`) en `%APPDATA%\AthenaLector\iconos`.
  No se empaquetan en el instalador.
- `descargar_plantillas.py` — lo mismo desde la consola, para probar el
  detector en local o en CI.
- `version_info.txt` — datos de versión del `.exe` para PyInstaller.
- `prueba_detector.py` — autoprueba con los íconos oficiales, las
  capturas reales de `capturas_prueba/` y tarjetas simuladas
  (`hud_de_prueba.py`) de todos los héroes.
- `prueba_lector.py` — autoprueba de la lógica (avisos, vinculación,
  descargas dañadas, monitores), sin juego, internet ni Windows.
- `instalador.nsi` — instalador NSIS por usuario. El `.exe` se compila
  con PyInstaller (`--version-file version_info.txt`, sin `--add-data`
  de íconos: no van en el paquete) y Athena sirve la
  descarga en `/lector/descargar`.
  El workflow de GitHub Actions para automatizar la compilación quedó
  preparado pero no subido: la integración de GitHub no tiene permiso
  de workflows, así que hay que agregarlo una vez desde la web.

### Agregar una captura real

Recorta de una captura completa solo la franja que mira el lector y
guárdala como `capturas_prueba/<rol>__<heroe>__<caso>.png`; la autoprueba
la toma sola. Nunca subas la captura completa: muestra nombres de otras
personas.

    python -c "from PIL import Image; from detector import caja_habilidades; i = Image.open('captura.png').convert('RGB'); i.crop(caja_habilidades(*i.size)).save('capturas_prueba/dano__vendetta__listas.png')"

### Probar a mano en Windows antes de publicar

1. Clic derecho en el ícono junto al reloj: aparece **Mostrar** y
   **Salir**. **Mostrar** trae la ventana al frente.
2. **Salir**: en el Administrador de tareas no queda `Athena-Lector.exe`,
   y abrirlo de nuevo desde el menú Inicio funciona.
3. Con Overwatch: reconoce el héroe en 2 a 4 segundos con dos
   habilidades listas. Repetir con dos
   monitores, con el juego en el segundo, y con la escala de Windows en
   125 % o más.
4. Instalar encima de una 1.2.1 y reiniciar: ya no parte solo, y la
   vinculación se conserva.
