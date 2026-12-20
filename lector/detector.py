"""Detección de héroe/rol de Overwatch desde el retrato del HUD.

Compara la esquina inferior izquierda de la pantalla contra los retratos
oficiales de cada héroe (plantillas `rol__heroe.png` con transparencia).
La comparación usa solo los píxeles opacos del retrato oficial, así el
fondo del HUD no confunde. La zona exacta se busca sola según la
resolución: nadie calibra nada a mano.

No descarga nada, no envía nada y no toca el juego: solo procesa la
imagen que se le pase. Ante la duda (menús, muerte, repeticiones) no
detecta y el rol no cambia.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image

ROLES = {"tanque", "dano", "apoyo"}
TAMANO = 48  # las plantillas y recortes se comparan a 48x48

# Zona inicial típica del retrato, en fracciones de la pantalla. Solo es
# el punto de partida: buscar_zona() la ajusta sola a cada resolución.
ZONA_RETRATO = (0.012, 0.860, 0.075, 0.985)


@dataclass
class Deteccion:
    heroe: str | None
    rol: str | None
    confianza: float
    segunda: float

    @property
    def segura(self) -> bool:
        # Confianza suficiente y ventaja clara sobre la segunda plantilla.
        # Algunos retratos oficiales calzan ~0,75 aun perfectos (mucho
        # fondo transparente), pero el margen sobre el resto es grande;
        # ante la duda, no se cambia nada.
        # Umbral calibrado con una captura real del HUD (Hanzo en el
        # campo de tiros, 1920x1080): calza 0,67 con la segunda en
        # 0,38. El margen grande es lo que separa un héroe real de un
        # menú o un fondo parecido.
        return (
            self.heroe is not None
            and self.confianza >= 0.60
            and self.confianza - self.segunda >= 0.15
        )


class Plantillas:
    """Matrices listas para comparar muchos recortes de una vez."""

    def __init__(self, imagenes: dict[tuple[str, str], Image.Image]):
        # Dos variantes por héroe: el retrato oficial completo y una
        # versión achicada con aire alrededor. En el HUD real el héroe
        # se ve más chico que en el retrato oficial (más pelo y hombros,
        # marco hexagonal), y sin la variante achicada el calce real
        # quedaba en ~0,44, bajo cualquier umbral sano.
        self.claves: list[tuple[str, str]] = []
        variantes: list[Image.Image] = []
        for clave in sorted(imagenes):
            original = imagenes[clave].convert("RGBA")
            self.claves.append(clave)
            variantes.append(original)
            lado = int(original.width * 0.40)
            lienzo = Image.new("RGBA", original.size, (0, 0, 0, 0))
            chica = original.resize((lado, lado))
            lienzo.paste(chica, ((original.width - lado) // 2, 0), chica)
            self.claves.append(clave)
            variantes.append(lienzo)
        valores, mascaras = [], []
        for imagen_original in variantes:
            imagen = imagen_original.resize((TAMANO, TAMANO))
            datos = np.asarray(imagen, dtype=np.float32)
            gris = datos[..., :3].mean(axis=2).ravel()
            mascara = (datos[..., 3].ravel() > 128).astype(np.float32)
            if mascara.sum() < 100:  # sin transparencia útil: todo el recorte
                mascara = np.ones_like(mascara)
            valores.append(gris)
            mascaras.append(mascara)
        self.valores = np.array(valores, dtype=np.float32)
        self.mascaras = np.array(mascaras, dtype=np.float32)
        self.cuenta = self.mascaras.sum(axis=1)
        self.suma = (self.mascaras * self.valores).sum(axis=1)
        self.suma2 = (self.mascaras * self.valores**2).sum(axis=1)
        self.varianza = np.maximum(self.suma2 - self.suma**2 / self.cuenta, 1e-6)

    def __len__(self) -> int:
        return len(self.claves)

    def puntajes(self, recortes: list[Image.Image]) -> np.ndarray:
        """Correlación con máscara de cada recorte contra cada plantilla."""
        matriz = np.array(
            [
                np.asarray(r.convert("L").resize((TAMANO, TAMANO)), dtype=np.float32).ravel()
                for r in recortes
            ],
            dtype=np.float32,
        )
        suma_a = matriz @ self.mascaras.T
        suma_a2 = (matriz**2) @ self.mascaras.T
        suma_at = matriz @ (self.mascaras * self.valores).T
        covarianza = suma_at - suma_a * self.suma / self.cuenta
        varianza_a = np.maximum(suma_a2 - suma_a**2 / self.cuenta, 1e-6)
        puntajes = covarianza / np.sqrt(varianza_a * self.varianza)
        # Recorte casi plano (menú, fondo liso): no es un retrato aunque
        # la correlación salga alta por ruido.
        puntajes[varianza_a / self.cuenta < 36] = 0.0
        return puntajes


def cargar_plantillas(carpeta: str | Path) -> Plantillas:
    imagenes: dict[tuple[str, str], Image.Image] = {}
    for ruta in sorted(Path(carpeta).glob("*.png")):
        rol, _, heroe = ruta.stem.partition("__")
        if rol in ROLES and heroe:
            with Image.open(ruta) as imagen:
                imagenes[(rol, heroe)] = imagen.convert("RGBA")
    return Plantillas(imagenes)


def _deteccion_desde_puntajes(plantillas: Plantillas, puntajes: np.ndarray) -> Deteccion:
    if len(plantillas) == 0:
        return Deteccion(None, None, 0.0, 0.0)
    # Mejor variante por héroe; la segunda es otro héroe, no la otra
    # variante del mismo.
    por_heroe: dict[tuple[str, str], float] = {}
    for clave, puntaje in zip(plantillas.claves, puntajes):
        if clave not in por_heroe or puntaje > por_heroe[clave]:
            por_heroe[clave] = float(puntaje)
    orden = sorted(por_heroe.items(), key=lambda item: item[1], reverse=True)
    (rol, heroe), mejor_puntaje = orden[0]
    segunda = orden[1][1] if len(orden) > 1 else 0.0
    return Deteccion(heroe, rol, round(mejor_puntaje, 4), round(segunda, 4))



def recortar(captura: Image.Image, zona: tuple[float, float, float, float]) -> Image.Image:
    ancho, alto = captura.size
    caja = (
        int(zona[0] * ancho),
        int(zona[1] * alto),
        int(zona[2] * ancho),
        int(zona[3] * alto),
    )
    return captura.crop(caja)


def detectar(
    captura: Image.Image,
    plantillas: Plantillas,
    zona: tuple[float, float, float, float] = ZONA_RETRATO,
) -> Deteccion:
    puntajes = plantillas.puntajes([recortar(captura, zona)])[0]
    return _deteccion_desde_puntajes(plantillas, puntajes)


def zonas_candidatas() -> list[tuple[float, float, float, float]]:
    """Zonas plausibles del retrato según resolución y escala del HUD.

    El retrato vive abajo a la izquierda; su tamaño cambia con la escala
    del HUD y la relación de aspecto. Se prueban tamaños, posiciones y
    anchos razonables y gana la zona que mejor calza con un héroe.
    """
    zonas = []
    for alto_frac in np.arange(0.080, 0.165, 0.005):
        for aspecto in (0.85, 1.0, 1.15):
            ancho_frac = alto_frac * aspecto * 9 / 16  # fracción del ancho
            for x0 in np.arange(0.000, 0.037, 0.004):
                for fondo in (0.95, 0.965, 0.98, 0.995, 1.0):
                    y1 = fondo
                    y0 = y1 - alto_frac
                    # El retrato parte sobre la barra de vida; zonas que
                    # parten más abajo calzan falso con la barra/nombre
                    # (captura real: Ashe 0,67 en la barra, Hanzo 0,67
                    # en su retrato).
                    if y0 > 0.895:
                        continue
                    zonas.append((float(x0), float(y0), float(x0 + ancho_frac), float(y1)))
    return zonas


def _zonas_refinadas(zona: tuple[float, float, float, float]):
    """Variaciones finas alrededor de una zona: la grilla gruesa rara vez
    cae exacto sobre el retrato y eso baja la confianza."""
    x0, y0, x1, y1 = zona
    ancho, alto = x1 - x0, y1 - y0
    for escala in (0.92, 0.96, 1.0, 1.04, 1.08):
        for dx in (-0.008, -0.004, 0.0, 0.004, 0.008):
            for dy in (-0.008, -0.004, 0.0, 0.004, 0.008):
                nx0 = x0 + dx
                ny1 = min(1.0, y1 + dy)
                yield (nx0, ny1 - alto * escala, nx0 + ancho * escala, ny1)


def buscar_zona(
    captura: Image.Image, plantillas: Plantillas
) -> tuple[tuple[float, float, float, float], Deteccion] | None:
    """Busca sola la zona del retrato. None si ningún héroe calza seguro.

    Gana la zona con mejor confianza más margen sobre el segundo héroe,\n    no la primera
    que pase el umbral: en la captura real la barra de vida calzaba
    falso con Winston (0,66, margen 0,17) mientras Hanzo calzaba 0,67
    con margen 0,29 en su zona verdadera.
    """
    zonas = zonas_candidatas()
    puntajes = plantillas.puntajes([recortar(captura, zona) for zona in zonas])
    detecciones = [_deteccion_desde_puntajes(plantillas, fila) for fila in puntajes]
    orden = sorted(
        range(len(zonas)),
        key=lambda i: detecciones[i].confianza
        + (detecciones[i].confianza - detecciones[i].segunda),
        reverse=True,
    )
    candidatas: list[tuple[float, float, float, float]] = []
    for indice in orden[:20]:
        candidatas.extend(
            zona for zona in _zonas_refinadas(zonas[indice])
            if zona[1] <= 0.895 and zona[0] <= 0.036
        )
    puntajes_finos = plantillas.puntajes([recortar(captura, zona) for zona in candidatas])
    seguras = []
    for indice, fila in enumerate(puntajes_finos):
        deteccion = _deteccion_desde_puntajes(plantillas, fila)
        if deteccion.segura:
            seguras.append((deteccion.confianza
                            + (deteccion.confianza - deteccion.segunda),
                            deteccion.confianza, candidatas[indice], deteccion))
    if not seguras:
        return None
    seguras.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return seguras[0][2], seguras[0][3]


class Estabilizador:
    """Fija el rol dentro de la partida y exige lecturas seguidas.

    Una lectura por segundo. Cambiar de héroe dentro del mismo rol toma
    dos lecturas. Cambiar de rol, en cambio, no puede pasar por una
    repetición de muerte o por espectar a un compañero: exige haber
    salido de la partida (20 s sin retrato seguro, menú o fin de
    partida) y recién ahí dos lecturas del rol nuevo. Como respaldo
    para la cola abierta, donde sí se cambia de rol en partida, 45 s
    seguidos viendo el otro rol también lo cambian: ninguna repetición
    dura eso.
    """

    def __init__(
        self,
        lecturas: int = 2,
        sin_retrato_para_soltar: int = 20,
        otro_rol_sostenido: int = 45,
    ):
        self.lecturas = lecturas
        self.sin_retrato_para_soltar = sin_retrato_para_soltar
        self.otro_rol_sostenido = otro_rol_sostenido
        self.actual: tuple[str, str] | None = None
        self._candidata: tuple[str, str] | None = None
        self._cuenta = 0
        self._sin_retrato = 0
        self._otro_rol = 0

    def alimentar(self, deteccion: Deteccion) -> tuple[str, str] | None:
        if not deteccion.segura:
            self._candidata, self._cuenta = None, 0
            self._otro_rol = 0
            self._sin_retrato += 1
            if self._sin_retrato >= self.sin_retrato_para_soltar:
                # Menú o fin de partida: el rol queda libre para la
                # próxima partida. Sin latido, Athena vuelve sola al
                # rol de siempre.
                self.actual = None
            return self.actual
        self._sin_retrato = 0
        candidata = (deteccion.rol, deteccion.heroe)  # type: ignore[assignment]
        if candidata == self.actual:
            self._candidata, self._cuenta, self._otro_rol = None, 0, 0
            return self.actual
        if self.actual is not None and candidata[0] != self.actual[0]:
            # Otro rol con el rol fijado: repetición, espectando o
            # cola abierta. Solo manda si se sostiene 45 s seguidos.
            self._otro_rol += 1
            if candidata == self._candidata:
                self._cuenta += 1
            else:
                self._candidata, self._cuenta = candidata, 1
            if self._otro_rol >= self.otro_rol_sostenido and self._cuenta >= self.lecturas:
                self.actual = candidata
                self._candidata, self._cuenta, self._otro_rol = None, 0, 0
            return self.actual
        self._otro_rol = 0
        if candidata == self._candidata:
            self._cuenta += 1
        else:
            self._candidata, self._cuenta = candidata, 1
        if self._cuenta >= self.lecturas:
            self.actual = candidata
            self._candidata, self._cuenta = None, 0
        return self.actual
