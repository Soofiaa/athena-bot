"""Baja los retratos de héroes de OverFast, solo para pruebas.

Herramienta de desarrollo: sirve para probar el detector en local o en
CI (prueba_detector.py). Los retratos NO se empaquetan en el
instalador; el lector los descarga solo en su primer arranque a la
carpeta de datos del usuario.

Uso: python descargar_plantillas.py [carpeta]
"""

from __future__ import annotations

import json
import sys
import urllib.request
from pathlib import Path

ROLES = {"tank": "tanque", "damage": "dano", "support": "apoyo"}


def main() -> int:
    destino = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent / "plantillas"
    destino.mkdir(parents=True, exist_ok=True)
    peticion = urllib.request.Request(
        "https://overfast-api.tekrop.fr/heroes?locale=es-es",
        headers={"User-Agent": "AthenaLector-build"},
    )
    with urllib.request.urlopen(peticion, timeout=30) as respuesta:
        heroes = json.loads(respuesta.read())
    bajados = 0
    for heroe in heroes:
        rol = ROLES.get(heroe.get("role", ""))
        if not rol or not heroe.get("portrait") or not heroe.get("key"):
            continue
        archivo = destino / f"{rol}__{heroe['key']}.png"
        with urllib.request.urlopen(heroe["portrait"], timeout=30) as imagen:
            archivo.write_bytes(imagen.read())
        bajados += 1
    print(f"Plantillas bajadas: {bajados} en {destino}")
    return 0 if bajados >= 40 else 1


if __name__ == "__main__":
    raise SystemExit(main())
