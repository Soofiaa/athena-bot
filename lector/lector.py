"""Athena Lector: pone la insignia de tu rol en vivo, automático.

Programa opcional para personas con el overlay de Athena autorizado.
Mira solo la franja de tus habilidades (abajo a la derecha), reconoce
qué héroe juegas y le avisa a Athena solo héroe y rol. Ninguna captura
sale de tu computador: se procesa aquí y se descarta. No toca el juego
(ni memoria, ni teclas, ni clics).

Primera vez: muestra un código y la persona lo aprueba en Discord con
/overlay lector. Después se abre a mano desde el menú Inicio antes de
jugar y funciona solo en cada partida, sin apretar nada. No parte con
Windows. Solo captura cuando Overwatch está en primer plano.
"""

from __future__ import annotations

import ctypes
import io
import json
import locale
import os
import threading
import time
import urllib.request
from pathlib import Path

from PIL import Image

import windows
from detector import Estabilizador, caja_habilidades, cargar_iconos, detectar
from iconos import MINIMO, actualizar_iconos, leer_heroes

SERVIDOR = "https://hpprodesk.tail0d9c6c.ts.net"
ROLES_ATHENA = {"tanque": "tank", "dano": "damage", "apoyo": "support"}
VERSION = "1.4.0"

# Athena guarda el último rol sin vencimiento, así que basta avisar los
# cambios. El aviso repetido solo sirve para enterarse de que el acceso
# venció; si un envío falla se reintenta antes.
SEGUNDOS_REPETIR_AVISO = 300
SEGUNDOS_REINTENTO = 20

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
        "preparando": "Preparando… descargando íconos de habilidades",
        "preparando_detalle": "Esto pasa una sola vez y necesita internet. Cuando termine, el lector queda listo y funciona solo.",
        "preparando_progreso": "{bajados} de {total} héroes",
        "sin_internet": "Sin internet para bajar los íconos. Reintentando solo…",
        "conectado": "Conectado a Athena. Tu insignia sigue tu rol en vivo, automático en cada partida.",
        "pausado": "En pausa. Tu overlay usa el rol de siempre.",
        "pausar": "Pausar",
        "reanudar": "Reanudar",
        "desvincular": "Desvincular",
        "salir": "Salir",
        "mostrar": "Mostrar",
        "esconder": "Esconder",
        "conectado_pildora": "● Conectado",
        "cerrar_nota": "Puedes cerrar esta ventana con la X. El lector sigue trabajando desde su ícono junto al reloj (si no lo ves, está en la flechita ^). Clic derecho en ese ícono → Mostrar para verlo, o Salir para cerrarlo de verdad. No parte con Windows: ábrelo desde el menú Inicio cuando vayas a jugar.",
        "pie": "Solo miro los íconos de tus habilidades en tu PC. No mando capturas.",
        "revocado": "Tu acceso al overlay venció o fue apagado. Si renuevas, vincula de nuevo con el código nuevo.",
        "privacidad": "Solo mira la franja de tus habilidades y avisa héroe y rol. No manda capturas, no graba tu pantalla, no lee tus archivos ni toca el juego. Código abierto en GitHub (Athena, carpeta lector).",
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
        "preparando": "Getting ready… downloading ability icons",
        "preparando_detalle": "This happens only once and needs internet. When it finishes, the reader is ready and works by itself.",
        "preparando_progreso": "{bajados} of {total} heroes",
        "sin_internet": "No internet to download the icons. Retrying by itself…",
        "conectado": "Connected to Athena. Your badge follows your role live, automatically in every match.",
        "pausado": "Paused. Your overlay uses the usual role.",
        "pausar": "Pause",
        "reanudar": "Resume",
        "desvincular": "Unlink",
        "salir": "Quit",
        "mostrar": "Show",
        "esconder": "Hide",
        "conectado_pildora": "● Connected",
        "cerrar_nota": "You can close this window with the X. The reader keeps working from its icon next to the clock (if you do not see it, look under the ^ arrow). Right-click that icon → Show to see it, or Quit to really close it. It does not start with Windows: open it from the Start menu when you are going to play.",
        "pie": "I only look at your ability icons on your PC. I send no screenshots.",
        "revocado": "Your overlay access expired or was turned off. If you renew, link again with the new code.",
        "privacidad": "It only looks at your ability icon strip and reports hero and role. No screenshots, no screen recording, no file reading, and it does not touch the game. Open code on GitHub (Athena, lector folder).",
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
            datos = json.loads(respuesta.read() or b"{}")
            return respuesta.status, datos if isinstance(datos, dict) else {}
    except urllib.error.HTTPError as error:
        return error.code, {}


class Lector:
    def __init__(self, evento_mostrar=None) -> None:
        self._evento_mostrar = evento_mostrar
        import tkinter as tk

        self.tk = tk
        self.datos = carpeta_datos()
        self.config = self._cargar_config()
        self.idioma = self.config.get("idioma")
        if self.idioma not in TEXTOS:
            self.idioma = idioma_sistema()
        self.t = TEXTOS[self.idioma]
        self.pausado = False
        self.codigo: str | None = None
        self.estabilizador = Estabilizador()
        self.ultimo_aviso: tuple[str, str] | None = None
        self.proximo_envio = 0.0
        self.enviando = False
        self.rechazos_seguidos = 0
        self.intervalo = 1.0  # segundos entre lecturas, adaptativo
        self._vinculacion = 0  # número del intento de vinculación en curso
        self.icono = None
        self._limpiar_version_anterior()
        self._cargar_iconos()

        # Maqueta «Cielo Athena»: fondo cielo claro degradado, texto azul
        # noche, acento celeste, logo real y píldora verde de conectado.
        CIELO = "#dff1ff"
        NOCHE = "#10233f"
        ACENTO = "#0877b8"
        self.ventana = tk.Tk()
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
                 fg=NOCHE, bg="#ffffff", wraplength=370,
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

        threading.Thread(target=self._actualizar_iconos_en_fondo, daemon=True).start()
        if self.config.get("clave"):
            self._mostrar_buscando()
        else:
            self._iniciar_vinculacion()
        self.ventana.after(1000, self._ciclo)
        if self._evento_mostrar:
            threading.Thread(target=self._escuchar_pedidos, daemon=True).start()
        self.ventana.mainloop()

    def _escuchar_pedidos(self) -> None:
        # Abrirlo desde el menú Inicio con una copia ya corriendo
        # escondida: esa copia avisa por un evento de Windows y esta
        # ventana se muestra, sin abrir un segundo lector.
        while windows.esperar_evento(self._evento_mostrar):
            self.ventana.after(0, self._mostrar)

    # ---------- configuración e íconos ----------
    def _cargar_config(self) -> dict:
        try:
            config = json.loads((self.datos / "config.json").read_text(encoding="utf-8"))
            return config if isinstance(config, dict) else {}
        except Exception:
            return {}

    def _guardar_config(self) -> None:
        # Escribir aparte y renombrar: cerrar el programa justo aquí no
        # puede dejar la config a medias (se perdería la vinculación).
        try:
            temporal = self.datos / "config.json.tmp"
            temporal.write_text(json.dumps(self.config, indent=2), encoding="utf-8")
            temporal.replace(self.datos / "config.json")
        except OSError:
            pass  # disco lleno o bloqueado: sigue funcionando en esta sesión

    def _limpiar_version_anterior(self) -> None:
        # Hasta la 1.3 se comparaba el retrato: esos archivos y la zona
        # calibrada ya no se usan. Solo se borra lo que creó el lector.
        viejos = self.datos / "plantillas"
        for archivo in [*viejos.glob("*.png"), viejos / ".actualizado"]:
            try:
                archivo.unlink(missing_ok=True)
            except OSError:
                pass
        try:
            viejos.rmdir()
        except OSError:
            pass  # no existe o tiene algo ajeno
        if self.config.pop("zonas", None) is not None:
            self._guardar_config()

    def _cargar_iconos(self) -> None:
        # Solo los descargados en la carpeta de datos: el instalador no
        # trae íconos. Con muy pocos, el lector aún se está preparando.
        carpeta = self.datos / "iconos"
        danados: list[Path] = []
        iconos = cargar_iconos(carpeta, danados)
        for archivo in danados:
            try:
                # Sin él ni la marca diaria, se vuelve a bajar.
                archivo.unlink(missing_ok=True)
                (carpeta / ".revisado").unlink(missing_ok=True)
            except OSError:
                pass
        self.iconos = iconos if len(iconos) >= MINIMO else None

    def _actualizar_iconos_en_fondo(self) -> None:
        carpeta = self.datos / "iconos"

        def progreso(listos: int, total: int) -> None:
            self.ventana.after(0, self._mostrar_preparando, listos, total)

        # Primer arranque (o descarga que quedó a medias): bajar todo,
        # reintentando solo con espera creciente hasta lograrlo.
        espera = 10.0
        while not self.iconos:
            self.ventana.after(0, self._mostrar_preparando)
            if actualizar_iconos(carpeta, VERSION, progreso):
                self._cargar_iconos()
            if self.iconos:
                self.ventana.after(0, self._iconos_descargados)
                break
            self.ventana.after(0, self._mostrar_preparando, None, None, True)
            time.sleep(espera)
            espera = min(espera * 2, 60.0)
        # Después, en silencio: un héroe nuevo llega solo, aunque el lector
        # quede abierto por días. Solo usa internet si pasó un día.
        while True:
            antes = leer_heroes(carpeta), len(list(carpeta.glob("*.png")))
            actualizar_iconos(carpeta, VERSION)
            if (leer_heroes(carpeta), len(list(carpeta.glob("*.png")))) != antes:
                self._cargar_iconos()
            time.sleep(3600)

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

    def _iconos_descargados(self) -> None:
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
        if not self.iconos:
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

    def _olvidar_clave(self) -> None:
        self.config.pop("clave", None)
        self._guardar_config()
        self.estabilizador = Estabilizador()
        self.ultimo_aviso = None
        self.rechazos_seguidos = 0

    def _desvincular(self) -> None:
        self._olvidar_clave()
        self._iniciar_vinculacion()

    def _mostrar(self) -> None:
        self.ventana.deiconify()
        self.ventana.lift()
        # Un instante «siempre encima»: así queda delante aunque Windows
        # no le entregue el foco.
        self.ventana.attributes("-topmost", True)
        self.ventana.after(200, lambda: self.ventana.attributes("-topmost", False))
        self.ventana.focus_force()

    def _ocultar(self) -> None:
        if self.icono:
            self.ventana.withdraw()
        else:
            self.ventana.iconify()  # sin ícono, esconderla la dejaría inalcanzable

    def _salir(self) -> None:
        # Desde la bandeja esto corre en el hilo de pystray: aquí no se
        # puede tocar la ventana. Destruirla desde ese hilo lo dejaba
        # esperando para siempre, con el proceso vivo sin ventana.
        try:
            if self.icono:
                self.icono.visible = False  # si no, el ícono queda pintado
        finally:
            os._exit(0)

    def _iniciar_bandeja(self) -> None:
        try:
            import base64

            import pystray

            imagen = Image.open(io.BytesIO(
                base64.b64decode(LOGO_PNG_B64))).convert("RGBA")
            menu = pystray.Menu(
                pystray.MenuItem(lambda item: self.t["mostrar"],
                                 lambda icono, item: self.ventana.after(0, self._mostrar),
                                 default=True),
                pystray.MenuItem(lambda item: self.t["salir"],
                                 lambda icono, item: self._salir()),
            )
            icono = pystray.Icon("athena-lector", imagen, self.t["titulo"], menu)
            icono.run_detached()
            self.icono = icono
        except Exception:
            pass  # sin bandeja, la ventana se minimiza como cualquier otra

    # ---------- vinculación ----------
    def _iniciar_vinculacion(self, aviso: str = "") -> None:
        # Sin vincular la ventana tiene que verse: ahí va el código.
        # Esto también lo despierta si el acceso se cortó escondido.
        self.ventana.deiconify()
        self.codigo = None
        self._vinculacion += 1
        self.estado.config(text=self.t["vincular_titulo"])
        self._mostrar_codigo("…", aviso)
        self._refrescar_botones()
        threading.Thread(target=self._vincular_en_fondo,
                         args=(self._vinculacion, aviso), daemon=True).start()

    def _mostrar_codigo(self, codigo: str, aviso: str = "") -> None:
        if self.config.get("clave"):
            return
        self.etiqueta_codigo.config(text=codigo)
        pasos = self.t["vincular_pasos"]
        self.detalle.config(text=f"{self.t[aviso]}\n\n{pasos}" if aviso else pasos)

    def _vincular_en_fondo(self, intento: int, aviso: str) -> None:
        """Pide un código y espera la aprobación. Si el código vence, pide
        otro sin volver a abrir la ventana."""
        espera = 10
        while intento == self._vinculacion:
            try:
                estado, datos = pedir_json("/lector/vincular/iniciar")
            except Exception:
                estado, datos = 0, {}
            codigo, secreto = datos.get("codigo"), datos.get("secreto")
            if estado != 200 or not codigo or not secreto:
                self.ventana.after(0, lambda: self.detalle.config(text=self.t["sin_conexion"]))
                time.sleep(espera)
                espera = min(espera * 2, 60)
                continue
            espera = 10
            self.codigo = codigo
            self.ventana.after(0, self._mostrar_codigo, codigo, aviso)
            respuesta = self._esperar_aprobacion(secreto, intento)
            if respuesta.get("estado") == "ok":
                self.ventana.after(0, self._vinculado, respuesta)
                return
            if respuesta.get("estado") == "sin-acceso":
                aviso = "revocado"

    def _esperar_aprobacion(self, secreto: str, intento: int) -> dict:
        while intento == self._vinculacion:
            time.sleep(3)
            try:
                _, datos = pedir_json("/lector/vincular/estado", {"secreto": secreto})
            except Exception:
                continue
            if datos.get("estado") == "ok" and datos.get("clave"):
                return datos
            if datos.get("estado") in ("vencido", "sin-acceso"):
                return datos
        return {}

    def _vinculado(self, datos: dict) -> None:
        self.config["clave"] = datos["clave"]
        if datos.get("idioma") in TEXTOS:
            self.config["idioma"] = self.idioma = datos["idioma"]
            self.t = TEXTOS[self.idioma]
        self._guardar_config()
        self.codigo = None
        self.ventana.title(self.t["titulo"])
        self.boton_copiar.config(text=self.t["copiar"])
        self.boton_desvincular.config(text=self.t["desvincular"])
        self.boton_salir.config(text=self.t["salir"])
        if self.icono:
            self.icono.update_menu()  # el idioma pudo cambiar
        self._mostrar_buscando()
        if self.iconos:
            self.detalle.config(text=self.t["conectado"])

    # ---------- detección y aviso ----------
    def _ciclo(self) -> None:
        # Frecuencia adaptativa para no entorpecer el gameplay:
        # se mira cada 2 s, y cada 1 s solo mientras se confirma un héroe
        # recién visto. Sin Overwatch en primer plano no se captura nada
        # y se revisa cada 3 s.
        espera_ms = 1000
        try:
            if self.config.get("clave") and not self.pausado and self.iconos:
                espera_ms = 3000
                area = windows.area_de_overwatch()
                if area:
                    espera_ms = int(self._detectar_una_vez(area) * 1000)
        except Exception:
            pass  # un error de lectura no bota el programa
        self.ventana.after(espera_ms, self._ciclo)

    def _detectar_una_vez(self, area: tuple[int, int, int, int]) -> float:
        """Una lectura. Devuelve los segundos hasta la próxima.

        `area` es dónde está el juego: (x, y, ancho, alto) en pantalla."""
        x, y, ancho, alto = area
        x0, y0, x1, y1 = caja_habilidades(ancho, alto)
        # Solo ese pedacito, nunca la pantalla completa.
        recorte = windows.capturar(x + x0, y + y0, x1 - x0, y1 - y0)
        deteccion = detectar(recorte, (ancho, alto), self.iconos)
        actual = self.estabilizador.alimentar(deteccion, self.intervalo)
        if actual:
            rol, heroe = actual
            nombre = heroe.replace("-", " ").title()
            rol_txt = " ".join(self.t["roles"][rol].upper())
            self.estado.config(text=f"{nombre}\n{rol_txt}")
            self.detalle.config(text=self.t["conectado"])
            self._avisar(rol, heroe)
        confirmando = deteccion.segura and (deteccion.rol, deteccion.heroe) != actual
        self.intervalo = 1.0 if confirmando else 2.0
        return self.intervalo

    def _avisar(self, rol: str, heroe: str) -> None:
        # Un envío a la vez: con el servidor lento no se acumulan hilos ni
        # llega un rol viejo después del nuevo.
        ahora = time.monotonic()
        if self.enviando or ((rol, heroe) == self.ultimo_aviso and ahora < self.proximo_envio):
            return
        self.enviando = True
        self.ultimo_aviso = (rol, heroe)
        self.proximo_envio = ahora + SEGUNDOS_REINTENTO
        threading.Thread(target=self._enviar, args=(self.config.get("clave"), rol, heroe),
                         daemon=True).start()

    def _enviar(self, clave: str, rol: str, heroe: str) -> None:
        try:
            estado, _ = pedir_json(f"/lector/{clave}",
                                   {"hero": heroe, "role": ROLES_ATHENA[rol]})
            if estado == 404:
                # Acceso vencido o lector apagado desde Discord. Solo se
                # desvincula tras 3 rechazos seguidos: un 404 transitorio
                # (reinicio del servidor, red) no debe obligar a vincular
                # de nuevo.
                self.rechazos_seguidos += 1
                if self.rechazos_seguidos >= 3:
                    self.ventana.after(0, self._acceso_cortado, clave)
            elif estado == 200:
                self.rechazos_seguidos = 0
                self.proximo_envio = time.monotonic() + SEGUNDOS_REPETIR_AVISO
        except Exception:
            pass  # sin conexión: Athena mantiene el último rol y se reintenta
        finally:
            self.enviando = False

    def _acceso_cortado(self, clave: str) -> None:
        if self.config.get("clave") != clave:
            return  # respuesta atrasada de una clave que ya no se usa
        self._olvidar_clave()
        self._iniciar_vinculacion("revocado")


def main() -> None:
    # Una sola copia corriendo. Si ya está abierto escondido y la
    # persona lo abre de nuevo (menú Inicio), se le pide a esa copia que
    # muestre su ventana en vez de abrir un segundo lector.
    primera, evento = windows.instancia_unica()
    if primera:
        Lector(evento)


if __name__ == "__main__":
    main()
