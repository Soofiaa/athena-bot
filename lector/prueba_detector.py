"""Autoprueba del detector con los retratos oficiales reales.

Arma pantallas sintéticas pegando un retrato oficial donde iría el HUD
y verifica que la búsqueda automática de zona lo encuentra, que un menú
sin retrato no detecta nada y que el estabilizador exige dos lecturas.
Uso: python prueba_detector.py [carpeta-plantillas] [captura-real-hanzo.png]
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

from detector import (Deteccion, Estabilizador, buscar_zona, cargar_plantillas,
                      detectar, detectar_recorte, recortar)

# La consola de Windows en CI usa cp1252 y no puede imprimir ✓/✗:
# sin esto la autoprueba se cae con UnicodeEncodeError en GitHub Actions.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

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

    # Captura real del HUD (Hanzo, campo de tiros, 1920x1080): con el
    # detector anterior buscar_zona devolvía None (mejor Hanzo 0,44);
    # ahora debe dar dano/hanzo seguro (~0,67, segunda ~0,38). La
    # captura no va en el repo por tamaño; se pasa como argumento.
    if len(sys.argv) > 2:
        real = Image.open(sys.argv[2]).convert("RGB")
        encontrado = buscar_zona(real, plantillas)
        if encontrado and encontrado[1].heroe == "hanzo" and encontrado[1].segura:
            d = encontrado[1]
            print(f"✓ captura real: {d.rol}/{d.heroe} confianza "
                  f"{d.confianza:.2f} segunda {d.segunda:.2f}")
        else:
            fallas.append(f"captura real: {encontrado}")
            print(f"✗ captura real: {encontrado}")

    estabilizador = Estabilizador()
    ana = Deteccion("ana", "apoyo", 0.95, 0.10)
    nada = Deteccion(None, None, 0.10, 0.05)
    secuencia = [estabilizador.alimentar(d) for d in (ana, nada, ana, ana)]
    if secuencia != [None, None, None, ("apoyo", "ana")]:
        fallas.append(f"estabilizador: {secuencia}")
        print(f"✗ estabilizador: {secuencia}")
    else:
        print("✓ estabilizador exige dos lecturas seguidas")

    # Repetición de muerte / espectar: el rol fijado no cambia.
    fijado = Estabilizador()
    dva = Deteccion("dva", "tanque", 0.95, 0.10)
    kiriko = Deteccion("kiriko", "apoyo", 0.95, 0.10)
    for d in (ana, ana):
        fijado.alimentar(d)
    repeticion = [fijado.alimentar(dva) for _ in range(10)]
    vuelta = [fijado.alimentar(ana) for _ in range(2)]
    if set(repeticion + vuelta) != {("apoyo", "ana")}:
        fallas.append(f"repetición cambió el rol: {repeticion} {vuelta}")
        print("✗ repetición de muerte cambia el rol fijado")
    else:
        print("✓ repetición/espectar no cambia el rol fijado")

    # Cambio de héroe dentro del mismo rol: sí se detecta.
    cambio = [fijado.alimentar(kiriko) for _ in range(2)]
    if cambio[-1] != ("apoyo", "kiriko"):
        fallas.append(f"cambio mismo rol: {cambio}")
        print("✗ cambio de héroe en el mismo rol no se detecta")
    else:
        print("✓ cambio de héroe en el mismo rol se detecta")

    # Salir de la partida (20 s sin retrato) suelta el rol.
    for _ in range(20):
        fijado.alimentar(nada)
    nueva = [fijado.alimentar(dva) for _ in range(2)]
    if nueva[-1] != ("tanque", "dva"):
        fallas.append(f"tras menú no cambia de rol: {nueva}")
        print("✗ tras salir de la partida no cambia de rol")
    else:
        print("✓ tras salir de la partida el rol puede cambiar")

    # Cola abierta: otro rol sostenido 45 s también cambia.
    abierta = Estabilizador()
    for d in (ana, ana):
        abierta.alimentar(d)
    sostenido = [abierta.alimentar(dva) for _ in range(45)]
    if sostenido[43] != ("apoyo", "ana") or sostenido[-1] != ("tanque", "dva"):
        fallas.append("cola abierta: cambio sostenido incorrecto")
        print("✗ cola abierta no cambia tras 45 s sostenidos")
    else:
        print("✓ cola abierta cambia tras 45 s sostenidos")

    # Frecuencia adaptativa: los plazos se cuentan en segundos reales.
    # Sin retrato cada 2 s, el rol se suelta a los 20 s (10 lecturas).
    espaciado = Estabilizador()
    for d in (ana, ana):
        espaciado.alimentar(d)
    for _ in range(9):
        espaciado.alimentar(nada, segundos=2.0)
    if espaciado.actual != ("apoyo", "ana"):
        fallas.append("desbloqueo espaciado: soltó antes de 20 s")
        print("✗ desbloqueo con lecturas cada 2 s suelta antes de tiempo")
    else:
        espaciado.alimentar(nada, segundos=2.0)
        if espaciado.actual is not None:
            fallas.append("desbloqueo espaciado: no soltó a los 20 s")
            print("✗ desbloqueo con lecturas cada 2 s no suelta a los 20 s")
        else:
            print("✓ desbloqueo a los 20 s con lecturas cada 2 s")

    # Captura solo de la zona (bbox): detectar_recorte calza igual.
    if len(sys.argv) > 2:
        real = Image.open(sys.argv[2]).convert("RGB")
        encontrado = buscar_zona(real, plantillas)
        if encontrado:
            zona, _ = encontrado
            directa = detectar_recorte(recortar(real, zona), plantillas)
            if directa.segura and directa.heroe == "hanzo":
                print(f"✓ recorte bbox: {directa.rol}/{directa.heroe} "
                      f"confianza {directa.confianza:.2f}")
            else:
                fallas.append(f"recorte bbox: {directa}")
                print(f"✗ recorte bbox: {directa}")

    if fallas:
        print("RESULTADO: fallas:", "; ".join(fallas))
        return 1
    print("RESULTADO: todo pasa")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
