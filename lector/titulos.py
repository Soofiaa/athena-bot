"""Reconoce si un título de Overwatch dice que la partida es competitiva.

Mira dos títulos, siempre en el mismo lugar, arriba a la izquierda:
- `tab`: el del marcador que se abre con TAB («HÍBRIDO - COMPETITIVO | ...»).
- `final`: el de la pantalla de rango que sale al terminar.

Compara la imagen con recortes de referencia, uno por idioma. No lee texto
ni nombres. Cada título se divide en tramos y TODOS deben calzar: «NO
COMPETITIVO» contiene la palabra, pero falla en el tramo que la rodea. Por
lo mismo, si el HDR lava la imagen o algo tapa una parte, no reconoce nada:
aquí equivocarse es peor que abstenerse.

No descarga nada, no envía nada y no toca el juego: solo procesa la imagen
que se le pase.
"""

from __future__ import annotations

import math
import os
from dataclasses import dataclass
from pathlib import Path

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")  # antes que numpy, ver detector.py

import numpy as np
from PIL import Image

BASE = 1080
# Dónde buscar cada título en 1920x1080. En otras resoluciones crece con el
# alto y sigue pegado a la izquierda.
CAJAS = {"tab": (120, 28, 760, 64), "final": (30, 90, 830, 260)}
# Cuánto se achica la imagen para buscar el lugar, y luego para comparar.
PASOS = {"tab": (2, 1), "final": (4, 2)}

MINIMO = 0.80  # parecido del título completo
MINIMO_TRAMO = 0.65  # parecido que debe tener el PEOR de sus tramos
CONTRASTE = 10.0  # desviación mínima de un tramo: menos que eso es imagen lavada


@dataclass(frozen=True)
class Lectura:
    parecido: float = 0.0
    peor_tramo: float = 0.0
    idioma: str | None = None

    @property
    def competitiva(self) -> bool:
        return self.parecido >= MINIMO and self.peor_tramo >= MINIMO_TRAMO


NADA = Lectura()


def caja(senal: str, alto: int) -> tuple[int, int, int, int]:
    """Píxeles (x0, y0, x1, y1) que hay que capturar para ese título."""
    x0, y0, x1, y1 = (v * alto / BASE for v in CAJAS[senal])
    return math.floor(x0), math.floor(y0), math.ceil(x1), math.ceil(y1)


def _normalizar(filas: np.ndarray) -> np.ndarray:
    filas = filas - filas.mean(axis=1, keepdims=True)
    largo = np.linalg.norm(filas, axis=1, keepdims=True)
    lisas = largo[:, 0] <= CONTRASTE * math.sqrt(filas.shape[1])
    filas /= np.maximum(largo, 1e-6)
    filas[lisas] = 0.0
    return filas


def _achicar(gris: Image.Image, parte: int) -> np.ndarray:
    return np.asarray(gris if parte == 1 else gris.reduce(parte), np.float32)


class Titulo:
    """Un recorte de referencia, a escala de 1920x1080, listo para comparar."""

    def __init__(self, senal: str, idioma: str, imagen: Image.Image):
        self.senal, self.idioma = senal, idioma
        busca, compara = PASOS[senal]
        gris = imagen.convert("L")
        self._grueso, self._fino = _achicar(gris, busca), _achicar(gris, compara)
        alto, ancho = self._fino.shape
        # Tramos de una a dos letras: así una letra distinta no se diluye.
        cortes = np.linspace(0, ancho, max(2, round(ancho / (1.6 * alto))) + 1).astype(int)
        self._tramos = list(zip(cortes[:-1], cortes[1:]))

    def comparar(self, grueso: np.ndarray, fino: np.ndarray) -> Lectura:
        h, a = self._grueso.shape
        if h > grueso.shape[0] or a > grueso.shape[1]:
            return NADA
        ventanas = np.lib.stride_tricks.sliding_window_view(grueso, (h, a))
        anchos = ventanas.shape[1]
        parecidos = (_normalizar(ventanas.reshape(-1, h * a))
                     @ _normalizar(self._grueso.reshape(1, -1))[0])
        y, x = divmod(int(parecidos.argmax()), anchos)
        if parecidos[y * anchos + x] < 0.4:  # ni de lejos: no vale la pena afinar
            return Lectura(round(max(0.0, float(parecidos.max())), 3))
        veces = PASOS[self.senal][0] // PASOS[self.senal][1]
        h, a = self._fino.shape
        ventanas = np.lib.stride_tricks.sliding_window_view(fino, (h, a))
        y0, x0 = max(0, y * veces - veces), max(0, x * veces - veces)
        cerca = ventanas[y0:y * veces + veces + 1, x0:x * veces + veces + 1].reshape(-1, h, a)
        if not len(cerca):
            return NADA
        parecidos = _normalizar(cerca.reshape(len(cerca), -1)) @ _normalizar(
            self._fino.reshape(1, -1))[0]
        mejor = int(parecidos.argmax())
        peor = min(float(_normalizar(cerca[mejor][:, i:f].reshape(1, -1))[0]
                         @ _normalizar(self._fino[:, i:f].reshape(1, -1))[0])
                   for i, f in self._tramos)
        return Lectura(round(max(0.0, float(parecidos[mejor])), 3), round(max(0.0, peor), 3),
                       self.idioma)


def cargar_titulos(carpeta: str | Path) -> list[Titulo]:
    """Los recortes de la carpeta: `<idioma>__<tab o final>.png`."""
    titulos = []
    for ruta in sorted(Path(carpeta).glob("*.png")):
        idioma, _, senal = ruta.stem.partition("__")
        if senal in CAJAS:
            with Image.open(ruta) as imagen:
                titulos.append(Titulo(senal, idioma, imagen))
    return titulos


def leer(recorte: Image.Image, senal: str, titulos: list[Titulo]) -> Lectura:
    """Qué tan parecido es ese recorte a los títulos competitivos.
    `recorte` es la captura de caja(senal, alto), nunca la pantalla completa."""
    propios = [t for t in titulos if t.senal == senal]
    if not propios:
        return NADA
    x0, y0, x1, y1 = CAJAS[senal]
    gris = recorte.convert("L")
    if gris.size != (x1 - x0, y1 - y0):
        gris = gris.resize((x1 - x0, y1 - y0), Image.Resampling.BICUBIC)
    grueso, fino = (_achicar(gris, p) for p in PASOS[senal])
    return max((t.comparar(grueso, fino) for t in propios),
               key=lambda v: (v.competitiva, v.parecido))
