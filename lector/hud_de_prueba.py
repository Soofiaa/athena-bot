"""Dibuja tarjetas de habilidad como las del HUD real. Solo para las pruebas.

Medidas tomadas de capturas reales 1920x1080 (Sombra y Hanzo): tarjeta
blanca de 64 px con el dibujo oscuro de 48 px, una cada 78 px, y todo el
HUD inclinado. El aspecto «enfriando» es una SUPOSICIÓN hasta tener una
captura real: sirve para probar que ante la duda no se inventa un rol, no
para afirmar que ese estado se reconoce.
"""

from __future__ import annotations

from PIL import Image, ImageDraw, ImageFont

BASE = 1080
PENDIENTE = 0.069
ESTADOS = {  # fondo y dibujo
    "lista": ((238, 238, 240, 240), (35, 35, 38, 255)),
    "bloqueada": ((150, 0, 35, 150), (255, 45, 110, 255)),
    "enfriando": ((25, 28, 36, 190), (150, 155, 165, 130)),
}


def dibujar_tarjetas(pantalla: Image.Image, dibujos, estados=None, derecha: int = 1639):
    """`dibujos`: canal alfa de cada ícono, de izquierda a derecha."""
    estados = estados or ["lista"] * len(dibujos)
    escala = pantalla.height / BASE
    fino, ancho = 4, 78 * len(dibujos)
    capa = Image.new("RGBA", (ancho * fino, 110 * fino))
    lapiz = ImageDraw.Draw(capa)
    for n, (dibujo, estado) in enumerate(zip(dibujos, estados)):
        x = n * 78 * fino
        fondo, tinta = ESTADOS[estado]
        lapiz.rectangle((x, 0, x + 64 * fino, 63 * fino), fill=fondo)
        figura = dibujo.resize((round(48 * fino * dibujo.width / dibujo.height), 48 * fino))
        color = Image.new("RGBA", figura.size, tinta)
        color.putalpha(figura.point(lambda v, t=tinta[3]: v * t // 255))
        capa.alpha_composite(color, (x + (64 * fino - figura.width) // 2, 8 * fino))
        if estado == "bloqueada":
            lapiz.line((x, 63 * fino, x + 64 * fino, 0), fill=(255, 30, 70, 255), width=3 * fino)
        if estado == "enfriando":
            lapiz.text((x + 32 * fino, 32 * fino), "7", font=ImageFont.load_default(34 * fino),
                       anchor="mm", fill="white")
    capa = capa.transform(capa.size, Image.Transform.AFFINE,
                          (1, 0, 0, -PENDIENTE, 1, 0), Image.Resampling.BICUBIC)
    capa = capa.resize((max(1, round(ancho * escala)), max(1, round(110 * escala))),
                       Image.Resampling.LANCZOS)
    x = pantalla.width - round((1920 - (derecha - ancho + 14)) * escala)
    # Fila de tarjetas de la captura real: arriba en y=892 para x=1230.
    y = round((892 + PENDIENTE * (derecha - ancho + 14 - 1230)) * escala)
    caja = (x, y, x + capa.width, y + capa.height)
    zona = pantalla.crop(caja).convert("RGBA")
    zona.alpha_composite(capa)
    salida = pantalla.copy()
    salida.paste(zona.convert("RGB"), caja)
    return salida
