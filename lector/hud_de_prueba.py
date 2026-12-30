"""Dibuja tarjetas de habilidad como las del HUD real. Solo para las pruebas.

Medidas tomadas de capturas reales 1920x1080 (Sombra y Hanzo): tarjeta
blanca de 64 px con el dibujo oscuro de 48 px, una cada 78 px, y todo el
HUD inclinado. «Enfriando» imita la captura real de Vendetta: tarjeta gris
transparente que se llena de rosado desde abajo, con los segundos encima.
"""

from __future__ import annotations

from PIL import Image, ImageDraw, ImageFont

BASE = 1080
PENDIENTE = 0.069
ESTADOS = {  # fondo y dibujo
    "lista": ((238, 238, 240, 240), (35, 35, 38, 255)),
    "bloqueada": ((150, 0, 35, 150), (255, 45, 110, 255)),
    "enfriando": ((115, 115, 120, 170), (45, 40, 50, 215)),
}
LLENO = {"enfriando": 0.5, "recién usada": 0.05, "casi lista": 0.9}
ESTADOS.update({estado: ESTADOS["enfriando"] for estado in LLENO})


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
        if estado in LLENO:
            nivel = round(63 * (1 - LLENO[estado])) * fino
            lapiz.rectangle((x, nivel, x + 64 * fino, 63 * fino), fill=(240, 115, 220, 240))
            lapiz.line((x, nivel, x + 64 * fino, nivel), fill="white", width=2 * fino)
        figura = dibujo.resize((round(48 * fino * dibujo.width / dibujo.height), 48 * fino))
        color = Image.new("RGBA", figura.size, tinta)
        color.putalpha(figura.point(lambda v, t=tinta[3]: v * t // 255))
        capa.alpha_composite(color, (x + (64 * fino - figura.width) // 2, 8 * fino))
        if estado == "bloqueada":
            lapiz.line((x, 63 * fino, x + 64 * fino, 0), fill=(255, 30, 70, 255), width=3 * fino)
        if estado in LLENO:
            lapiz.text((x + 32 * fino, 32 * fino), "4", font=ImageFont.load_default(38 * fino),
                       anchor="mm", fill="white", stroke_width=2 * fino, stroke_fill="black")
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
