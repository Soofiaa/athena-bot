"""Íconos de habilidades de los héroes: de dónde salen y cómo se actualizan.

Se bajan de OverFast (la misma fuente pública que usa Athena) a la carpeta
de datos de la persona; el instalador no los trae. Quedan así:

    iconos/heroes.json    {"ana": {"rol": "apoyo", "iconos": ["https://…png"]}}
    iconos/<nombre>.png   un archivo por ícono; el nombre viene del servidor
                          y cambia cuando Blizzard cambia el dibujo

Con lo ya descargado el lector funciona sin internet. Las descargas no
llevan ningún dato de la persona.
"""

from __future__ import annotations

import io
import json
import os
import re
import time
import urllib.request
from pathlib import Path

from PIL import Image

OVERFAST = "https://overfast-api.tekrop.fr"
ROLES = {"tank": "tanque", "damage": "dano", "support": "apoyo"}
MINIMO = 40  # con menos héroes el lector aún se está preparando
DIA = 24 * 3600

# La lista viene de internet: solo https, y ningún nombre puede salirse de
# la carpeta de íconos.
_CLAVE = re.compile(r"[a-z0-9-]{1,40}")
_DIRECCION = re.compile(r"https://[\w.-]+(?:/[\w-]+)*/[\w-]{1,120}\.png", re.ASCII)


def archivo_de(url: str) -> str:
    return url.rsplit("/", 1)[1]


def leer_heroes(carpeta: Path) -> dict[str, dict]:
    try:
        heroes = json.loads((carpeta / "heroes.json").read_text(encoding="utf-8"))
        return {clave: ficha for clave, ficha in heroes.items()
                if ficha["rol"] in ROLES.values() and isinstance(ficha["iconos"], list)}
    except Exception:
        return {}


def _escribir(archivo: Path, datos: bytes) -> None:
    # Escribir aparte y renombrar: un corte a mitad de camino no deja un
    # archivo a medias que cuente como bueno.
    temporal = archivo.with_name(archivo.name + ".tmp")
    temporal.write_bytes(datos)
    temporal.replace(archivo)


def imagen_sana(datos: bytes) -> bool:
    """¿Se puede abrir entera? Una página de error o una descarga cortada no."""
    try:
        with Image.open(io.BytesIO(datos)) as imagen:
            imagen.load()
        return True
    except Exception:
        return False


def actualizar_iconos(destino: Path, version: str, progreso=None) -> bool:
    """Deja los íconos al día. True si alcanzan para que el lector funcione.

    Una vez al día mira la lista de héroes, así un héroe nuevo o un cambio
    de rol llega solo. Una vez por semana revisa además las habilidades de
    todos, por si Blizzard cambió alguna. `progreso(listos, total)` cuenta
    héroes y es opcional.
    """
    def pedir(url: str, maximo: int = 5_000_000) -> bytes:
        peticion = urllib.request.Request(
            url, headers={"User-Agent": f"AthenaLector/{version}"})
        with urllib.request.urlopen(peticion, timeout=20) as respuesta:
            return respuesta.read(maximo)

    def completo(ficha: dict) -> bool:
        return all((destino / archivo_de(url)).is_file() for url in ficha["iconos"])

    def alcanza() -> bool:
        return sum(map(completo, leer_heroes(destino).values())) >= MINIMO

    def edad(marca: str) -> float:
        try:
            return time.time() - (destino / marca).stat().st_mtime
        except OSError:
            return float("inf")

    try:
        if edad(".revisado") < DIA and alcanza():
            return True
        lista = {str(h.get("key")): ROLES[h["role"]] for h in json.loads(pedir(f"{OVERFAST}/heroes"))
                 if h.get("role") in ROLES and _CLAVE.fullmatch(str(h.get("key")))}
        if len(lista) < MINIMO:
            raise ValueError("lista de héroes incompleta")  # no borrar lo que ya sirve
        destino.mkdir(parents=True, exist_ok=True)
        anteriores, heroes, fallos = leer_heroes(destino), {}, 0
        semanal = 7 * DIA <= edad(".actualizado") < float("inf")
        for listos, (clave, rol) in enumerate(lista.items()):
            if progreso is not None:
                progreso(listos, len(lista))
            anterior = anteriores.get(clave)
            ficha = {"rol": rol, "iconos": anterior["iconos"]} if anterior else None
            try:
                if semanal or not ficha:
                    habilidades = json.loads(pedir(f"{OVERFAST}/heroes/{clave}"))["abilities"]
                    urls = list(dict.fromkeys(
                        str(h.get("icon")) for h in habilidades
                        if _DIRECCION.fullmatch(str(h.get("icon")))))
                    if not urls:
                        raise ValueError("héroe sin habilidades publicadas")
                    ficha = {"rol": rol, "iconos": urls}
                    time.sleep(0.2)  # son decenas de consultas: sin apurar al servidor
                for url in ficha["iconos"]:
                    if not (destino / archivo_de(url)).is_file():
                        datos = pedir(url)
                        if not imagen_sana(datos):
                            raise OSError("ícono dañado o a medias")
                        _escribir(destino / archivo_de(url), datos)
            except Exception:
                # Con lo de antes ese héroe se sigue reconociendo.
                fallos += 1
                if anterior and completo(anterior):
                    ficha = {"rol": rol, "iconos": anterior["iconos"]}
            if ficha:
                heroes[clave] = ficha
        if heroes != anteriores:
            _escribir(destino / "heroes.json", json.dumps(heroes, indent=1).encode())
        usados = {archivo_de(url) for ficha in heroes.values() for url in ficha["iconos"]}
        for archivo in destino.glob("*.png"):
            if archivo.name not in usados:
                archivo.unlink()
        if progreso is not None:
            progreso(len(lista) - fallos, len(lista))
        # Si faltó algo se reintenta pronto, pero solo eso: un héroe que
        # siempre falla no debe repetir la revisión semanal de todos.
        if not fallos:
            (destino / ".revisado").write_text("")
        if fallos < len(lista) / 2 and (semanal or edad(".actualizado") == float("inf")):
            (destino / ".actualizado").write_text("")
    except Exception:
        pass  # sin internet: se sigue con lo que haya
    return alcanza()
