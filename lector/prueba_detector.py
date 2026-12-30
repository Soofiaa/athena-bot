"""Autoprueba del detector con los íconos oficiales y capturas reales.

- Capturas reales: capturas_prueba/<rol>__<heroe>__<caso>.png es el pedacito
  de pantalla que mira el lector, recortado de una captura 1920x1080.
- Simuladas: tarjetas de cada héroe dibujadas como las del HUD real. Miden si
  los íconos se confunden entre sí; no reemplazan a las capturas reales.
Uso: python prueba_detector.py [carpeta-iconos] [captura-completa-sin-hud.png ...]
"""

from __future__ import annotations

import sys
import unittest
from functools import lru_cache
from pathlib import Path

import detector  # antes que numpy: fija sus hilos
import numpy as np
from detector import Deteccion, Estabilizador, Iconos, caja_habilidades, cargar_iconos, detectar
from hud_de_prueba import dibujar_tarjetas
from PIL import Image

# La consola de Windows en CI usa cp1252 y no puede imprimir ✓/✗.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

AQUI = Path(__file__).parent
CARPETA = AQUI / "iconos"
SIN_HUD: list[str] = []
REALES = sorted((AQUI / "capturas_prueba").glob("*.png"))


@lru_cache(maxsize=16)
def fondo(semilla: int, ancho=1920, alto=1080) -> Image.Image:
    """Fondo revuelto: manchas grandes más grano fino."""
    azar = np.random.default_rng(semilla)
    imagen = Image.fromarray(azar.integers(0, 255, (12, 20, 3), dtype="uint8"))
    imagen = imagen.resize((ancho, alto), Image.Resampling.BICUBIC)
    grano = azar.integers(-25, 25, (alto, ancho, 1))
    return Image.fromarray(np.clip(np.asarray(imagen) + grano, 0, 255).astype("uint8"))


def mirar(pantalla: Image.Image, iconos: Iconos) -> Deteccion:
    return detectar(pantalla.crop(caja_habilidades(*pantalla.size)), pantalla.size, iconos)


class ConIconos(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.iconos = cargar_iconos(CARPETA)
        cls.dibujos = {clave: cls.iconos.dibujos(clave) for clave in cls.iconos.heroes}

    def assertHeroe(self, d: Deteccion, rol, heroe):
        self.assertTrue(d.segura, d)
        self.assertEqual((d.rol, d.heroe), (rol, heroe))


class CapturasReales(ConIconos):
    def test_dan_heroe_y_rol_seguros(self):
        self.assertTrue(REALES)
        for ruta in REALES:
            rol, heroe, caso = ruta.stem.split("__")
            with self.subTest(ruta.stem):
                d = detectar(Image.open(ruta), (1920, 1080), self.iconos)
                print(f"  {ruta.stem}: {d.rol}/{d.heroe} {d.confianza:.3f}, segundo {d.segunda:.3f}")
                self.assertHeroe(d, rol, heroe)

    def test_iguales_en_otras_resoluciones(self):
        for ruta in REALES:
            rol, heroe, _ = ruta.stem.split("__")
            pantalla = Image.new("RGB", (1920, 1080))
            pantalla.paste(Image.open(ruta), caja_habilidades(1920, 1080)[:2])
            for tamano in ((1280, 720), (1600, 900), (2560, 1440), (3840, 2160)):
                with self.subTest(ruta.stem, tamano=tamano):
                    self.assertHeroe(mirar(pantalla.resize(tamano, Image.Resampling.LANCZOS),
                                           self.iconos), rol, heroe)

    def test_un_heroe_que_aun_no_conoce_no_da_ninguno(self):
        for ruta in REALES:
            rol, heroe, _ = ruta.stem.split("__")
            otros = Iconos({k: v for k, v in self.dibujos.items() if k != (rol, heroe)})
            with self.subTest(ruta.stem):
                self.assertFalse(detectar(Image.open(ruta), (1920, 1080), otros).segura)


class Simuladas(ConIconos):
    def correr(self, estados):
        """(héroe correcto, sin decidir, equivocados) entre todos los héroes."""
        bien, nada, mal = 0, [], []
        for n, (clave, dibujos) in enumerate(self.dibujos.items()):
            d = mirar(dibujar_tarjetas(fondo(n % 12), dibujos[:len(estados)], estados), self.iconos)
            if not d.segura:
                nada.append(clave[1])
            elif (d.rol, d.heroe) == clave:
                bien += 1
            else:
                mal.append((clave[1], d.heroe))
        print(f"  {estados}: {bien} bien, {len(nada)} sin decidir {nada[:6]}, equivocados {mal}")
        return bien, nada, mal

    def test_todos_los_heroes_con_dos_listas(self):
        self.assertGreaterEqual(len(self.dibujos), 40)
        self.assertEqual(self.correr(["lista", "lista"])[1:], ([], []))

    def test_dos_listas_y_una_bloqueada(self):
        self.assertEqual(self.correr(["bloqueada", "lista", "lista"])[1:], ([], []))

    def test_enfriando_puede_no_decidir_pero_nunca_equivocarse(self):
        for estados in (["enfriando", "lista", "lista"], ["lista", "enfriando"],
                        ["enfriando"] * 3, ["recién usada"] * 3, ["casi lista"] * 3):
            self.assertEqual(self.correr(estados)[2], [])

    def test_una_enfriando_y_dos_listas_da_el_heroe(self):
        for enfriando in ("recién usada", "enfriando", "casi lista"):
            self.assertEqual(self.correr([enfriando, "lista", "lista"])[1:], ([], []))

    def test_con_una_sola_lista_sabe_que_el_heroe_sigue_ahi(self):
        for clave, dibujos in self.dibujos.items():
            d = mirar(dibujar_tarjetas(fondo(1), dibujos[:2], ["enfriando", "lista"]), self.iconos)
            if not d.segura:
                self.assertIn(clave, d.a_medias, clave)

    def test_heroe_desconocido_no_da_ninguno(self):
        mal = []
        for n, (clave, dibujos) in enumerate(self.dibujos.items()):
            pantalla = dibujar_tarjetas(fondo(n % 12), dibujos[:3])
            otros = Iconos({k: v for k, v in self.dibujos.items() if k != clave})
            d = mirar(pantalla, otros)
            if d.segura:
                mal.append((clave[1], d.heroe, d.confianza))
        self.assertEqual(mal, [])

    def test_sin_hud_no_detecta(self):
        lisa = Image.new("RGB", (1920, 1080), (24, 32, 48))
        for pantalla in [lisa] + [fondo(n) for n in range(40)]:
            d = mirar(pantalla, self.iconos)
            self.assertFalse(d.segura, d)
            self.assertEqual(d.a_medias, frozenset())

    def test_capturas_completas_sin_hud(self):
        if not SIN_HUD:
            self.skipTest("sin capturas completas: se pasan a mano, no están en el repositorio")
        peor = 0.0
        for ruta in SIN_HUD:
            d = mirar(Image.open(ruta).convert("RGB").resize((1920, 1080)), self.iconos)
            self.assertFalse(d.segura, (ruta, d))
            peor = max(peor, d.confianza)
        print(f"  {len(SIN_HUD)} imágenes sin HUD: puntaje más alto {peor:.3f}")

    def test_sin_iconos_no_revienta(self):
        self.assertFalse(mirar(fondo(1), Iconos({})).segura)


ANA = Deteccion("ana", "apoyo", 0.95, 0.40)
KIRIKO = Deteccion("kiriko", "apoyo", 0.95, 0.40)
DVA = Deteccion("dva", "tanque", 0.95, 0.40)
NADA = Deteccion(None, None, 0.40, 0.35)
ANA_ENFRIANDO = Deteccion(None, None, 0.60, 0.40, frozenset({("apoyo", "ana")}))
APOYO, TANQUE = ("apoyo", "ana"), ("tanque", "dva")


class RolFijado(unittest.TestCase):
    def setUp(self):
        self.e = Estabilizador()

    def ver(self, deteccion, veces=1, segundos=1.0):
        for _ in range(veces):
            self.e.alimentar(deteccion, segundos)
        return self.e.actual

    def test_exige_dos_lecturas_seguidas(self):
        self.assertEqual([self.ver(d) for d in (ANA, NADA, ANA, ANA)],
                         [None, None, None, APOYO])

    def test_cambio_de_heroe_en_el_mismo_rol(self):
        self.ver(ANA, 2)
        self.assertEqual(self.ver(KIRIKO, 2), ("apoyo", "kiriko"))

    def test_repeticion_y_espectar_no_cambian_el_rol(self):
        self.ver(ANA, 2)
        self.assertEqual(self.ver(DVA, 40), APOYO)
        self.assertEqual(self.ver(ANA, 2), APOYO)

    def test_enfriamientos_largos_y_muerte_no_cambian_el_rol(self):
        # 25 s sin dos habilidades legibles y encima la repetición de muerte.
        self.ver(ANA, 2)
        self.ver(NADA, 25)
        self.assertEqual(self.ver(DVA, 12), APOYO)

    def test_muertes_seguidas_no_se_suman(self):
        self.ver(ANA, 2)
        for _ in range(10):
            self.ver(DVA, 12)
            self.assertEqual(self.ver(ANA), APOYO)

    def test_muertes_separadas_por_enfriamiento_tampoco(self):
        self.ver(ANA, 2)
        for _ in range(10):
            self.ver(DVA, 12)
            self.assertEqual(self.ver(ANA_ENFRIANDO), APOYO)

    def test_cola_abierta_cambia_a_los_45_segundos(self):
        self.ver(ANA, 2)
        self.assertEqual(self.ver(DVA, 44), APOYO)
        self.assertEqual(self.ver(DVA), TANQUE)

    def test_cola_abierta_cambia_aunque_haya_dudas_cortas(self):
        self.ver(ANA, 2)
        for _ in range(9):  # 45 s seguros, con 3 s de duda entre medio
            self.ver(DVA, 5)
            self.ver(NADA, 3)
        self.assertEqual(self.ver(DVA), TANQUE)

    def test_salir_de_la_partida_suelta_el_rol(self):
        self.ver(ANA, 2)
        self.ver(NADA, 29, 2.0)
        self.assertEqual(self.e.actual, APOYO)
        self.ver(NADA, 1, 2.0)
        self.assertIsNone(self.e.actual)
        self.assertEqual(self.ver(DVA, 2), TANQUE)


if __name__ == "__main__":
    argumentos = sys.argv[1:]
    if argumentos:
        CARPETA, SIN_HUD = Path(argumentos[0]), argumentos[1:]
    unittest.main(argv=sys.argv[:1], verbosity=2)
