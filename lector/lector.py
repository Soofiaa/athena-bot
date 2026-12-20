"""Athena Lector: pone la insignia de tu rol en vivo, automático.

Programa opcional para personas con el overlay de Athena autorizado.
Mira solo la esquina del retrato de tu héroe en tu pantalla, reconoce
qué héroe juegas y le avisa a Athena solo héroe y rol. Ninguna captura
sale de tu computador: se procesa aquí y se descarta. No toca el juego
(ni memoria, ni teclas, ni clics).

Primera vez: muestra un código y la persona lo aprueba en Discord con
/overlay lector. Después parte solo con Windows y funciona solo en
cada partida, sin apretar nada.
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

from detector import Deteccion, Estabilizador, buscar_zona, cargar_plantillas, detectar

SERVIDOR = "https://hpprodesk.tail0d9c6c.ts.net"
ROLES_ATHENA = {"tanque": "tank", "dano": "damage", "apoyo": "support"}
VERSION = "1.0.0"

TEXTOS = {
    "es": {
        "titulo": "Athena · Lector de rol en vivo",
        "vincular_titulo": "Falta un paso: vincular con tu Discord",
        "vincular_pasos": (
            "1. En Discord escribe /overlay lector\n"
            "2. Elige «Vincular con código»\n"
            "3. Pega este código:"
        ),
        "copiar": "Copiar código",
        "copiado": "Código copiado. Pégalo en Discord.",
        "esperando": "Esperando que apruebes el código en Discord…",
        "sin_conexion": "Sin conexión con Athena. Reintentando solo…",
        "jugando": "{heroe} · {rol}",
        "roles": {"tanque": "Tanque", "dano": "Daño", "apoyo": "Apoyo"},
        "buscando": "Buscando tu héroe en pantalla…",
        "buscando_detalle": "Entra a una partida o al campo de práctica: tu insignia sigue tu rol sola.",
        "conectado": "Conectado a Athena. Tu insignia sigue tu rol en vivo, automático en cada partida.",
        "pausado": "En pausa. Tu overlay usa el rol de siempre.",
        "pausar": "Pausar",
        "reanudar": "Reanudar",
        "desvincular": "Desvincular",
        "salir": "Salir",
        "mostrar": "Mostrar",
        "revocado": "Tu acceso al overlay venció o fue apagado. Si renuevas, vincula de nuevo con el código nuevo.",
        "privacidad": "Solo mira la esquina del retrato de tu héroe y avisa héroe y rol. No manda capturas, no graba tu pantalla, no lee tus archivos ni toca el juego. Código abierto en GitHub (Athena, carpeta lector).",
    },
    "en": {
        "titulo": "Athena · Live role reader",
        "vincular_titulo": "One step left: link with your Discord",
        "vincular_pasos": (
            "1. In Discord type /overlay reader\n"
            "2. Pick “Link with code”\n"
            "3. Paste this code:"
        ),
        "copiar": "Copy code",
        "copiado": "Code copied. Paste it in Discord.",
        "esperando": "Waiting for you to approve the code in Discord…",
        "sin_conexion": "No connection to Athena. Retrying by itself…",
        "jugando": "{heroe} · {rol}",
        "roles": {"tanque": "Tank", "dano": "Damage", "apoyo": "Support"},
        "buscando": "Looking for your hero on screen…",
        "buscando_detalle": "Join a match or the practice range: your badge follows your role by itself.",
        "conectado": "Connected to Athena. Your badge follows your role live, automatically in every match.",
        "pausado": "Paused. Your overlay uses the usual role.",
        "pausar": "Pause",
        "reanudar": "Resume",
        "desvincular": "Unlink",
        "salir": "Quit",
        "mostrar": "Show",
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


def carpeta_plantillas_incluidas() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys._MEIPASS) / "plantillas"  # type: ignore[attr-defined]
    return Path(__file__).resolve().parent / "plantillas"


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


def actualizar_plantillas(destino: Path) -> None:
    """Baja los retratos oficiales de OverFast si faltan o pasó una semana.

    Así un héroe nuevo aparece solo, sin reinstalar nada.
    """
    marca = destino / ".actualizado"
    try:
        if marca.exists() and time.time() - marca.stat().st_mtime < 7 * 24 * 3600 \
                and len(list(destino.glob("*.png"))) >= 40:
            return
        peticion = urllib.request.Request(
            "https://overfast-api.tekrop.fr/heroes?locale=es-es",
            headers={"User-Agent": f"AthenaLector/{VERSION}"},
        )
        with urllib.request.urlopen(peticion, timeout=20) as respuesta:
            heroes = json.loads(respuesta.read())
        roles = {"tank": "tanque", "damage": "dano", "support": "apoyo"}
        destino.mkdir(parents=True, exist_ok=True)
        for heroe in heroes:
            rol = roles.get(heroe.get("role", ""))
            if not rol or not heroe.get("portrait") or not heroe.get("key"):
                continue
            archivo = destino / f"{rol}__{heroe['key']}.png"
            if archivo.exists():
                continue
            with urllib.request.urlopen(heroe["portrait"], timeout=20) as imagen:
                archivo.write_bytes(imagen.read())
        marca.write_text(str(int(time.time())), encoding="utf-8")
    except Exception:
        pass  # con las plantillas incluidas alcanza para seguir


class Lector:
    def __init__(self) -> None:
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
        self.plantillas = None
        self._cargar_plantillas()

        self.ventana = tk.Tk()
        self.ventana.title(self.t["titulo"])
        self.ventana.resizable(False, False)
        self.ventana.protocol("WM_DELETE_WINDOW", self._ocultar)
        self.estado = tk.Label(self.ventana, text="…", font=("Segoe UI", 17, "bold"),
                               padx=20, pady=12, wraplength=420, justify="center")
        self.estado.pack()
        self.detalle = tk.Label(self.ventana, text="", font=("Segoe UI", 10),
                                padx=20, wraplength=420, justify="center")
        self.detalle.pack()
        self.etiqueta_codigo = tk.Label(self.ventana, text="", font=("Consolas", 26, "bold"),
                                        padx=20, pady=8)
        self.etiqueta_codigo.pack()
        fila = tk.Frame(self.ventana, padx=12, pady=10)
        fila.pack()
        self.boton_copiar = tk.Button(fila, text=self.t["copiar"], command=self._copiar_codigo)
        self.boton_pausa = tk.Button(fila, text=self.t["pausar"], command=self._alternar_pausa)
        self.boton_desvincular = tk.Button(fila, text=self.t["desvincular"], command=self._desvincular)
        self.boton_salir = tk.Button(fila, text=self.t["salir"], command=self._salir)
        tk.Label(self.ventana, text=self.t["privacidad"], font=("Segoe UI", 8),
                 padx=20, pady=10, wraplength=420, justify="center").pack()
        self._refrescar_botones()
        self._iniciar_bandeja()

        threading.Thread(target=self._actualizar_plantillas_en_fondo, daemon=True).start()
        if self.config.get("clave"):
            self._mostrar_buscando()
        else:
            self._iniciar_vinculacion()
        self.ventana.after(1000, self._ciclo)
        self.ventana.mainloop()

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
        descargadas = self.datos / "plantillas"
        carpeta = descargadas if len(list(descargadas.glob("*.png"))) >= 40 \
            else carpeta_plantillas_incluidas()
        try:
            self.plantillas = cargar_plantillas(carpeta)
        except Exception:
            self.plantillas = None

    def _actualizar_plantillas_en_fondo(self) -> None:
        actualizar_plantillas(self.datos / "plantillas")
        self._cargar_plantillas()

    # ---------- ventana ----------
    def _refrescar_botones(self) -> None:
        for boton in (self.boton_copiar, self.boton_pausa,
                      self.boton_desvincular, self.boton_salir):
            boton.pack_forget()
        if self.config.get("clave"):
            self.boton_pausa.pack(side="left", padx=4)
            self.boton_desvincular.pack(side="left", padx=4)
        else:
            self.boton_copiar.pack(side="left", padx=4)
        self.boton_salir.pack(side="left", padx=4)
        self.boton_pausa.config(text=self.t["reanudar"] if self.pausado else self.t["pausar"])

    def _mostrar_buscando(self) -> None:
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
            import pystray
            from PIL import Image, ImageDraw

            imagen = Image.new("RGB", (64, 64), (10, 15, 30))
            dibujo = ImageDraw.Draw(imagen)
            dibujo.ellipse((14, 14, 50, 50), fill=(244, 123, 32))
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
        try:
            if self.config.get("clave") and not self.pausado and self.plantillas:
                self._detectar_una_vez()
        except Exception:
            pass  # un error de lectura no bota el programa
        self.ventana.after(1000, self._ciclo)

    def _detectar_una_vez(self) -> None:
        captura = ImageGrab.grab().convert("RGB")
        ancho, alto = captura.size
        zona = self._zona(ancho, alto)
        deteccion = detectar(captura, self.plantillas, zona) if zona else None
        if deteccion is None or not deteccion.segura:
            self.sin_detectar += 1
            # Sin zona conocida o sin calce: buscarla sola, sin apurar la CPU.
            if self.sin_detectar >= 3 and time.time() - self.ultima_busqueda >= 5:
                self.ultima_busqueda = time.time()
                encontrado = buscar_zona(captura, self.plantillas)
                if encontrado:
                    zona, deteccion = encontrado
                    self._guardar_zona(ancho, alto, zona)
                    self.sin_detectar = 0
                else:
                    # Sin retrato seguro: contar el rato fuera de
                    # partida para soltar el rol fijado.
                    self.estabilizador.alimentar(Deteccion(None, None, 0.0, 0.0))
                    return
            else:
                self.estabilizador.alimentar(Deteccion(None, None, 0.0, 0.0))
                return
        else:
            self.sin_detectar = 0
        actual = self.estabilizador.alimentar(deteccion)
        if actual:
            rol, heroe = actual
            nombre = heroe.replace("-", " ").title()
            self.estado.config(text=self.t["jugando"].format(
                heroe=nombre, rol=self.t["roles"][rol]))
            self.detalle.config(text=self.t["conectado"])
            self._avisar(rol, heroe)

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
    # Una sola copia corriendo: si ya está abierto, no abrir otra ventana.
    try:
        mutex = ctypes.windll.kernel32.CreateMutexW(None, False, "AthenaLector")  # type: ignore[attr-defined]
        if ctypes.windll.kernel32.GetLastError() == 183:  # ERROR_ALREADY_EXISTS
            return
        _ = mutex
    except Exception:
        pass
    Lector()


if __name__ == "__main__":
    main()
