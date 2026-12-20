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
        # Precalculado una vez: puntajes() corre en cada ciclo y no debe
        # rehacer productos ni transpuestas de las 110 variantes.
        self._mascaras_t = np.ascontiguousarray(self.mascaras.T)
        self._mascara_valores_t = np.ascontiguousarray(
            (self.mascaras * self.valores).T)
        # Las variantes van de a pares por héroe (completa, achicada).
        self._heroes = self.claves[::2]
        # Versión 24x24 para buscar zona: la búsqueda compara miles de
        # zonas y a 48x48 costaba segundos de CPU; a 24x24 el ranking es
        # el mismo y las candidatas finales se verifican a 48x48.
        def achicar(matriz):
            return matriz.reshape(len(matriz), 24, 2, 24, 2).mean(axis=(2, 4)).reshape(len(matriz), -1)
        valores_c = achicar(self.valores)
        mascaras_c = (achicar(self.mascaras) > 0.5).astype(np.float32)
        cuenta_c = np.maximum(mascaras_c.sum(axis=1), 1)
        suma_c = (mascaras_c * valores_c).sum(axis=1)
        suma2_c = (mascaras_c * valores_c**2).sum(axis=1)
        self._chicas = (
            np.ascontiguousarray(mascaras_c.T),
            np.ascontiguousarray((mascaras_c * valores_c).T),
            cuenta_c, suma_c,
            np.maximum(suma2_c - suma_c**2 / cuenta_c, 1e-6),
        )

    def __len__(self) -> int:
        return len(self.claves)

    def puntajes(self, recortes: list[Image.Image], tamano: int = TAMANO) -> np.ndarray:
        """Correlación con máscara de cada recorte contra cada plantilla.

        tamano=24 usa las plantillas achicadas: solo para rankear zonas
        durante la búsqueda; la detección en partida va a 48.
        """
        if tamano == 24:
            mascaras_t, mascara_valores_t, cuenta, suma, varianza = self._chicas
        else:
            mascaras_t, mascara_valores_t = self._mascaras_t, self._mascara_valores_t
            cuenta, suma, varianza = self.cuenta, self.suma, self.varianza
        matriz = np.array(
            [
                np.asarray(r.convert("L").resize((tamano, tamano)), dtype=np.float32).ravel()
                for r in recortes
            ],
            dtype=np.float32,
        )
        suma_a = matriz @ mascaras_t
        suma_a2 = (matriz**2) @ mascaras_t
        suma_at = matriz @ mascara_valores_t
        covarianza = suma_at - suma_a * suma / cuenta
        varianza_a = np.maximum(suma_a2 - suma_a**2 / cuenta, 1e-6)
        puntajes = covarianza / np.sqrt(varianza_a * varianza)
        # Recorte casi plano (menú, fondo liso): no es un retrato aunque
        # la correlación salga alta por ruido.
        puntajes[varianza_a / cuenta < 36] = 0.0
        return puntajes


def cargar_plantillas(carpeta: str | Path) -> Plantillas:
    imagenes: dict[tuple[str, str], Image.Image] = {}
    for ruta in sorted(Path(carpeta).glob("*.png")):
        rol, _, heroe = ruta.stem.partition("__")
        if rol in ROLES and heroe:
            with Image.open(ruta) as imagen:
                imagenes[(rol, heroe)] = imagen.convert("RGBA")
    return Plantillas(imagenes)


def _mejores_por_heroe(plantillas: Plantillas, puntajes: np.ndarray) -> np.ndarray:
    """Mejor variante por héroe para cada fila, vectorizado.

    Las variantes van de a pares (completa, achicada) por héroe, así que
    el máximo por héroe es un reshape + max, sin bucles en Python sobre
    miles de zonas durante la búsqueda.
    """
    filas = np.atleast_2d(puntajes)
    return filas.reshape(len(filas), -1, 2).max(axis=2)


def _deteccion_desde_puntajes(plantillas: Plantillas, puntajes: np.ndarray) -> Deteccion:
    if len(plantillas) == 0:
        return Deteccion(None, None, 0.0, 0.0)
    por_heroe = _mejores_por_heroe(plantillas, puntajes)[0]
    orden = np.argsort(por_heroe)[::-1]
    rol, heroe = plantillas._heroes[int(orden[0])]
    mejor = float(por_heroe[orden[0]])
    segunda = float(por_heroe[orden[1]]) if len(orden) > 1 else 0.0
    return Deteccion(heroe, rol, round(mejor, 4), round(segunda, 4))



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


def detectar_recorte(recorte: Image.Image, plantillas: Plantillas) -> Deteccion:
    """Detecta sobre el recorte ya capturado de la zona conocida.

    Es la vía normal en partida: el lector captura solo ese pedacito de
    pantalla (bbox), nunca la pantalla completa ni ambos monitores.
    """
    puntajes = plantillas.puntajes([recorte])[0]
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
    # La búsqueda corre sobre una copia achicada (máx. 960 px de ancho):
    # las zonas son fracciones, así que calzan igual, pero recortar y
    # redimensionar miles de zonas cuesta una fracción. La zona ganadora
    # se devuelve en fracciones y la detección en partida usa la pantalla
    # real, así que la calibración no cambia.
    if captura.width > 960:
        alto_chico = max(1, round(captura.height * 960 / captura.width))
        captura = captura.resize((960, alto_chico))
    zonas = zonas_candidatas()
    puntajes = plantillas.puntajes([recortar(captura, zona) for zona in zonas], tamano=24)
    por_heroe = _mejores_por_heroe(plantillas, puntajes)
    orden_heroes = np.argsort(por_heroe, axis=1)[:, ::-1]
    mejores = np.take_along_axis(por_heroe, orden_heroes[:, :2], axis=1)
    puntaje_zona = mejores[:, 0] + (mejores[:, 0] - mejores[:, 1])
    orden = np.argsort(puntaje_zona)[::-1]
    candidatas: list[tuple[float, float, float, float]] = []
    for indice in orden[:20]:
        candidatas.extend(
            zona for zona in _zonas_refinadas(zonas[int(indice)])
            if zona[1] <= 0.895 and zona[0] <= 0.036
        )
    puntajes_finos = plantillas.puntajes([recortar(captura, zona) for zona in candidatas], tamano=24)
    por_heroe_fino = _mejores_por_heroe(plantillas, puntajes_finos)
    orden_fino = np.argsort(por_heroe_fino, axis=1)[:, ::-1]
    mejores_finos = np.take_along_axis(por_heroe_fino, orden_fino[:, :2], axis=1)
    # Verificación final a 48x48 de las mejores candidatas del ranking
    # achicado: la confianza que manda es la de siempre.
    puntaje_fino = mejores_finos[:, 0] + (mejores_finos[:, 0] - mejores_finos[:, 1])
    finalistas = np.argsort(puntaje_fino)[::-1][:40]
    puntajes_48 = plantillas.puntajes(
        [recortar(captura, candidatas[int(i)]) for i in finalistas])
    seguras = []
    for fila, indice in enumerate(finalistas):
        deteccion = _deteccion_desde_puntajes(plantillas, puntajes_48[fila])
        if deteccion.segura:
            seguras.append((deteccion.confianza
                            + (deteccion.confianza - deteccion.segunda),
                            deteccion.confianza, candidatas[int(indice)], deteccion))
    if not seguras:
        return None
    seguras.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return seguras[0][2], seguras[0][3]


class Estabilizador:
    """Fija el rol dentro de la partida y exige lecturas seguidas.

    Las lecturas pueden espaciarse (frecuencia adaptativa): los plazos
    de 20 s y 45 s se cuentan en segundos reales vía `segundos`, no en
    lecturas. Cambiar de héroe dentro del mismo rol toma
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

    def alimentar(self, deteccion: Deteccion, segundos: float = 1.0) -> tuple[str, str] | None:
        if not deteccion.segura:
            self._candidata, self._cuenta = None, 0
            self._otro_rol = 0
            self._sin_retrato += segundos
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
            self._otro_rol += segundos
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
