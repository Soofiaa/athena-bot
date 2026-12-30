"""TEMPORAL: mide CPU y memoria. Uso: medir_tmp.py viejo|nuevo carpeta"""
import os, sys, time
modo, carpeta = sys.argv[1:3]
sys.path.insert(0, "viejo" if modo == "viejo" else ".")
if modo == "viejo": sys.path.append(".")
import psutil
from pathlib import Path
yo = psutil.Process(); mb = lambda: yo.memory_info().rss / 1e6
import windows
if modo == "viejo":
    import detector as D
    pl = D.cargar_plantillas(Path(carpeta))
else:
    import detector as D
    pl = D.cargar_iconos(carpeta)
from PIL import Image
W, H = 1920, 1080
if os.name == "nt":
    capturar = windows.capturar
else:
    fondo = Image.effect_noise((W, H), 60).convert("RGB")
    capturar = lambda x, y, a, h: fondo.crop((x, y, x + a, y + h))
def medir(nombre, f, seg=6):
    f(); n = 0; c = time.process_time(); t = time.perf_counter()
    while time.perf_counter() - t < seg: f(); n += 1
    ms = (time.process_time() - c) / n * 1000
    print(f"{modo:6} {nombre:34} {ms:8.2f} ms de CPU por vez  ({n} veces)"); return ms
base = mb()
if modo == "viejo":
    x0, y0, x1, y1 = D.caja_esquina(W, H)
    pedazo = lambda: D.detectar_recorte(capturar(100, 900, 84, 98), pl)
    busca = lambda: D.buscar_zona_en_esquina(capturar(x0, y0, x1 - x0, y1 - y0), (W, H), pl)
    a = medir("lectura (zona conocida)", pedazo); b = medir("búsqueda de zona", busca)
    print(f"viejo  en partida reconociendo: {a/2000*100:.2f} % de un núcleo; sin reconocer (menú u otra apariencia): {(a/2000+b/30000)*100:.2f} %")
else:
    x0, y0, x1, y1 = D.caja_habilidades(W, H)
    solo = medir("solo capturar", lambda: capturar(x0, y0, x1 - x0, y1 - y0), 3)
    a = medir("lectura completa", lambda: D.detectar(capturar(x0, y0, x1 - x0, y1 - y0), (W, H), pl))
    print(f"nuevo  siempre (en partida o menú): {a/2000*100:.2f} % de un núcleo; mirando cada 1 s: {a/1000*100:.2f} %")
print(f"{modo:6} memoria: {mb():.0f} MB (tras cargar: {base:.0f} MB)")
if modo == "nuevo" and os.name == "nt":
    # Captura real de Windows de punta a punta: ventana con tarjetas dibujadas.
    import tkinter as tk
    from PIL import ImageTk
    from hud_de_prueba import dibujar_tarjetas
    r = tk.Tk(); r.overrideredirect(True); r.attributes("-topmost", True)
    w, h = r.winfo_screenwidth(), r.winfo_screenheight(); r.geometry(f"{w}x{h}+0+0")
    et = tk.Label(r, bd=0); et.pack()
    print("pantalla del equipo de GitHub:", w, h)
    bien = 0
    for clave in pl.heroes:
        im = ImageTk.PhotoImage(dibujar_tarjetas(Image.new("RGB", (w, h), (70, 90, 110)), pl.dibujos(clave)[:3]))
        et.config(image=im); r.update(); time.sleep(0.05); r.update()
        x0, y0, x1, y1 = D.caja_habilidades(w, h)
        d = D.detectar(windows.capturar(x0, y0, x1 - x0, y1 - y0), (w, h), pl)
        bien += d.segura and (d.rol, d.heroe) == clave
    print(f"captura real de Windows: {bien} de {len(pl)} héroes bien")
