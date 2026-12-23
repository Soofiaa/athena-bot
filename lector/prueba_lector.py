"""Autoprueba de la lógica del lector, sin ventana, sin juego y sin internet.

Usa retratos inventados y una pantalla de mentira, así que corre igual en
Windows, Linux o CI. Lo que depende de Windows (bandeja, captura real) se
prueba a mano: la lista está en README.md.
Uso: python prueba_lector.py
"""

from __future__ import annotations

import io
import json
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

import detector  # antes que numpy: fija sus hilos
import lector
import numpy as np
from PIL import Image, ImageDraw


def retrato(numero: int) -> Image.Image:
    azar = np.random.default_rng(numero)
    colores = (azar.random((9, 9, 3)) * 255).astype("uint8")
    imagen = Image.fromarray(colores).resize((128, 128), Image.Resampling.BICUBIC).convert("RGBA")
    forma = Image.new("L", imagen.size, 0)
    dibujo = ImageDraw.Draw(forma)
    dibujo.ellipse((30, 15, 98, 85), fill=255)
    dibujo.rectangle((10, 82, 118, 128), fill=255)
    imagen.putalpha(forma)
    return imagen


RETRATOS = {(("tanque", "dano", "apoyo")[i % 3], f"heroe-{i}"): retrato(i) for i in range(45)}
PLANTILLAS = detector.Plantillas(RETRATOS)


def png(imagen: Image.Image) -> bytes:
    archivo = io.BytesIO()
    imagen.save(archivo, "PNG")
    return archivo.getvalue()


def pantalla(ancho: int, alto: int, clave=None) -> Image.Image:
    colores = np.random.default_rng(3).integers(50, 110, (alto // 20, ancho // 20, 3), dtype="uint8")
    imagen = Image.fromarray(colores).resize((ancho, alto), Image.Resampling.BICUBIC)
    if clave:
        lado = int(alto * 0.125)
        chico = RETRATOS[clave].resize((lado, lado))
        imagen.paste(chico, (int(ancho * 0.015), alto - lado - int(alto * 0.01)), chico)
    return imagen


class Reloj:
    """time de mentira: monotonic() avanza solo cuando la prueba lo pide."""

    def __init__(self):
        self.ahora = 1000.0

    def monotonic(self):
        return self.ahora

    def time(self):
        return self.ahora

    def sleep(self, segundos):
        self.ahora += segundos


class HiloInmediato:
    def __init__(self, target, args=(), daemon=None):
        self.start = lambda: target(*args)


class ConLector(unittest.TestCase):
    def setUp(self):
        carpeta = tempfile.TemporaryDirectory()
        self.addCleanup(carpeta.cleanup)
        self.reloj = Reloj()
        self.capturas, self.envios = [], []
        self.respuesta = 200
        self.pantalla = pantalla(1920, 1080, ("apoyo", "heroe-5"))
        self.origen = (0, 0)
        for nombre, valor in (("time", self.reloj), ("pedir_json", self.pedir)):
            parche = mock.patch.object(lector, nombre, valor)
            parche.start()
            self.addCleanup(parche.stop)
        parche = mock.patch.object(lector.windows, "capturar", self.capturar)
        parche.start()
        self.addCleanup(parche.stop)
        parche = mock.patch.object(lector.threading, "Thread", HiloInmediato)
        parche.start()
        self.addCleanup(parche.stop)

        self.x = lector.Lector.__new__(lector.Lector)
        adorno = mock.MagicMock()
        adorno.after = lambda ms, funcion=None, *args: funcion(*args) if ms == 0 else None
        self.x.__dict__.update(
            datos=Path(carpeta.name), config={"clave": "clave-1"}, t=lector.TEXTOS["es"],
            plantillas=PLANTILLAS, estabilizador=detector.Estabilizador(), pausado=False,
            ultimo_aviso=None, proximo_envio=0.0, enviando=False, sin_detectar=0,
            rechazos_seguidos=0, tamano_juego=None, ultima_busqueda=float("-inf"),
            espera_busqueda=5.0, intervalo=1.0, _vinculacion=0, icono=None, codigo=None,
            ventana=adorno, estado=adorno, detalle=adorno, etiqueta_codigo=adorno,
            pildora=adorno, boton_esconder=adorno, boton_copiar=adorno, boton_pausa=adorno,
            boton_desvincular=adorno, boton_salir=adorno)

    def capturar(self, x, y, ancho, alto):
        self.capturas.append(ancho * alto)
        ox, oy = self.origen
        return self.pantalla.crop((x - ox, y - oy, x - ox + ancho, y - oy + alto))

    def pedir(self, ruta, cuerpo=None):
        self.envios.append((ruta, cuerpo))
        if isinstance(self.respuesta, Exception):
            raise self.respuesta
        return self.respuesta, {}

    def jugar(self, segundos):
        fin = self.reloj.ahora + segundos
        while self.reloj.ahora < fin:
            self.reloj.ahora += self.x._detectar_una_vez(self.origen + self.pantalla.size)


class Deteccion(ConLector):
    def test_captura_solo_el_retrato_y_avisa_heroe_y_rol(self):
        self.jugar(300)
        ruta, cuerpo = self.envios[0]
        self.assertEqual(ruta, "/lector/clave-1")
        self.assertEqual(cuerpo, {"hero": "heroe-5", "role": "support"})
        total = 1920 * 1080
        self.assertLess(max(self.capturas), total * 0.05)  # la búsqueda, una vez
        self.assertLess(sorted(self.capturas)[-2], total * 0.02)  # lo de siempre
        self.assertLessEqual(len(self.envios), 2)

    def test_segundo_monitor_a_la_izquierda(self):
        self.origen = (-1920, 0)
        self.jugar(20)
        self.assertEqual(self.envios[0][1]["hero"], "heroe-5")

    def test_cambio_de_resolucion_busca_de_nuevo_al_tiro(self):
        self.jugar(20)
        self.pantalla = pantalla(2560, 1440)  # menú: la espera crece a 30 s
        self.jugar(120)
        self.pantalla = pantalla(1280, 720, ("tanque", "heroe-3"))
        self.jugar(8)
        self.assertEqual(self.envios[-1][1]["hero"], "heroe-3")

    def test_zona_danada_en_la_config_se_ignora(self):
        for mala in ([1], None, ["a"] * 4, [0, 0, 9e9, 9e9]):
            self.x.config["zonas"] = {"1920x1080": mala}
            self.assertIsNone(self.x._zona(1920, 1080))
        self.x.config["zonas"] = "basura"
        self.jugar(20)
        self.assertEqual(self.envios[0][1]["hero"], "heroe-5")

    def test_sin_overwatch_no_captura(self):
        with mock.patch.object(lector.windows, "area_de_overwatch", lambda: None):
            self.x._ciclo()
        self.assertEqual(self.capturas, [])

    def test_buscar_en_la_esquina_cubre_todas_las_zonas(self):
        for ancho, alto in ((1920, 1080), (3840, 2160), (3440, 1440), (1280, 720)):
            x0, y0, x1, y1 = detector.caja_esquina(ancho, alto)
            for zona in detector.zonas_candidatas():
                for a, b, c, d in detector._zonas_refinadas(zona):
                    if b <= 0.895 and a <= 0.036:
                        self.assertGreaterEqual(b * alto, y0)
                        self.assertLessEqual(c * ancho, x1)


class Avisos(ConLector):
    def test_repite_poco_y_reintenta_si_falla(self):
        def avisar():
            self.x._avisar("apoyo", "ana")
            return len(self.envios)
        self.assertEqual([avisar(), avisar()], [1, 1])
        self.reloj.ahora += 299
        self.assertEqual(avisar(), 1)
        self.reloj.ahora += 2
        self.respuesta = OSError("servidor caído")
        self.assertEqual(avisar(), 2)
        self.reloj.ahora += 21
        self.assertEqual(avisar(), 3)
        self.x._avisar("tanque", "dva")  # un cambio no espera
        self.assertEqual(self.envios[-1][1]["role"], "tank")

    def test_tres_rechazos_cortan_el_acceso_uno_no(self):
        self.x._iniciar_vinculacion = mock.Mock()
        self.respuesta = 404
        for esperado in ("clave-1", "clave-1", None):
            self.x._avisar("apoyo", "ana")
            self.assertEqual(self.x.config.get("clave"), esperado)
            self.reloj.ahora += 21
        self.x._iniciar_vinculacion.assert_called_once_with("revocado")

    def test_rechazo_atrasado_no_corta_una_clave_nueva(self):
        self.x.config["clave"] = "clave-2"
        self.x._acceso_cortado("clave-1")
        self.assertEqual(self.x.config["clave"], "clave-2")


class Vinculacion(ConLector):
    def test_cae_el_servidor_vence_el_codigo_y_al_final_vincula(self):
        self.x.config = {}
        inicio = lambda n: (200, {"codigo": f"COD-{n}", "secreto": f"s{n}"})
        guion = [OSError("caído")] * 1500 + [
            (429, {}), inicio(1), (200, {"estado": "esperando"}), OSError("corte"),
            (200, {"estado": "vencido"}), inicio(2), (200, {"estado": "sin-acceso"}),
            inicio(3), (200, {"estado": "ok", "clave": "nueva", "idioma": "en"})]

        def pedir(ruta, cuerpo=None):
            paso = guion.pop(0)
            if isinstance(paso, Exception):
                raise paso
            return paso

        self.x.ventana.deiconify.reset_mock()
        with mock.patch.object(lector, "pedir_json", pedir):
            self.x._iniciar_vinculacion()
        self.assertEqual(self.x.config, {"clave": "nueva", "idioma": "en"})
        self.assertEqual(json.loads((self.x.datos / "config.json").read_text()), self.x.config)
        # Un código vencido no vuelve a abrir la ventana en la cara.
        self.x.ventana.deiconify.assert_called_once()

    def test_config_danada_no_bota_el_programa(self):
        for basura in ("", "[]", "{a medias", "null"):
            (self.x.datos / "config.json").write_text(basura)
            self.assertEqual(self.x._cargar_config(), {})


class Bandeja(ConLector):
    def test_salir_no_toca_la_ventana_desde_el_hilo_de_la_bandeja(self):
        self.x.icono = types.SimpleNamespace(visible=True)
        self.x.ventana = None  # tocarla reventaría
        with mock.patch.object(lector.os, "_exit") as salida:
            self.x._salir()
        salida.assert_called_once_with(0)
        self.assertFalse(self.x.icono.visible)

    def test_cerrar_con_la_x_no_deja_la_ventana_perdida(self):
        self.x._ocultar()  # la bandeja no partió
        self.x.ventana.iconify.assert_called_once()
        self.x.ventana.withdraw.assert_not_called()
        self.x.icono = object()
        self.x._ocultar()
        self.x.ventana.withdraw.assert_called_once()


class Retratos(unittest.TestCase):
    def setUp(self):
        carpeta = tempfile.TemporaryDirectory()
        self.addCleanup(carpeta.cleanup)
        self.destino = Path(carpeta.name) / "plantillas"
        self.heroes = [{"key": f"heroe-{i}", "role": "tank", "portrait": f"https://x/{i}.png"}
                       for i in range(45)]
        self.malas = {}
        self.pedidas = []
        parche = mock.patch.object(lector.urllib.request, "urlopen", self.abrir)
        parche.start()
        self.addCleanup(parche.stop)

    def abrir(self, peticion, timeout=None):
        url = getattr(peticion, "full_url", peticion)
        if "/heroes" in url:
            return io.BytesIO(json.dumps(self.heroes).encode())
        self.pedidas.append(url)
        return io.BytesIO(self.malas.get(url, png(retrato(1))))

    def nombres(self):
        return {archivo.name for archivo in self.destino.glob("*.png")}

    def test_descarga_a_medias_no_se_guarda_y_se_reintenta(self):
        self.malas = {"https://x/7.png": png(retrato(1))[:300],
                      "https://x/8.png": b"<html>error</html>"}
        self.assertTrue(lector.actualizar_plantillas(self.destino))
        self.assertEqual(len(self.nombres()), 43)
        self.assertFalse((self.destino / ".actualizado").exists())
        self.malas, self.pedidas = {}, []
        lector.actualizar_plantillas(self.destino)
        self.assertEqual(self.pedidas, ["https://x/7.png", "https://x/8.png"])

    def test_no_sale_de_la_carpeta_ni_lee_archivos_del_pc(self):
        self.heroes += [{"key": "../../fuera", "role": "tank", "portrait": "https://x/f.png"},
                        {"key": "local", "role": "tank", "portrait": "file:///etc/passwd"}]
        lector.actualizar_plantillas(self.destino)
        self.assertEqual(len(self.nombres()), 45)
        self.assertEqual(len(self.pedidas), 45)

    def test_heroe_renombrado_no_deja_un_duplicado(self):
        lector.actualizar_plantillas(self.destino)
        (self.destino / ".actualizado").unlink()
        self.heroes[0]["key"] = "nombre-nuevo"
        lector.actualizar_plantillas(self.destino)
        self.assertIn("tanque__nombre-nuevo.png", self.nombres())
        self.assertNotIn("tanque__heroe-0.png", self.nombres())

    def test_primer_arranque_sin_retratos(self):
        x = lector.Lector.__new__(lector.Lector)
        x.datos = self.destino.parent
        x._cargar_plantillas()
        self.assertIsNone(x.plantillas)

    def test_un_retrato_danado_en_disco_no_apaga_el_lector(self):
        lector.actualizar_plantillas(self.destino)
        (self.destino / "tanque__heroe-3.png").write_bytes(b"a medias")
        x = lector.Lector.__new__(lector.Lector)
        x.datos = self.destino.parent
        x._cargar_plantillas()
        self.assertEqual(len(x.plantillas), 88)
        self.assertFalse((self.destino / ".actualizado").exists())
        lector.actualizar_plantillas(self.destino)
        self.assertEqual(len(self.nombres()), 45)


if __name__ == "__main__":
    unittest.main()
