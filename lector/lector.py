"""Athena Lector: pone la insignia de tu rol en vivo, automático.

Programa opcional para personas con el overlay de Athena autorizado.
Mira solo la esquina del retrato de tu héroe en tu pantalla, reconoce
qué héroe juegas y le avisa a Athena solo héroe y rol. Ninguna captura
sale de tu computador: se procesa aquí y se descarta. No toca el juego
(ni memoria, ni teclas, ni clics).

Primera vez: muestra un código y la persona lo aprueba en Discord con
/overlay lector. Después parte solo con Windows, escondido en la barra
de tareas sin abrir la ventana, y funciona solo en cada partida, sin
apretar nada. Solo captura cuando Overwatch está en primer plano.
"""

from __future__ import annotations

import ctypes
import json
import locale
import os
import sys
import threading
import time
import urllib.request
from pathlib import Path

from PIL import ImageGrab

from detector import Deteccion, Estabilizador, buscar_zona, cargar_plantillas, detectar_recorte

SERVIDOR = "https://hpprodesk.tail0d9c6c.ts.net"
ROLES_ATHENA = {"tanque": "tank", "dano": "damage", "apoyo": "support"}
VERSION = "1.2.1"

# Logo real de Athena (64 px), incrustado para no depender de archivos.
LOGO_PNG_B64 = (
    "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"
    "OHnsWBTIMxcHwRQQr/GJoyXB5990f/Ib0ydO1HWFfOxeuqi/8rXB4T08umXffskbpQkpGtpE1FkgkIb+3KKogtQso1kqDxDVbDh2"
    "ebHGdd0A/XTKOzrF4U378SX9nafqR+5p/ujMiX/63w78p2/aEw+H3/ri4uk3/IkDgaRXejWSJw6Ep9/wv/XFxRMn6j85+8Cv/NF9"
    "//5/xo/fZ7/zVP3jS3p405zCu75p8SF+QJcX2WCUZiySusf/v4cAo4xlkMLziePx+df4py8futpMfvdbdvEKPn8ihAgCuZrABJar"
    "EQgRnz8RXrtsX//RvpvY+3vfsR9dwBPHY+FZBhlllI9+cgegVSsE4FOA06xZzLoCvjbkdz2CwSubKLcW8sBB/8Nnn7lyTT9xwm1t"
    "4Nw1ISFgE5HmbAYISOLGQh457C+8/MK5i3jwiL9nD67tSBPFK8OdtX7lWIcR68pCAzJJBJ/SbVpLgNwRyncySO/NMI8AMM75P57x"
    "f/Cv6r/8D9nfvMp/8gmZDPn17+WHN2PZYN8opALcGMqAw5vx69/L//HHm29/1f/5Gf6jh+X+g/gv3/HjnADmdavsP5xBWvRoNakI"
    "jG3BQtIoH0o9iUcB6wjv5Lk33S9/Mnzt6ey3v5nvn8i/eVKck9/84+GfvZh96VT9t6/7331qfvqr26e/uv2fvzT/29f8l07Vf/Zi"
    "9pvfGDonX3lS9k/kt7+Zf+3p7Jc/GZ674LxDHdFKiTsevMsRUttSREjzyW1aQm27gNI3f1t9x7aWERAkZXT2XXd8v/36Z5o/OJ19"
    "/dls/5jvTTVSv/Lz1flr7vXr/q/P+3/+D2oAp8+716/7o9fsKz9f/a/n8z/9sT80sfd3ZKfGr3+mub3A2Ssu94iparSP5QqANHDC"
    "rqmYLJA0suTjg/loUi9mzmcWAyCqvp3dtbJCEqUVOQRAJgMsGjx2NH7qQbs+k+1StkbcGuHp1/1LV7Lci0r8m383VcHnf28SzNWB"
    "jx5ufu5EuDmXm3NsDnhgzB9e0ucvumGGadV3bJdVbFU+GNUJzdpKHEOTD8f1fOphRKs0kDIWaaqeKfSM6rrJANmWFBEA0wobBV54"
    "2/3kbXdok6MCP72s13ZUVXKPWS1l4/7PC5lTvDd1RSbjnK9e8+euuoMbcWPAeYX3toXAoEXf+3jnQqSoWjI3+dB+e/P9ZQdNEh6j"
    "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"
    "gg=="
)

TEXTOS = {
    "es": {
        "titulo": "Athena · Lector de rol en vivo",
        "vincular_titulo": "Falta un paso: vincular con tu Discord",
        "vincular_pasos": (
            "1. En Discord escribe /overlay lector\n"
            "2. En accion elige «Vincular con código»\n"
            "3. En codigo pega este código:"
        ),
        "copiar": "Copiar código",
        "copiado": "Código copiado. Pégalo en Discord.",
        "esperando": "Esperando que apruebes el código en Discord…",
        "sin_conexion": "Sin conexión con Athena. Reintentando solo…",
        "jugando": "{heroe} · {rol}",
        "roles": {"tanque": "Tanque", "dano": "Daño", "apoyo": "Apoyo"},
        "buscando": "Buscando tu héroe en pantalla…",
        "buscando_detalle": "Entra a una partida o al campo de práctica: tu insignia sigue tu rol sola.",
        "preparando": "Preparando… descargando retratos de héroes",
        "preparando_detalle": "Esto pasa una sola vez y necesita internet. Cuando termine, el lector queda listo y funciona solo.",
        "preparando_progreso": "{bajados} de {total} retratos",
        "sin_internet": "Sin internet para bajar los retratos. Reintentando solo…",
        "conectado": "Conectado a Athena. Tu insignia sigue tu rol en vivo, automático en cada partida.",
        "pausado": "En pausa. Tu overlay usa el rol de siempre.",
        "pausar": "Pausar",
        "reanudar": "Reanudar",
        "desvincular": "Desvincular",
        "salir": "Salir",
        "mostrar": "Mostrar",
        "esconder": "Esconder",
        "conectado_pildora": "● Conectado",
        "cerrar_nota": "Puedes cerrar esta ventana con la X. El lector queda abierto en la barra de tareas de Windows y sigue trabajando solo. Para verlo de nuevo, clic en su ícono → Mostrar. Para cerrarlo de verdad, clic derecho → Salir.",
        "pie": "Solo miro el retrato de tu héroe en tu PC. No mando capturas.",
        "revocado": "Tu acceso al overlay venció o fue apagado. Si renuevas, vincula de nuevo con el código nuevo.",
        "privacidad": "Solo mira la esquina del retrato de tu héroe y avisa héroe y rol. No manda capturas, no graba tu pantalla, no lee tus archivos ni toca el juego. Código abierto en GitHub (Athena, carpeta lector).",
    },
    "en": {
        "titulo": "Athena · Live role reader",
        "vincular_titulo": "One step left: link with your Discord",
        "vincular_pasos": (
            "1. In Discord type /overlay reader\n"
            "2. In accion pick “Link with code”\n"
            "3. In codigo paste this code:"
        ),
        "copiar": "Copy code",
        "copiado": "Code copied. Paste it in Discord.",
        "esperando": "Waiting for you to approve the code in Discord…",
        "sin_conexion": "No connection to Athena. Retrying by itself…",
        "jugando": "{heroe} · {rol}",
        "roles": {"tanque": "Tank", "dano": "Damage", "apoyo": "Support"},
        "buscando": "Looking for your hero on screen…",
        "buscando_detalle": "Join a match or the practice range: your badge follows your role by itself.",
        "preparando": "Getting ready… downloading hero portraits",
        "preparando_detalle": "This happens only once and needs internet. When it finishes, the reader is ready and works by itself.",
        "preparando_progreso": "{bajados} of {total} portraits",
        "sin_internet": "No internet to download the portraits. Retrying by itself…",
        "conectado": "Connected to Athena. Your badge follows your role live, automatically in every match.",
        "pausado": "Paused. Your overlay uses the usual role.",
        "pausar": "Pause",
        "reanudar": "Resume",
        "desvincular": "Unlink",
        "salir": "Quit",
        "mostrar": "Show",
        "esconder": "Hide",
        "conectado_pildora": "● Connected",
        "cerrar_nota": "You can close this window with the X. The reader stays open in the Windows taskbar and keeps working by itself. To see it again, click its icon → Show. To really close it, right-click → Quit.",
        "pie": "I only look at your hero portrait on your PC. I send no screenshots.",
        "revocado": "Your overlay access expired or was turned off. If you renew, link again with the new code.",
        "privacidad": "It only looks at your hero portrait corner and reports hero and role. No screenshots, no screen recording, no file reading, and it does not touch the game. Open code on GitHub (Athena, lector folder).",
    },
}


def carpeta_datos() -> Path:
    # La config (con la clave de vinculación) vive en APPDATA, fuera de la
    # carpeta de instalación: actualizar el programa no la toca y la
    # vinculación se conserva. El desinstalador sí la borra.
    base = os.environ.get("APPDATA")
    carpeta = Path(base) / "AthenaLector" if base else Path.home() / ".athena-lector"
    carpeta.mkdir(parents=True, exist_ok=True)
    # Migración: versiones anteriores guardaban la config junto al programa
    # en LOCALAPPDATA; si existe y aún no hay una nueva, se trae tal cual.
    antigua_base = os.environ.get("LOCALAPPDATA")
    if antigua_base:
        antigua = Path(antigua_base) / "AthenaLector" / "config.json"
        nueva = carpeta / "config.json"
        if antigua.exists() and not nueva.exists():
            try:
                nueva.write_text(antigua.read_text(encoding="utf-8"),
                                 encoding="utf-8")
            except OSError:
                pass
    return carpeta


def idioma_sistema() -> str:
    try:
        codigo = ctypes.windll.kernel32.GetUserDefaultUILanguage()  # type: ignore[attr-defined]
        return "es" if (codigo & 0x3FF) == 0x0A else "en"
    except Exception:
        nombre = (locale.getdefaultlocale()[0] or "").lower()
        return "es" if nombre.startswith("es") else "en"


def pedir_json(ruta: str, cuerpo: dict | None = None) -> tuple[int, dict]:
    datos = json.dumps(cuerpo or {}).encode()
    peticion = urllib.request.Request(
        f"{SERVIDOR}{ruta}", data=datos,
        headers={"Content-Type": "application/json", "User-Agent": f"AthenaLector/{VERSION}"},
    )
    try:
        with urllib.request.urlopen(peticion, timeout=10) as respuesta:
            return respuesta.status, json.loads(respuesta.read() or b"{}")
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.loads(error.read() or b"{}")
        except Exception:
            return error.code, {}


def actualizar_plantillas(destino: Path, progreso=None) -> bool:
    """Baja los retratos de héroes desde OverFast a la carpeta de datos.

    Los retratos no van dentro del instalador: la primera vez se bajan
    todos y después solo se revisa una vez por semana, así un héroe
    nuevo aparece solo, sin reinstalar nada. Devuelve True si quedan
    al menos 40 plantillas utilizables. `progreso(bajados, total)` es
    un aviso opcional para mostrar el avance en pantalla.
    """
    def suficientes() -> bool:
        try:
            return sum(1 for png in destino.glob("*.png")
                       if png.stat().st_size > 0) >= 40
        except OSError:
            return False

    def avisar(bajados: int, total: int) -> None:
        if progreso is not None:
            try:
                progreso(bajados, total)
            except Exception:
                pass  # mostrar el avance nunca debe botar la descarga

    marca = destino / ".actualizado"
    try:
        if marca.exists() and time.time() - marca.stat().st_mtime < 7 * 24 * 3600 \
                and suficientes():
            return True
        peticion = urllib.request.Request(
            "https://overfast-api.tekrop.fr/heroes?locale=es-es",
            headers={"User-Agent": f"AthenaLector/{VERSION}"},
        )
        with urllib.request.urlopen(peticion, timeout=20) as respuesta:
            heroes = json.loads(respuesta.read())
        roles = {"tank": "tanque", "damage": "dano", "support": "apoyo"}
        destino.mkdir(parents=True, exist_ok=True)
        retratos = []
        for heroe in heroes:
            rol = roles.get(heroe.get("role", ""))
            if rol and heroe.get("portrait") and heroe.get("key"):
                retratos.append((destino / f"{rol}__{heroe['key']}.png",
                                 heroe["portrait"]))
        bajados = sum(1 for archivo, _ in retratos
                      if archivo.exists() and archivo.stat().st_size > 0)
        avisar(bajados, len(retratos))
        fallos = 0
        for archivo, url in retratos:
            if archivo.exists() and archivo.stat().st_size > 0:
                continue
            try:
                with urllib.request.urlopen(url, timeout=20) as imagen:
                    datos = imagen.read()
                if not datos:
                    raise OSError("retrato vacío")
                # Escribir aparte y renombrar: un corte a mitad de camino
                # no deja un png a medias que cuente como bueno.
                temporal = archivo.with_suffix(".png.tmp")
                temporal.write_bytes(datos)
                temporal.replace(archivo)
            except Exception:
                fallos += 1
                continue
            bajados += 1
            avisar(bajados, len(retratos))
        if not suficientes():
            return False
        if fallos == 0:
            # La marca semanal solo avanza con la descarga completa; si
            # faltó algún retrato, se reintenta en el próximo arranque.
            marca.write_text(str(int(time.time())), encoding="utf-8")
        return True
    except Exception:
        return suficientes()


def overwatch_en_primer_plano(pid_conocido: int | None) -> tuple[bool, int | None]:
    """¿Overwatch es la ventana activa? Solo mira el nombre del proceso
    de la ventana en primer plano (sin tocar el juego). Si algo falla,
    devuelve True: ante la duda se detecta como siempre, nunca se deja
    de detectar por un error de esta comprobación."""
    try:
        user32 = ctypes.windll.user32  # type: ignore[attr-defined]
        kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]
        ventana = user32.GetForegroundWindow()
        if not ventana:
            return True, pid_conocido
        pid = ctypes.c_ulong(0)
        user32.GetWindowThreadProcessId(ventana, ctypes.byref(pid))
        if pid_conocido is not None and pid.value == pid_conocido:
            return True, pid_conocido
        proceso = kernel32.OpenProcess(0x1000, False, pid.value)  # QUERY_LIMITED
        if not proceso:
            return True, pid_conocido
        try:
            ruta = ctypes.create_unicode_buffer(512)
            largo = ctypes.c_ulong(512)
            if not kernel32.QueryFullProcessImageNameW(
                    proceso, 0, ruta, ctypes.byref(largo)):
                return True, pid_conocido
        finally:
            kernel32.CloseHandle(proceso)
        if os.path.basename(ruta.value).lower() == "overwatch.exe":
            return True, pid.value
        return False, pid_conocido
    except Exception:
        return True, pid_conocido


def pantalla_virtual() -> tuple[int, int, int, int] | None:
    """Origen y tamaño de la pantalla virtual (todos los monitores)."""
    try:
        user32 = ctypes.windll.user32  # type: ignore[attr-defined]
        return (user32.GetSystemMetrics(76), user32.GetSystemMetrics(77),
                user32.GetSystemMetrics(78), user32.GetSystemMetrics(79))
    except Exception:
        return None


def partir_escondido(argumentos: list[str], config: dict) -> bool:
    """Arranque con Windows (--arranque) ya vinculado: sin ventana.

    Sin vincular sí se muestra, porque la persona necesita ver el
    código. Abrirlo a mano (menú Inicio, sin el argumento) muestra la
    ventana siempre."""
    return "--arranque" in argumentos and bool(config.get("clave"))


class Lector:
    def __init__(self, evento_mostrar=None) -> None:
        self._evento_mostrar = evento_mostrar
        import tkinter as tk

        self.tk = tk
        self.datos = carpeta_datos()
        self.config = self._cargar_config()
        self.idioma = self.config.get("idioma") or idioma_sistema()
        self.t = TEXTOS[self.idioma]
        self.pausado = False
        self.codigo: str | None = None
        self.secreto: str | None = None
        self.estabilizador = Estabilizador()
        self.ultimo_aviso: tuple[str, str] | None = None
        self.ultimo_envio = 0.0
        self.sin_detectar = 0
        self.rechazos_seguidos = 0
        self.ultima_busqueda = 0.0
        self.espera_busqueda = 5.0  # backoff: 5, 10, 20, 30 s máx.
        self.intervalo = 1.0  # segundos entre lecturas, adaptativo
        self._pid_overwatch: int | None = None
        self.plantillas = None
        self._cargar_plantillas()

        # Maqueta «Cielo Athena»: fondo cielo claro degradado, texto azul
        # noche, acento celeste, logo real y píldora verde de conectado.
        CIELO = "#dff1ff"
        NOCHE = "#10233f"
        ACENTO = "#0877b8"
        self.ventana = tk.Tk()
        if partir_escondido(sys.argv[1:], self.config):
            # Escondido antes de dibujar: ni un destello de ventana al
            # prender el PC. Queda en la barra de tareas de Windows.
            self.ventana.withdraw()
        self.ventana.title(self.t["titulo"])
        self.ventana.resizable(False, False)
        self.ventana.configure(bg=CIELO)
        self.ventana.protocol("WM_DELETE_WINDOW", self._ocultar)
        lienzo = tk.Canvas(self.ventana, width=460, height=560,
                           highlightthickness=0, bg=CIELO)
        lienzo.pack()
        # Degradado #eaf6ff -> #cfeaff en franjas horizontales.
        for i in range(56):
            r = int(0xea + (0xcf - 0xea) * i / 55)
            g = int(0xf6 + (0xea - 0xf6) * i / 55)
            b = 0xff
            lienzo.create_rectangle(0, i * 10, 460, i * 10 + 10,
                                    fill=f"#{r:02x}{g:02x}{b:02x}", outline="")
        marco = tk.Frame(lienzo, bg=CIELO)
        lienzo.create_window(230, 280, window=marco, width=430, height=540)
        try:
            self._logo = tk.PhotoImage(data=LOGO_PNG_B64)
            self.ventana.iconphoto(True, self._logo)
            tk.Label(marco, image=self._logo, bg=CIELO).pack(pady=(14, 2))
        except Exception:
            pass
        self.pildora = tk.Label(marco, text=self.t["conectado_pildora"],
                                font=("Segoe UI", 9, "bold"), fg="#ffffff",
                                bg="#1e9e57", padx=12, pady=3)
        self.estado = tk.Label(marco, text="…", font=("Segoe UI", 20, "bold"),
                               fg=NOCHE, bg=CIELO, padx=16, pady=8,
                               wraplength=400, justify="center")
        self.estado.pack()
        self.detalle = tk.Label(marco, text="", font=("Segoe UI", 10),
                                fg=ACENTO, bg=CIELO, padx=16,
                                wraplength=400, justify="center")
        self.detalle.pack()
        self.etiqueta_codigo = tk.Label(marco, text="",
                                        font=("Consolas", 28, "bold"),
                                        fg=NOCHE, bg=CIELO, padx=16, pady=6)
        self.etiqueta_codigo.pack()
        nota = tk.Frame(marco, bg="#ffffff", padx=12, pady=8)
        nota.pack(padx=16, pady=8, fill="x")
        tk.Label(nota, text=self.t["cerrar_nota"], font=("Segoe UI", 8),
                 fg=NOCHE, bg="#ffffff", wraplength=380,
                 justify="center").pack()
        fila = tk.Frame(marco, bg=CIELO, padx=12, pady=8)
        fila.pack()
        estilo_noche = dict(bg=NOCHE, fg="#ffffff", activebackground=ACENTO,
                            activeforeground="#ffffff", relief="flat",
                            font=("Segoe UI", 10, "bold"), padx=14, pady=6)
        estilo_blanco = dict(bg="#ffffff", fg=NOCHE, activebackground="#eaf6ff",
                             relief="flat", font=("Segoe UI", 10), padx=14, pady=6)
        self.boton_esconder = tk.Button(fila, text=self.t["esconder"],
                                        command=self._ocultar, **estilo_noche)
        self.boton_copiar = tk.Button(fila, text=self.t["copiar"],
                                      command=self._copiar_codigo, **estilo_noche)
        self.boton_pausa = tk.Button(fila, text=self.t["pausar"],
                                     command=self._alternar_pausa, **estilo_blanco)
        self.boton_desvincular = tk.Button(fila, text=self.t["desvincular"],
                                           command=self._desvincular, **estilo_blanco)
        self.boton_salir = tk.Button(fila, text=self.t["salir"],
                                     command=self._salir, **estilo_blanco)
        tk.Label(marco, text=self.t["pie"], font=("Segoe UI", 8),
                 fg=ACENTO, bg=CIELO, padx=16, pady=6,
                 wraplength=400, justify="center").pack()
        self._refrescar_botones()
        self._iniciar_bandeja()

        threading.Thread(target=self._actualizar_plantillas_en_fondo, daemon=True).start()
        if self.config.get("clave"):
            self._mostrar_buscando()
        else:
            self._iniciar_vinculacion()
        self.ventana.after(1000, self._ciclo)
        self.ventana.after(500, self._revisar_pedido_mostrar)
        self.ventana.mainloop()

    def _revisar_pedido_mostrar(self) -> None:
        # Abrirlo desde el menú Inicio con una copia ya corriendo
        # escondida: esa copia avisa por un evento de Windows y esta
        # ventana se muestra, sin abrir un segundo lector.
        try:
            if self._evento_mostrar and ctypes.windll.kernel32.WaitForSingleObject(  # type: ignore[attr-defined]
                    self._evento_mostrar, 0) == 0:
                self.ventana.deiconify()
                self.ventana.lift()
        except Exception:
            pass
        self.ventana.after(500, self._revisar_pedido_mostrar)

    # ---------- configuración y plantillas ----------
    def _cargar_config(self) -> dict:
        try:
            return json.loads((self.datos / "config.json").read_text(encoding="utf-8"))
        except Exception:
            return {}

    def _guardar_config(self) -> None:
        (self.datos / "config.json").write_text(
            json.dumps(self.config, indent=2), encoding="utf-8")

    def _cargar_plantillas(self) -> None:
        # Solo las descargadas en la carpeta de datos: el instalador no
        # trae retratos. Sin 40 o más, el lector aún se está preparando.
        descargadas = self.datos / "plantillas"
        if len(list(descargadas.glob("*.png"))) < 40:
            self.plantillas = None
            return
        try:
            self.plantillas = cargar_plantillas(descargadas)
        except Exception:
            self.plantillas = None

    def _actualizar_plantillas_en_fondo(self) -> None:
        destino = self.datos / "plantillas"
        if self.plantillas:
            # Ya hay retratos: la revisión semanal va en silencio.
            if actualizar_plantillas(destino):
                self._cargar_plantillas()
            return
        # Primer arranque (o descarga que quedó a medias): bajar todo,
        # reintentando solo con espera creciente hasta lograrlo.
        espera = 10.0
        while not self.plantillas:
            self.ventana.after(0, self._mostrar_preparando)

            def progreso(bajados: int, total: int) -> None:
                self.ventana.after(
                    0, lambda: self._mostrar_preparando(bajados, total))

            if actualizar_plantillas(destino, progreso):
                self._cargar_plantillas()
                if self.plantillas:
                    self.ventana.after(0, self._plantillas_descargadas)
                    return
            self.ventana.after(
                0, lambda: self._mostrar_preparando(sin_internet=True))
            time.sleep(espera)
            espera = min(espera * 2, 60.0)

    def _mostrar_preparando(self, bajados: int | None = None,
                            total: int | None = None,
                            sin_internet: bool = False) -> None:
        # Sin clave manda la pantalla de vinculación: la preparación no
        # la pisa. En pausa tampoco: la persona pidió pausar.
        if not self.config.get("clave") or self.pausado:
            return
        self.etiqueta_codigo.config(text="")
        self.estado.config(
            text=self.t["sin_internet"] if sin_internet else self.t["preparando"])
        detalle = self.t["preparando_detalle"]
        if total:
            detalle += "\n" + self.t["preparando_progreso"].format(
                bajados=bajados, total=total)
        self.detalle.config(text=detalle)
        self._refrescar_botones()

    def _plantillas_descargadas(self) -> None:
        if self.config.get("clave") and not self.pausado:
            self._mostrar_buscando()

    # ---------- ventana ----------
    def _refrescar_botones(self) -> None:
        for boton in (self.boton_esconder, self.boton_copiar, self.boton_pausa,
                      self.boton_desvincular, self.boton_salir):
            boton.pack_forget()
        if self.config.get("clave") and not self.pausado:
            self.pildora.pack(pady=(2, 4), before=self.estado)
        else:
            self.pildora.pack_forget()
        self.boton_esconder.pack(side="left", padx=4)
        if self.config.get("clave"):
            self.boton_pausa.pack(side="left", padx=4)
            self.boton_desvincular.pack(side="left", padx=4)
        else:
            self.boton_copiar.pack(side="left", padx=4)
        self.boton_salir.pack(side="left", padx=4)
        self.boton_pausa.config(text=self.t["reanudar"] if self.pausado else self.t["pausar"])

    def _mostrar_buscando(self) -> None:
        if not self.plantillas:
            self._mostrar_preparando()
            return
        self.etiqueta_codigo.config(text="")
        self.estado.config(text=self.t["buscando"])
        self.detalle.config(text=self.t["buscando_detalle"])
        self._refrescar_botones()

    def _copiar_codigo(self) -> None:
        if self.codigo:
            self.ventana.clipboard_clear()
            self.ventana.clipboard_append(self.codigo)
            self.detalle.config(text=self.t["copiado"])

    def _alternar_pausa(self) -> None:
        self.pausado = not self.pausado
        if self.pausado:
            self.estado.config(text=self.t["pausado"])
            self.detalle.config(text="")
        else:
            self._mostrar_buscando()
        self._refrescar_botones()

    def _desvincular(self) -> None:
        self.config.pop("clave", None)
        self._guardar_config()
        self.estabilizador = Estabilizador()
        self.ultimo_aviso = None
        self._iniciar_vinculacion()

    def _ocultar(self) -> None:
        self.ventana.withdraw()

    def _salir(self) -> None:
        self.ventana.destroy()
        os._exit(0)

    def _iniciar_bandeja(self) -> None:
        try:
            import base64
            import io

            import pystray
            from PIL import Image

            imagen = Image.open(io.BytesIO(
                base64.b64decode(LOGO_PNG_B64))).convert("RGBA")
            menu = pystray.Menu(
                pystray.MenuItem(self.t["mostrar"],
                                 lambda: self.ventana.after(0, self.ventana.deiconify),
                                 default=True),
                pystray.MenuItem(self.t["salir"], lambda: self._salir()),
            )
            pystray.Icon("athena-lector", imagen, self.t["titulo"], menu).run_detached()
        except Exception:
            pass  # sin bandeja, la ventana se minimiza como cualquier otra

    # ---------- vinculación ----------
    def _iniciar_vinculacion(self) -> None:
        # Sin vincular la ventana tiene que verse: ahí va el código.
        # Esto también lo despierta si el acceso se cortó escondido.
        self.ventana.deiconify()
        self.codigo = None
        self.secreto = None
        self.estado.config(text=self.t["vincular_titulo"])
        self.detalle.config(text=self.t["vincular_pasos"])
        self.etiqueta_codigo.config(text="…")
        self._refrescar_botones()
        threading.Thread(target=self._pedir_codigo, daemon=True).start()

    def _pedir_codigo(self) -> None:
        try:
            estado, datos = pedir_json("/lector/vincular/iniciar")
        except Exception:
            estado, datos = 0, {}
        if estado == 200 and datos.get("codigo"):
            self.codigo = datos["codigo"]
            self.secreto = datos["secreto"]
            self.ventana.after(0, lambda: self.etiqueta_codigo.config(text=self.codigo))
            threading.Thread(target=self._esperar_aprobacion, daemon=True).start()
        else:
            self.ventana.after(0, lambda: self.detalle.config(text=self.t["sin_conexion"]))
            time.sleep(10)
            if not self.config.get("clave"):
                self._pedir_codigo()

    def _esperar_aprobacion(self) -> None:
        while self.secreto and not self.config.get("clave"):
            time.sleep(3)
            try:
                estado, datos = pedir_json("/lector/vincular/estado",
                                           {"secreto": self.secreto})
            except Exception:
                continue
            if datos.get("estado") == "ok" and datos.get("clave"):
                self.config["clave"] = datos["clave"]
                if datos.get("idioma") in TEXTOS:
                    self.config["idioma"] = datos["idioma"]
                    self.idioma = datos["idioma"]
                    self.t = TEXTOS[self.idioma]
                self._guardar_config()
                self.codigo = None
                self.secreto = None
                self.ventana.after(0, self._vinculado)
                return
            if datos.get("estado") in ("vencido", "sin-acceso"):
                self.ventana.after(0, self._iniciar_vinculacion)
                return

    def _vinculado(self) -> None:
        self.ventana.title(self.t["titulo"])
        self.boton_copiar.config(text=self.t["copiar"])
        self.boton_desvincular.config(text=self.t["desvincular"])
        self.boton_salir.config(text=self.t["salir"])
        self._mostrar_buscando()
        if self.plantillas:
            self.detalle.config(text=self.t["conectado"])

    # ---------- detección y aviso ----------
    def _zona(self, ancho: int, alto: int):
        zonas = self.config.get("zonas") or {}
        zona = zonas.get(f"{ancho}x{alto}")
        return tuple(zona) if zona else None

    def _guardar_zona(self, ancho: int, alto: int, zona) -> None:
        self.config.setdefault("zonas", {})[f"{ancho}x{alto}"] = list(zona)
        self._guardar_config()

    def _ciclo(self) -> None:
        # Frecuencia adaptativa para no entorpecer el gameplay:
        # en partida con el rol fijado se mira cada 2 s (el rol ya es
        # correcto; un cambio de héroe del mismo rol se nota en ≤4 s),
        # buscando o con candidata nueva cada 1 s, y sin Overwatch en
        # primer plano no se captura nada y se revisa cada 3 s.
        espera_ms = 1000
        try:
            if self.config.get("clave") and not self.pausado and self.plantillas:
                en_juego, self._pid_overwatch = overwatch_en_primer_plano(
                    self._pid_overwatch)
                if en_juego:
                    espera_ms = int(self._detectar_una_vez() * 1000)
                else:
                    espera_ms = 3000
        except Exception:
            pass  # un error de lectura no bota el programa
        self.ventana.after(espera_ms, self._ciclo)

    def _detectar_una_vez(self) -> float:
        """Una lectura. Devuelve los segundos hasta la próxima."""
        segundos = self.intervalo
        virtual = pantalla_virtual()
        zona = self._zona(virtual[2], virtual[3]) if virtual else None
        deteccion = None
        if virtual and zona:
            # Zona conocida: capturar SOLO ese pedacito (unos 84x98 px),
            # no la pantalla completa ni ambos monitores.
            ox, oy, ancho, alto = virtual
            caja = (ox + int(zona[0] * ancho), oy + int(zona[1] * alto),
                    ox + int(zona[2] * ancho), oy + int(zona[3] * alto))
            recorte = ImageGrab.grab(bbox=caja).convert("RGB")
            deteccion = detectar_recorte(recorte, self.plantillas)
        if deteccion is None or not deteccion.segura:
            self.sin_detectar += 1
            # Sin zona conocida o sin calce: buscarla sola, con backoff
            # creciente para no gastar CPU en menús (5, 10, 20, 30 s).
            if self.sin_detectar >= 3 and \
                    time.time() - self.ultima_busqueda >= self.espera_busqueda:
                self.ultima_busqueda = time.time()
                self.espera_busqueda = min(self.espera_busqueda * 2, 30.0)
                captura = ImageGrab.grab().convert("RGB")
                ancho, alto = captura.size
                encontrado = buscar_zona(captura, self.plantillas)
                if encontrado:
                    zona, deteccion = encontrado
                    self._guardar_zona(ancho, alto, zona)
                    self.sin_detectar = 0
                    self.espera_busqueda = 5.0
                else:
                    # Sin retrato seguro: contar el rato fuera de
                    # partida para soltar el rol fijado (20 s reales).
                    self.estabilizador.alimentar(
                        Deteccion(None, None, 0.0, 0.0), segundos)
                    self.intervalo = 2.0
                    return self.intervalo
            else:
                self.estabilizador.alimentar(
                    Deteccion(None, None, 0.0, 0.0), segundos)
                # Sin retrato pero con zona conocida puede ser muerte o
                # menú: espaciar a 2 s sin perder el desbloqueo de 20 s.
                self.intervalo = 2.0 if zona else 1.0
                return self.intervalo
        self.sin_detectar = 0
        self.espera_busqueda = 5.0
        actual = self.estabilizador.alimentar(deteccion, segundos)
        if actual:
            rol, heroe = actual
            nombre = heroe.replace("-", " ").title()
            rol_txt = " ".join(self.t["roles"][rol].upper())
            self.estado.config(text=f"{nombre}\n{rol_txt}")
            self.detalle.config(text=self.t["conectado"])
            self._avisar(rol, heroe)
            # Rol fijado y mismo héroe: 2 s alcanza y sobra. Si la
            # lectura fue de otro héroe/rol (candidata), volver a 1 s
            # para confirmar el cambio rápido.
            self.intervalo = 2.0 if (rol, heroe) == (deteccion.rol, deteccion.heroe) else 1.0
        else:
            self.intervalo = 1.0
        return self.intervalo

    def _avisar(self, rol: str, heroe: str) -> None:
        ahora = time.time()
        if (rol, heroe) == self.ultimo_aviso and ahora - self.ultimo_envio < 20:
            return
        self.ultimo_aviso = (rol, heroe)
        self.ultimo_envio = ahora
        clave = self.config.get("clave")

        def enviar() -> None:
            try:
                estado, _ = pedir_json(f"/lector/{clave}",
                                       {"hero": heroe, "role": ROLES_ATHENA[rol]})
            except Exception:
                return  # sin conexión: el overlay vuelve solo al rol de siempre
            if estado == 404:
                # Acceso vencido o lector apagado desde Discord. Solo se
                # desvincula tras 3 rechazos seguidos: un 404 transitorio
                # (reinicio del servidor, red) no debe obligar a vincular
                # de nuevo.
                self.rechazos_seguidos += 1
                if self.rechazos_seguidos >= 3:
                    self.config.pop("clave", None)
                    self._guardar_config()
                    self.ventana.after(0, self._acceso_cortado)
            elif estado == 200:
                self.rechazos_seguidos = 0

        threading.Thread(target=enviar, daemon=True).start()

    def _acceso_cortado(self) -> None:
        self._iniciar_vinculacion()
        self.detalle.config(text=self.t["revocado"])


def main() -> None:
    # Una sola copia corriendo. Si ya está abierto escondido y la
    # persona lo abre a mano (menú Inicio), se le pide a esa copia que
    # muestre su ventana en vez de abrir un segundo lector. El arranque
    # con Windows (--arranque) no pide mostrar nada.
    evento = None
    try:
        kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]
        evento = kernel32.CreateEventW(None, False, False, "AthenaLectorMostrar")
        mutex = kernel32.CreateMutexW(None, False, "AthenaLector")
        if kernel32.GetLastError() == 183:  # ERROR_ALREADY_EXISTS
            if "--arranque" not in sys.argv[1:] and evento:
                kernel32.SetEvent(evento)
            return
        _ = mutex
    except Exception:
        evento = None
    Lector(evento)


if __name__ == "__main__":
    main()
