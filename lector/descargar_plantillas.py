"""Baja los íconos de habilidades de OverFast, solo para pruebas.

Herramienta de desarrollo: sirve para probar el detector en local o en
CI (prueba_detector.py). Los íconos NO se empaquetan en el instalador; el
lector los descarga solo en su primer arranque a la carpeta de datos del
usuario, con este mismo código (iconos.py).

Uso: python descargar_plantillas.py [carpeta]
"""

from __future__ import annotations

import sys
from pathlib import Path

from iconos import actualizar_iconos, leer_heroes


def main() -> int:
    destino = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent / "iconos"
    listo = actualizar_iconos(destino, "build")
    print(f"Íconos de {len(leer_heroes(destino))} héroes en {destino}")
    return 0 if listo else 1


if __name__ == "__main__":
    raise SystemExit(main())
