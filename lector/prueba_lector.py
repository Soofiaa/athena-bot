"""Autoprueba de la lógica del lector, sin ventana, sin juego y sin internet.

Usa íconos inventados y una pantalla de mentira, así que corre igual en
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
import iconos
import lector
import numpy as np
from PIL import Image

from hud_de_prueba import dibujar_tarjetas


def icono(numero: int) -> Image.Image:
    """Dibujo inventado, blanco con transparencia como los oficiales."""
    azar = np.random.default_rng(numero)
    forma = Image.fromarray((azar.random((6, 6)) > 0.5).astype("uint8") * 255)
    forma = forma.resize((112, 112), Image.Resampling.NEAREST)
    alfa = Image.new("L", (128, 128), 0)
    alfa.paste(forma, (8, 8))
    imagen = Image.new("RGBA", alfa.size, "white")
    imagen.putalpha(alfa)
    return imagen


HEROES = {(("tanque", "dano", "apoyo")[i % 3], f"heroe-{i}"):
          [icono(i * 10 + n) for n in range(3)] for i in range(45)}
ICONOS = detector.Iconos(HEROES)


def png(imagen: Image.Image) -> bytes:
    archivo = io.BytesIO()
    imagen.save(archivo, "PNG")
    return archivo.getvalue()


def pantalla(ancho: int, alto: int, clave=None, estados=None) -> Image.Image:
    colores = np.random.default_rng(3).integers(50, 110, (alto // 20, ancho // 20, 3), dtype="uint8")
    imagen = Image.fromarray(colores).resize((ancho, alto), Image.Resampling.BICUBIC)
    if clave:
        imagen = dibujar_tarjetas(imagen, [i.getchannel("A") for i in HEROES[clave]], estados)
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
            iconos=ICONOS, estabilizador=detector.Estabilizador(), pausado=False,
            ultimo_aviso=None, proximo_envio=0.0, enviando=False,
            rechazos_seguidos=0, intervalo=1.0, _vinculacion=0, icono=None, codigo=None,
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
    def test_captura_solo_las_habilidades_y_avisa_heroe_y_rol(self):
        self.jugar(300)
        ruta, cuerpo = self.envios[0]
        self.assertEqual(ruta, "/lector/clave-1")
        self.assertEqual(cuerpo, {"hero": "heroe-5", "role": "support"})
        # Nunca la pantalla completa, ni siquiera al empezar a buscar.
        self.assertLess(max(self.capturas), 1920 * 1080 * 0.04)
        self.assertLessEqual(len(self.envios), 2)

    def test_reconoce_en_pocos_segundos(self):
        self.jugar(3)
        self.assertEqual(self.envios[0][1]["hero"], "heroe-5")

    def test_con_el_rol_fijado_mira_cada_2_segundos(self):
        self.jugar(10)
        self.capturas.clear()
        self.jugar(60)
        self.assertLessEqual(len(self.capturas), 31)

    def test_sin_hud_no_avisa_nada_y_mira_menos(self):
        self.pantalla = pantalla(1920, 1080)
        self.jugar(10)
        self.capturas.clear()
        self.jugar(60)
        self.assertEqual(self.envios, [])
        self.assertLessEqual(len(self.capturas), 31)

    def test_segundo_monitor_a_la_izquierda(self):
        self.origen = (-1920, 0)
        self.jugar(20)
        self.assertEqual(self.envios[0][1]["hero"], "heroe-5")

    def test_segundo_monitor_a_la_derecha_con_otra_resolucion(self):
        self.origen = (1920, -180)
        self.pantalla = pantalla(2560, 1440, ("dano", "heroe-4"))
        self.jugar(20)
        self.assertEqual(self.envios[0][1]["hero"], "heroe-4")

    def test_cambio_de_resolucion_sin_calibrar_nada(self):
        self.jugar(20)
        self.pantalla = pantalla(1280, 720, ("apoyo", "heroe-8"))
        self.jugar(8)
        self.assertEqual(self.envios[-1][1]["hero"], "heroe-8")

    def test_una_habilidad_enfriando_no_suelta_el_rol(self):
        self.jugar(10)
        self.pantalla = pantalla(1920, 1080, ("apoyo", "heroe-5"),
                                 ["lista", "enfriando", "enfriando"])
        self.jugar(300)  # aquí no alcanza para decidir, pero sigue siendo el mismo
        self.assertEqual(self.x.estabilizador.actual, ("apoyo", "heroe-5"))

    def test_echo_duplicando_no_cambia_el_rol(self):
        # La copia dura 15 s y muestra las habilidades del héroe copiado.
        self.pantalla = pantalla(1920, 1080, ("dano", "heroe-4"))
        self.jugar(10)
        for copiado in (("tanque", "heroe-3"), ("apoyo", "heroe-5")):
            self.pantalla = pantalla(1920, 1080, copiado)
            self.jugar(15)
            self.assertEqual(self.x.estabilizador.actual, ("dano", "heroe-4"))
            self.pantalla = pantalla(1920, 1080, ("dano", "heroe-4"))
            self.jugar(5)
        self.assertEqual({cuerpo["role"] for _, cuerpo in self.envios}, {"damage"})

    def test_dva_sin_meka_mantiene_tanque(self):
        # Sin meka no hay tarjetas; al rato muere y ve la repetición.
        self.pantalla = pantalla(1920, 1080, ("tanque", "heroe-3"))
        self.jugar(10)
        self.pantalla = pantalla(1920, 1080)
        self.jugar(50)
        self.pantalla = pantalla(1920, 1080, ("dano", "heroe-4"))
        self.jugar(12)
        self.assertEqual(self.x.estabilizador.actual, ("tanque", "heroe-3"))
        self.assertEqual({cuerpo["role"] for _, cuerpo in self.envios}, {"tank"})

    def test_cola_abierta_cambia_cerca_de_los_45_segundos(self):
        self.jugar(10)
        self.pantalla = pantalla(1920, 1080, ("tanque", "heroe-3"))
        self.jugar(40)
        self.assertEqual(self.envios[-1][1]["role"], "support")
        self.jugar(10)
        self.assertEqual(self.envios[-1][1]["role"], "tank")

    def test_sin_overwatch_no_captura(self):
        with mock.patch.object(lector.windows, "area_de_overwatch", lambda: None):
            self.x._ciclo()
        self.assertEqual(self.capturas, [])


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


class DescargaDeIconos(unittest.TestCase):
    def setUp(self):
        carpeta = tempfile.TemporaryDirectory()
        self.addCleanup(carpeta.cleanup)
        self.datos = Path(carpeta.name)
        self.destino = self.datos / "iconos"
        self.heroes = {f"heroe-{i}": {"role": "tank", "abilities": [
            {"name": f"h{n}", "icon": f"https://x/{i}-{n}.png"} for n in range(3)]}
            for i in range(45)}
        self.malas, self.pedidas, self.sin_red = {}, [], False
        for objeto, nombre, valor in (
                (iconos.urllib.request, "urlopen", self.abrir),
                (iconos.time, "sleep", lambda s: None)):
            parche = mock.patch.object(objeto, nombre, valor)
            parche.start()
            self.addCleanup(parche.stop)

    def abrir(self, peticion, timeout=None):
        url = getattr(peticion, "full_url", peticion)
        self.pedidas.append(url)
        if self.sin_red:
            raise OSError("sin internet")
        malo = self.malas.get(url)
        if isinstance(malo, Exception):
            raise malo
        if malo is not None:
            return io.BytesIO(malo)
        if url.endswith("/heroes"):
            return io.BytesIO(json.dumps(
                [{"key": k, "role": h["role"]} for k, h in self.heroes.items()]).encode())
        if "/heroes/" in url:
            return io.BytesIO(json.dumps(self.heroes[url.rsplit("/", 1)[1]]).encode())
        return io.BytesIO(png(icono(sum(map(ord, url)))))

    def bajar(self):
        self.pedidas.clear()
        return iconos.actualizar_iconos(self.destino, "1.4.0")

    def vencer(self, dias=8):
        for marca in (".actualizado", ".revisado"):
            archivo = self.destino / marca
            if archivo.exists():
                viejo = archivo.stat().st_mtime - dias * 86400
                iconos.os.utime(archivo, (viejo, viejo))

    def cargados(self):
        return {heroe: rol for rol, heroe in detector.cargar_iconos(self.destino).heroes}

    def test_primera_descarga(self):
        self.assertTrue(self.bajar())
        self.assertEqual(len(self.cargados()), 45)
        self.assertEqual(len(list(self.destino.glob("*.png"))), 135)

    def test_recien_revisado_no_usa_internet(self):
        self.bajar()
        self.assertTrue(self.bajar())
        self.assertEqual(self.pedidas, [])

    def test_sin_internet_sigue_con_lo_descargado(self):
        self.bajar()
        self.vencer()
        self.sin_red = True
        self.assertTrue(self.bajar())
        self.assertEqual(len(self.cargados()), 45)

    def test_sin_internet_la_primera_vez_avisa_que_no_puede(self):
        self.sin_red = True
        self.assertFalse(self.bajar())

    def test_heroe_nuevo_llega_al_dia_siguiente_y_solo_se_baja_ese(self):
        self.bajar()
        self.vencer(dias=2)
        self.heroes["nuevo"] = {"role": "support", "abilities": [
            {"name": str(n), "icon": f"https://x/nuevo-{n}.png"} for n in range(2)]}
        self.bajar()
        self.assertEqual(self.cargados()["nuevo"], "apoyo")
        self.assertEqual(len(self.pedidas), 1 + 1 + 2)  # lista, ficha y dos íconos

    def test_cambio_de_rol_llega_al_dia_siguiente(self):
        self.bajar()
        self.vencer(dias=2)
        self.heroes["heroe-0"]["role"] = "support"
        self.bajar()
        self.assertEqual(self.cargados()["heroe-0"], "apoyo")

    def test_icono_redisenado_llega_con_la_revision_semanal(self):
        self.bajar()
        self.vencer()
        self.heroes["heroe-0"]["abilities"][0]["icon"] = "https://x/redisenado.png"
        self.bajar()
        nombres = {archivo.name for archivo in self.destino.glob("*.png")}
        self.assertIn("redisenado.png", nombres)
        self.assertNotIn("0-0.png", nombres)  # el que ya nadie usa se borra

    def test_descarga_a_medias_no_se_guarda_y_se_reintenta(self):
        self.malas = {"https://x/7-0.png": png(icono(1))[:200],
                      "https://x/8-0.png": b"<html>error</html>"}
        self.assertTrue(self.bajar())
        self.assertFalse((self.destino / "7-0.png").exists())
        self.assertNotIn("heroe-7", self.cargados())  # a medias no participa
        self.malas = {}
        self.bajar()
        self.assertEqual(len(self.cargados()), 45)
        self.assertEqual({u.split("-")[0] for u in self.pedidas if u.endswith("png")},
                         {"https://x/7", "https://x/8"})  # solo los que faltaban

    def test_si_falla_la_ficha_de_un_heroe_se_conserva_la_anterior(self):
        self.bajar()
        self.vencer()
        self.malas = {f"{iconos.OVERFAST}/heroes/heroe-3": OSError("429")}
        self.bajar()
        self.assertEqual(len(self.cargados()), 45)

    def test_un_heroe_que_siempre_falla_no_hace_pedir_todo_cada_hora(self):
        self.bajar()
        self.vencer()
        self.heroes["roto"] = {"role": "tank", "abilities": []}
        self.bajar()
        self.assertEqual(len(self.pedidas), 1 + 46)  # la revisión semanal
        self.bajar()
        self.assertEqual(self.pedidas, [f"{iconos.OVERFAST}/heroes",
                                        f"{iconos.OVERFAST}/heroes/roto"])

    def test_lista_recortada_no_borra_lo_que_ya_funciona(self):
        self.bajar()
        self.vencer()
        self.heroes = dict(list(self.heroes.items())[:5])
        self.assertTrue(self.bajar())
        self.assertEqual(len(self.cargados()), 45)

    def test_no_sale_de_la_carpeta_ni_lee_archivos_del_pc(self):
        self.heroes["../../fuera"] = {"role": "tank", "abilities": []}
        self.heroes["local"] = {"role": "tank", "abilities": [
            {"name": "a", "icon": "file:///etc/passwd"},
            {"name": "b", "icon": "https://x/../../../fuera.png"},
            {"name": "c", "icon": "https://x/..%2f..%2ffuera.png"}]}
        self.bajar()
        self.assertFalse(any("passwd" in u or "fuera" in u for u in self.pedidas))
        self.assertEqual({p.name for p in self.datos.iterdir()}, {"iconos"})

    def test_primer_arranque_sin_iconos(self):
        x = lector.Lector.__new__(lector.Lector)
        x.datos = self.datos
        x._cargar_iconos()
        self.assertIsNone(x.iconos)

    def test_un_icono_danado_en_disco_no_apaga_el_lector(self):
        self.bajar()
        (self.destino / "3-0.png").write_bytes(b"a medias")
        x = lector.Lector.__new__(lector.Lector)
        x.datos = self.datos
        x._cargar_iconos()
        self.assertEqual(len(x.iconos), 44)
        self.bajar()
        self.assertEqual(len(self.cargados()), 45)

    def test_al_actualizar_se_borran_los_retratos_de_versiones_anteriores(self):
        viejos = self.datos / "plantillas"
        viejos.mkdir()
        (viejos / "apoyo__ana.png").write_bytes(b"x")
        (viejos / ".actualizado").write_text("1")
        (viejos / "algo-mio.txt").write_text("no es del lector")
        x = lector.Lector.__new__(lector.Lector)
        x.datos, x.config = self.datos, {"clave": "c", "zonas": {"1920x1080": [0, 0, 1, 1]}}
        x._limpiar_version_anterior()
        self.assertEqual([p.name for p in viejos.iterdir()], ["algo-mio.txt"])
        self.assertEqual(json.loads((self.datos / "config.json").read_text()), {"clave": "c"})


if __name__ == "__main__":
    unittest.main()
