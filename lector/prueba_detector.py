"""Autoprueba del detector con los retratos oficiales reales.

Arma pantallas sintéticas pegando un retrato oficial donde iría el HUD
y verifica que la búsqueda automática de zona lo encuentra, que un menú
sin retrato no detecta nada y que el estabilizador exige dos lecturas.
Uso: python prueba_detector.py [carpeta-plantillas]
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

from detector import Deteccion, Estabilizador, buscar_zona, cargar_plantillas, detectar

CARPETA = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent / "plantillas"


def pantalla_con(plantilla: Path, ancho=1920, alto=1080, escala=0.125, x_frac=0.015):
    pantalla = Image.new("RGB", (ancho, alto), (24, 32, 48))
    retrato = Image.open(plantilla).convert("RGBA")
    lado = int(alto * escala)
    retrato = retrato.resize((lado, lado))
    x = int(ancho * x_frac)
    y = alto - lado - int(alto * 0.01)
    pantalla.paste(retrato, (x, y), retrato)
    return pantalla


def main() -> int:
    plantillas = cargar_plantillas(CARPETA)
    print(f"Plantillas: {len(plantillas)}")
    fallas = []

    casos = [
        ("apoyo__ana.png", "apoyo", "ana", {}),
        ("tanque__dva.png", "tanque", "dva", {"escala": 0.10}),
        ("dano__tracer.png", "dano", "tracer", {"escala": 0.15, "x_frac": 0.03}),
        ("apoyo__kiriko.png", "apoyo", "kiriko", {"ancho": 2560, "alto": 1440}),
    ]
    for archivo, rol, heroe, opciones in casos:
        pantalla = pantalla_con(CARPETA / archivo, **opciones)
        encontrado = buscar_zona(pantalla, plantillas)
        if not encontrado:
            fallas.append(f"{archivo}: la búsqueda automática no encontró zona")
            print(f"✗ {archivo}: sin zona")
            continue
        zona, deteccion = encontrado
        ok = deteccion.rol == rol and deteccion.heroe == heroe and deteccion.segura
        print(f"{'✓' if ok else '✗'} {archivo}: {deteccion.rol}/{deteccion.heroe} "
              f"confianza {deteccion.confianza:.2f} segunda {deteccion.segunda:.2f} zona {zona}")
        if not ok:
            fallas.append(f"{archivo}: detectó {deteccion.rol}/{deteccion.heroe}")
        # Con la zona encontrada, la detección directa también acierta.
        directa = detectar(pantalla, plantillas, zona)
        if not (directa.segura and directa.heroe == heroe):
            fallas.append(f"{archivo}: detección directa en la zona no segura")

    menu = Image.new("RGB", (1920, 1080), (24, 32, 48))
    if buscar_zona(menu, plantillas) is not None:
        fallas.append("menú sin retrato detectó algo")
        print("✗ menú sin retrato detectó algo")
    else:
        print("✓ menú sin retrato: no detecta")

    estabilizador = Estabilizador()
    ana = Deteccion("ana", "apoyo", 0.95, 0.10)
    nada = Deteccion(None, None, 0.10, 0.05)
    secuencia = [estabilizador.alimentar(d) for d in (ana, nada, ana, ana)]
    if secuencia != [None, None, None, ("apoyo", "ana")]:
        fallas.append(f"estabilizador: {secuencia}")
        print(f"✗ estabilizador: {secuencia}")
    else:
        print("✓ estabilizador exige dos lecturas seguidas")

    if fallas:
        print("RESULTADO: fallas:", "; ".join(fallas))
        return 1
    print("RESULTADO: todo pasa")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
