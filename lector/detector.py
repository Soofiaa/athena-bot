"""Detección de héroe/rol de Overwatch desde los íconos de habilidades del HUD.

Mira las tarjetas de habilidades (abajo a la derecha) y las compara con los
íconos oficiales de cada héroe. A diferencia del retrato, esos dibujos no
cambian con la apariencia que lleve el héroe. Las tarjetas están siempre a
la misma altura y a la misma distancia entre sí: nadie calibra nada a mano.

Solo hay héroe seguro con DOS habilidades suyas a la vista, en su lugar.
Ante la duda (menús, muerte, habilidades enfriando) no detecta y el rol no
cambia: un rol equivocado es peor que uno tardío.

No descarga nada, no envía nada y no toca el juego: solo procesa la imagen
que se le pase.
"""

from __future__ import annotations

import math
import os
from dataclasses import dataclass
from pathlib import Path

# Las matrices son chicas: repartirlas entre todos los núcleos gasta unas
# 4 veces más CPU y encima demora más. Va antes de importar numpy.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

import numpy as np
from PIL import Image

from iconos import archivo_de, leer_heroes

# Medidas del HUD en capturas reales de 1920x1080. En otras resoluciones el
# HUD crece con el alto de la pantalla y se mantiene pegado a la derecha.
BASE = 1080
X0, X1 = 1230, 1850  # por dónde pueden ir las tarjetas: su lugar depende del arma
FILA = 900  # borde de arriba de los dibujos, ya enderezado el HUD
HOLGURA = 8
PENDIENTE = 0.069  # el HUD va inclinado: baja 69 px cada 1000 hacia la derecha
DIBUJO = 48  # lado del dibujo dentro de la tarjeta
PASO = 78  # distancia entre una tarjeta y la siguiente

MINIMO = 0.80  # parecido que debe tener la PEOR de las dos habilidades
VENTAJA = 0.10  # distancia con el mejor par de cualquier otro héroe
UNA_SOLA = 0.85  # una habilidad: no decide, pero dice que el héroe sigue ahí
CONTRASTE = 10.0  # desviación mínima: un pedazo casi liso no es un dibujo

Clave = tuple[str, str]  # (rol, héroe)


@dataclass
class Deteccion:
    heroe: str | None
    rol: str | None
    confianza: float  # parecido de la peor de sus dos habilidades
    segunda: float  # lo mismo para el héroe que le sigue
    a_medias: frozenset[Clave] = frozenset()  # héroes con al menos una habilidad clara

    @property
    def segura(self) -> bool:
        return (self.heroe is not None and self.confianza >= MINIMO
                and self.confianza - self.segunda >= VENTAJA)


NADA = Deteccion(None, None, 0.0, 0.0)


def _normalizar(filas: np.ndarray, contraste: float = 0.0) -> np.ndarray:
    filas = filas - filas.mean(axis=1, keepdims=True)
    largo = np.linalg.norm(filas, axis=1, keepdims=True)
    lisas = largo[:, 0] <= contraste * math.sqrt(filas.shape[1])
    filas /= np.maximum(largo, 1e-6)
    filas[lisas] = 0.0
    return filas


class Iconos:
    """Los íconos de cada héroe, listos para comparar muchos pedazos de una vez."""

    def __init__(self, heroes: dict[Clave, list[Image.Image]]):
        self.heroes: list[Clave] = []
        self._dibujos: dict[Clave, list[Image.Image]] = {}
        duenos, numeros, variantes = [], [], []
        for clave, imagenes in sorted(heroes.items()):
            alfas = [i if i.mode == "L" else i.convert("RGBA").getchannel("A") for i in imagenes]
            # Las armas son dibujos anchos y van aparte, fuera de las tarjetas.
            alfas = [a for a in alfas if a.width <= 1.4 * a.height]
            if len(alfas) < 2:
                continue  # con una sola habilidad nunca habría héroe seguro
            for alfa in alfas:
                for ancho, alto in {(alfa.width, alfa.width), (alfa.height, alfa.height)}:
                    # Los que no son cuadrados, ajustados al alto y al ancho.
                    x, y = (alfa.width - ancho) / 2, (alfa.height - alto) / 2
                    variantes.append(alfa.transform(
                        (DIBUJO * 2, DIBUJO * 2), Image.Transform.EXTENT,
                        (x, y, x + ancho, y + alto), Image.Resampling.BICUBIC))
                    duenos.append(len(self.heroes))
                    numeros.append(len(numeros) if ancho == alfa.width else numeros[-1])
            self.heroes.append(clave)
            self._dibujos[clave] = alfas
        self._dueno, self._numero = np.array(duenos, int), np.array(numeros, int)
        self._de = [np.flatnonzero(self._dueno == n) for n in range(len(self.heroes))]

        def matriz(lado: int) -> np.ndarray:
            filas = np.array([np.asarray(v.resize((lado, lado), Image.Resampling.BOX)).ravel()
                              for v in variantes], np.float32).reshape(-1, lado * lado)
            return np.ascontiguousarray(_normalizar(filas).T)

        self._finos, self._gruesos = matriz(DIBUJO), matriz(DIBUJO // 2)

    def __len__(self) -> int:
        return len(self.heroes)

    def dibujos(self, clave: Clave) -> list[Image.Image]:
        return self._dibujos[clave]


def cargar_iconos(carpeta: str | Path, danados: list[Path] | None = None) -> Iconos:
    """Carga los íconos descargados. Un archivo dañado se anota en `danados` y
    solo deja afuera a su héroe: uno malo no debe apagar a los demás."""
    heroes: dict[Clave, list[Image.Image]] = {}
    for nombre, ficha in leer_heroes(Path(carpeta)).items():
        imagenes = []
        for url in ficha["iconos"]:
            ruta = Path(carpeta) / archivo_de(url)
            try:
                with Image.open(ruta) as imagen:
                    imagenes.append(imagen.convert("RGBA").getchannel("A"))
            except Exception:
                if danados is not None:
                    danados.append(ruta)
        if len(imagenes) == len(ficha["iconos"]):
            heroes[(ficha["rol"], nombre)] = imagenes
    return Iconos(heroes)


def caja_habilidades(ancho: int, alto: int) -> tuple[int, int, int, int]:
    """Píxeles (x0, y0, x1, y1) que hay que capturar en una pantalla de ese
    tamaño: solo la franja de las tarjetas, cerca del 3 % de la pantalla."""
    escala = alto / BASE
    arriba, abajo = FILA - HOLGURA, FILA + DIBUJO + HOLGURA + PENDIENTE * (X1 - X0)
    return (max(0, math.floor(ancho - (1920 - X0) * escala)), math.floor(arriba * escala),
            min(ancho, math.ceil(ancho - (1920 - X1) * escala)), min(alto, math.ceil(abajo * escala)))


def _enderezar(gris: Image.Image, pantalla: tuple[int, int], parte: int) -> np.ndarray:
    """La franja de tarjetas derecha y a 1/`parte` del tamaño que tiene en 1080p."""
    ancho, alto = pantalla
    escala, caja = alto / BASE, caja_habilidades(ancho, alto)
    x = ancho - (1920 - X0) * escala - caja[0]
    y = (FILA - HOLGURA) * escala - caja[1]
    paso = escala * parte
    # Promediar antes de achicar mucho: si no, se saltan píxeles.
    junta = max(1, int(paso))
    if junta > 1:
        gris = gris.reduce(junta)
    tamano = ((X1 - X0) // parte, (DIBUJO + 2 * HOLGURA) // parte)
    return np.asarray(gris.transform(
        tamano, Image.Transform.AFFINE,
        (paso / junta, 0, x / junta, PENDIENTE * paso / junta, paso / junta, y / junta),
        Image.Resampling.BILINEAR), np.float32)


def _calzan(a: tuple[int, int], b: tuple[int, int]) -> bool:
    """¿Dos dibujos (y, x) están como dos tarjetas del HUD?"""
    lejos = abs(a[1] - b[1])
    pasos = round(lejos / PASO)
    return abs(a[0] - b[0]) <= 4 and 1 <= pasos <= 4 and abs(lejos - pasos * PASO) <= 5


def _mejor_par(vistos: list[tuple[float, tuple[int, int], int]]):
    """De (parecido, lugar, ícono), el par de habilidades distintas bien
    ubicadas cuya PEOR se parece más: (parecido, lugar, lugar)."""
    mejor = (0.0, None, None)
    vistos = sorted(vistos, key=lambda v: -v[0])
    for n, (_, lugar, icono) in enumerate(vistos):
        for parecido, otro, segundo in vistos[n + 1:]:
            if parecido <= mejor[0]:
                break
            if icono != segundo and _calzan(lugar, otro):
                mejor = (parecido, lugar, otro)
    return mejor


def detectar(recorte: Image.Image, pantalla: tuple[int, int], iconos: Iconos) -> Deteccion:
    """Qué héroe muestran las tarjetas. `recorte` es la captura de
    caja_habilidades(*pantalla), nunca la pantalla completa."""
    if len(iconos) == 0:
        return NADA
    gris = recorte.convert("L")
    # Primero a media resolución en todos los lugares posibles. El dibujo va
    # oscuro sobre blanco, o claro si está bloqueada: vale el parecido en
    # cualquiera de los dos sentidos.
    franja = _enderezar(gris, pantalla, 2)
    lado = DIBUJO // 2
    ventanas = np.lib.stride_tricks.sliding_window_view(franja, (lado, lado))
    altos, anchos = ventanas.shape[:2]
    parecidos = np.abs(_normalizar(ventanas.reshape(altos * anchos, -1), CONTRASTE)
                       @ iconos._gruesos)
    donde = parecidos.argmax(axis=0)
    puntos = parecidos.max(axis=0)
    lugares = [(int(d) // anchos * 2, int(d) % anchos * 2) for d in donde]
    pares = sorted(((*_mejor_par([(float(puntos[i]), lugares[i], int(iconos._numero[i]))
                                  for i in propios]), n)
                    for n, propios in enumerate(iconos._de)), key=lambda p: -p[0])

    # Después, a tamaño real y contra todos los héroes, solo en los lugares
    # que prometen: el mejor par y los íconos sueltos que más se parecen.
    elegidos: list[tuple[int, int]] = [p for p in pares[0][1:3] if p]
    for i in np.argsort(-puntos)[:12]:
        if len(elegidos) >= 5:
            break
        y, x = lugares[i]
        if all(max(abs(y - v), abs(x - h)) > 2 for v, h in elegidos):  # aún sin revisar
            elegidos.append(lugares[i])
    franja = _enderezar(gris, pantalla, 1)
    ventanas = np.lib.stride_tricks.sliding_window_view(franja, (DIBUJO, DIBUJO))
    vistos: list[list] = [[] for _ in iconos.heroes]
    claros = set()
    for y, x in elegidos:
        cerca = ventanas[max(0, y - 2):y + 3, max(0, x - 2):x + 3]
        finos = np.abs(_normalizar(cerca.reshape(-1, DIBUJO * DIBUJO), CONTRASTE)
                       @ iconos._finos).max(axis=0)
        for i in np.flatnonzero(finos >= 0.3):
            vistos[iconos._dueno[i]].append((float(finos[i]), (y, x), int(iconos._numero[i])))
            if finos[i] >= UNA_SOLA:
                claros.add(iconos.heroes[iconos._dueno[i]])
    finales = sorted(((_mejor_par(v)[0], n) for n, v in enumerate(vistos)), reverse=True)
    confianza, ganador = finales[0]
    # El rival es el mejor de cualquier otro héroe en cualquiera de las dos pasadas.
    segunda = max([p for p, n in finales[1:2]]
                  + [p[0] for p in pares if p[3] != ganador][:1], default=0.0)
    rol, heroe = iconos.heroes[ganador]
    if confianza == 0:
        rol = heroe = None
    return Deteccion(heroe, rol, round(confianza, 4), round(segunda, 4), frozenset(claros))


class Estabilizador:
    """Fija el rol dentro de la partida y exige lecturas seguidas.

    Los plazos se cuentan en segundos reales vía `segundos`, no en
    lecturas. Cambiar de héroe dentro del mismo rol toma dos lecturas.
    Cambiar de rol, en cambio, no puede pasar por una repetición de muerte,
    por espectar a un compañero ni porque Echo copie a otro héroe: exige
    45 s seguros viendo el otro rol (cola abierta) o haber salido de la
    partida, que es 60 s sin ninguna habilidad del héroe a la vista.

    Con habilidades enfriando puede no haber dos claras. Eso es una duda,
    no un cambio: mientras dure poco no reinicia los 45 s, y si se ve una
    sola del héroe fijado cuenta como que sigue ahí.
    """

    def __init__(self, lecturas: int = 2, sin_hud_para_soltar: float = 60,
                 otro_rol_sostenido: float = 45, duda_tolerada: float = 10):
        self.lecturas = lecturas
        self.sin_hud_para_soltar = sin_hud_para_soltar
        self.otro_rol_sostenido = otro_rol_sostenido
        self.duda_tolerada = duda_tolerada
        self.actual: Clave | None = None
        self._candidata: Clave | None = None
        self._cuenta = 0
        self._sin_hud = 0.0
        self._otro_rol = 0.0

    def alimentar(self, deteccion: Deteccion, segundos: float = 1.0) -> Clave | None:
        vista = (deteccion.rol, deteccion.heroe) if deteccion.segura else None
        if vista == self.actual or (not vista and self.actual in deteccion.a_medias):
            self._candidata, self._cuenta = None, 0
            self._sin_hud = self._otro_rol = 0.0
            return self.actual
        if not vista:
            self._candidata, self._cuenta = None, 0
            self._sin_hud += segundos
            if self._sin_hud > self.duda_tolerada:
                self._otro_rol = 0.0
            if self._sin_hud >= self.sin_hud_para_soltar:
                # Menú o fin de partida: el rol queda libre para la
                # próxima. Athena mantiene el último avisado.
                self.actual = None
            return self.actual
        self._sin_hud = 0.0
        self._cuenta = self._cuenta + 1 if vista == self._candidata else 1
        self._candidata = vista
        cambia_rol = self.actual is not None and vista[0] != self.actual[0]
        self._otro_rol = self._otro_rol + segundos if cambia_rol else 0.0
        if self._cuenta >= self.lecturas and (
                not cambia_rol or self._otro_rol >= self.otro_rol_sostenido):
            self.actual = vista
            self._candidata, self._cuenta, self._otro_rol = None, 0, 0.0
        return self.actual
