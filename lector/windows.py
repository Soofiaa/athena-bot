"""Todo lo que el lector le pide a Windows, junto y a la vista.

Tres cosas: saber si Overwatch es la ventana activa y dónde está,
copiar un pedacito de la pantalla, y que haya una sola copia abierta.
De otros programas solo se mira el nombre del que está en primer plano:
nunca su memoria, sus teclas ni sus archivos.
"""

from __future__ import annotations

import ctypes
import os
from contextlib import contextmanager
from ctypes import wintypes as w

from PIL import Image

EN_WINDOWS = os.name == "nt"

if EN_WINDOWS:
    # Instancias propias (no ctypes.windll, que comparte las firmas con
    # pystray y Pillow) y con los tipos declarados: en 64 bits un handle
    # sin tipo se puede cortar.
    _user32 = ctypes.WinDLL("user32", use_last_error=True)
    _gdi32 = ctypes.WinDLL("gdi32", use_last_error=True)
    _kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

    def _firma(funcion, resultado, *argumentos):
        funcion.restype, funcion.argtypes = resultado, argumentos

    _firma(_user32.GetForegroundWindow, w.HWND)
    _firma(_user32.GetWindowThreadProcessId, w.DWORD, w.HWND, w.LPDWORD)
    _firma(_user32.GetWindowTextW, ctypes.c_int, w.HWND, w.LPWSTR, ctypes.c_int)
    _firma(_user32.IsIconic, w.BOOL, w.HWND)
    _firma(_user32.GetClientRect, w.BOOL, w.HWND, w.LPRECT)
    _firma(_user32.ClientToScreen, w.BOOL, w.HWND, w.LPPOINT)
    _firma(_user32.GetDC, w.HDC, w.HWND)
    _firma(_user32.ReleaseDC, ctypes.c_int, w.HWND, w.HDC)
    _firma(_user32.AllowSetForegroundWindow, w.BOOL, w.DWORD)
    _firma(_gdi32.CreateCompatibleDC, w.HDC, w.HDC)
    _firma(_gdi32.CreateCompatibleBitmap, w.HBITMAP, w.HDC, ctypes.c_int, ctypes.c_int)
    _firma(_gdi32.SelectObject, w.HGDIOBJ, w.HDC, w.HGDIOBJ)
    _firma(_gdi32.BitBlt, w.BOOL, w.HDC, ctypes.c_int, ctypes.c_int, ctypes.c_int,
           ctypes.c_int, w.HDC, ctypes.c_int, ctypes.c_int, w.DWORD)
    _firma(_gdi32.GetDIBits, ctypes.c_int, w.HDC, w.HBITMAP, w.UINT, w.UINT,
           ctypes.c_void_p, ctypes.c_void_p, w.UINT)
    _firma(_gdi32.DeleteObject, w.BOOL, w.HGDIOBJ)
    _firma(_gdi32.DeleteDC, w.BOOL, w.HDC)
    _firma(_kernel32.OpenProcess, w.HANDLE, w.DWORD, w.BOOL, w.DWORD)
    _firma(_kernel32.QueryFullProcessImageNameW, w.BOOL, w.HANDLE, w.DWORD, w.LPWSTR, w.LPDWORD)
    _firma(_kernel32.CloseHandle, w.BOOL, w.HANDLE)
    _firma(_kernel32.CreateEventW, w.HANDLE, w.LPVOID, w.BOOL, w.BOOL, w.LPCWSTR)
    _firma(_kernel32.CreateMutexW, w.HANDLE, w.LPVOID, w.BOOL, w.LPCWSTR)
    _firma(_kernel32.SetEvent, w.BOOL, w.HANDLE)
    _firma(_kernel32.WaitForSingleObject, w.DWORD, w.HANDLE, w.DWORD)


@contextmanager
def _pixeles_reales():
    """Medidas en píxeles reales aunque Windows use escala de 125 % o 150 %.

    Solo afecta a este hilo y mientras dura el bloque: la ventana del
    lector se sigue viendo del mismo tamaño que siempre.
    """
    try:
        cambiar = _user32.SetThreadDpiAwarenessContext  # Windows 10 1607 o posterior
    except AttributeError:
        yield
        return
    cambiar.restype, cambiar.argtypes = ctypes.c_void_p, (ctypes.c_void_p,)
    anterior = cambiar(ctypes.c_void_p(-3))  # PER_MONITOR_AWARE
    try:
        yield
    finally:
        if anterior:
            cambiar(ctypes.c_void_p(anterior))


def _es_overwatch(ventana) -> bool:
    pid = w.DWORD(0)
    _user32.GetWindowThreadProcessId(ventana, ctypes.byref(pid))
    proceso = _kernel32.OpenProcess(0x1000, False, pid.value)  # QUERY_LIMITED: solo el nombre
    if proceso:
        try:
            ruta = ctypes.create_unicode_buffer(1024)
            largo = w.DWORD(1024)
            if _kernel32.QueryFullProcessImageNameW(proceso, 0, ruta, ctypes.byref(largo)):
                return os.path.basename(ruta.value).lower() == "overwatch.exe"
        finally:
            _kernel32.CloseHandle(proceso)
    # Windows no dejó ver el nombre del programa: decide el título.
    titulo = ctypes.create_unicode_buffer(64)
    _user32.GetWindowTextW(ventana, titulo, 64)
    return titulo.value.strip().lower() == "overwatch"


def area_de_overwatch() -> tuple[int, int, int, int] | None:
    """(x, y, ancho, alto) del juego en la pantalla, o None.

    None si Overwatch no es la ventana activa o está minimizado. Ante la
    duda también es None: el lector no mira la pantalla si no sabe que
    es el juego. Al partir de la ventana y no del monitor, da lo mismo
    en qué monitor esté, la resolución, o si se juega en ventana.
    """
    if not EN_WINDOWS:
        return None
    ventana = _user32.GetForegroundWindow()
    if not ventana or _user32.IsIconic(ventana) or not _es_overwatch(ventana):
        return None
    with _pixeles_reales():
        interior, origen = w.RECT(), w.POINT(0, 0)
        if not (_user32.GetClientRect(ventana, ctypes.byref(interior))
                and _user32.ClientToScreen(ventana, ctypes.byref(origen))):
            return None
    if interior.right < 320 or interior.bottom < 240:  # aún abriéndose
        return None
    return origen.x, origen.y, interior.right, interior.bottom


class _CabeceraBitmap(ctypes.Structure):
    _fields_ = [("biSize", w.DWORD), ("biWidth", w.LONG), ("biHeight", w.LONG),
                ("biPlanes", w.WORD), ("biBitCount", w.WORD), ("biCompression", w.DWORD),
                ("biSizeImage", w.DWORD), ("biXPelsPerMeter", w.LONG),
                ("biYPelsPerMeter", w.LONG), ("biClrUsed", w.DWORD),
                ("biClrImportant", w.DWORD)]


def capturar(x: int, y: int, ancho: int, alto: int) -> Image.Image:
    """Copia a memoria SOLO ese rectángulo de la pantalla.

    ImageGrab.grab(bbox=...) de Pillow no sirve para esto: en Windows
    copia la pantalla completa y la recorta después.
    """
    with _pixeles_reales():
        pantalla = _user32.GetDC(None)
        if not pantalla:
            raise OSError("Windows no dejó mirar la pantalla")
        memoria = mapa = None
        try:
            memoria = _gdi32.CreateCompatibleDC(pantalla)
            mapa = _gdi32.CreateCompatibleBitmap(pantalla, ancho, alto)
            anterior = _gdi32.SelectObject(memoria, mapa)
            copiado = _gdi32.BitBlt(memoria, 0, 0, ancho, alto, pantalla, x, y, 0x00CC0020)
            _gdi32.SelectObject(memoria, anterior)
            # 32 bits por píxel y alto negativo: filas de arriba a abajo.
            cabecera = _CabeceraBitmap(biSize=ctypes.sizeof(_CabeceraBitmap), biWidth=ancho,
                                       biHeight=-alto, biPlanes=1, biBitCount=32)
            datos = ctypes.create_string_buffer(ancho * alto * 4)
            if not copiado or _gdi32.GetDIBits(
                    memoria, mapa, 0, alto, datos, ctypes.byref(cabecera), 0) != alto:
                raise OSError("no se pudo copiar el pedacito de pantalla")
        finally:
            if mapa:
                _gdi32.DeleteObject(mapa)
            if memoria:
                _gdi32.DeleteDC(memoria)
            _user32.ReleaseDC(None, pantalla)
    return Image.frombytes("RGB", (ancho, alto), datos.raw, "raw", "BGRX", 0, 1)


def instancia_unica() -> tuple[bool, int | None]:
    """(¿es la primera copia?, evento «muéstrate»).

    Si ya hay una copia abierta, le pide que muestre su ventana.
    """
    if not EN_WINDOWS:
        return True, None
    evento = _kernel32.CreateEventW(None, False, False, "AthenaLectorMostrar")
    # El mutex queda tomado hasta que el proceso termina.
    ctypes.set_last_error(0)
    _kernel32.CreateMutexW(None, False, "AthenaLector")
    if ctypes.get_last_error() != 183:  # ERROR_ALREADY_EXISTS
        return True, evento
    # Quien recibió el clic es esta copia: le cede a la otra el permiso
    # de ponerse al frente, si no Windows solo haría parpadear su botón.
    _user32.AllowSetForegroundWindow(0xFFFFFFFF)
    _kernel32.SetEvent(evento)
    return False, None


def esperar_evento(evento: int) -> bool:
    """Duerme, sin gastar CPU, hasta que otra copia pida mostrar la ventana."""
    return _kernel32.WaitForSingleObject(evento, 0xFFFFFFFF) == 0
