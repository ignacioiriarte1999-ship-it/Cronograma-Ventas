"""Genera los íconos de la app a partir de una sola definición.

Antes los PNG estaban en el repositorio sin fuente: para cambiar el ícono
había que abrir un editor y acertarle al tamaño y al margen. Acá el ícono se
define una vez, como una lista de figuras, y de ahí salen tanto el favicon SVG
que va embebido en el HTML como los PNG.

  python3 herramientas/icono.py generar

El ícono son las dos pastillas del cronograma —la de mañana y la de tarde—
porque es lo único que dice de qué se trata la app incluso a 16 píxeles.

Rasteriza en Python, sin depender de nada instalado. Antes usaba qlmanage, que
viene con macOS, y eso traía dos problemas: sólo funcionaba ahí, y qlmanage
genera miniaturas de Quick Look, que vienen aplanadas sobre blanco. Las
esquinas de afuera del cuadrado redondeado salían blancas opacas en vez de
transparentes, y sobre un fondo oscuro se veían como cuatro puntas claras.
Todas las figuras son rectángulos redondeados, así que dibujarlas acá es
exacto y barato.
"""
import math
import os
import re
import struct
import sys
import zlib

AZUL = '#1d4ed8'
AMBAR = '#f5b53d'
BLANCO = '#ffffff'

DESTINO = 'public/iconos'
HTML = 'public/index.html'

# Cada figura es (x, y, ancho, alto, radio, color) en un lienzo de 512.
# La pastilla de tarde es más corta: no es un signo igual, son dos turnos de
# peso distinto.
PASTILLAS = (
    (96, 150, 320, 84, 42, BLANCO),
    (96, 278, 224, 84, 42, AMBAR),
)
FONDO_REDONDEADO = (0, 0, 512, 512, 112, AZUL)
FONDO_A_SANGRE = (0, 0, 512, 512, 0, AZUL)

# Para el manifest en modo `maskable` el sistema recorta la forma que quiera
# —círculo, cuadrado, gota— y sólo garantiza el 80% central. Por eso el fondo
# va a sangre y el contenido se achica a ese 80%.
MARGEN_SEGURO = 0.8


def escalar(figuras, k):
    """Achica las figuras hacia el centro del lienzo."""
    d = (1 - k) * 512 / 2
    return tuple((d + x * k, d + y * k, w * k, h * k, r * k, c)
                 for (x, y, w, h, r, c) in figuras)


# Los tres juegos de figuras, uno por archivo.
#
# El de iOS va a sangre y con el dibujo entero: iOS le aplica su propia máscara
# redondeada al ícono de la pantalla de inicio, así que redondearlo acá sobra,
# y la transparencia no le sirve porque la rellena de negro.
REDONDEADO = (FONDO_REDONDEADO,) + PASTILLAS
IOS = (FONDO_A_SANGRE,) + PASTILLAS
MASKABLE = (FONDO_A_SANGRE,) + escalar(PASTILLAS, MARGEN_SEGURO)


# ------------------------------------------------------------
#  SVG
# ------------------------------------------------------------
def svg(figuras=REDONDEADO):
    partes = []
    for (x, y, w, h, r, c) in figuras:
        # Los atributos en cero se omiten: así el favicon sale igual que
        # siempre y el HTML no cambia cuando se regenera sin tocar el dibujo.
        a = ''
        if x:
            a += f" x='{x:g}'"
        if y:
            a += f" y='{y:g}'"
        a += f" width='{w:g}' height='{h:g}'"
        if r:
            a += f" rx='{r:g}'"
        partes.append(f'<rect{a} fill={c!r}/>'.replace('"', "'"))
    return ("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'>"
            + ''.join(partes) + '</svg>')


def favicon():
    """El mismo dibujo, embebido en el HTML: no cuesta un pedido más."""
    return 'data:image/svg+xml,' + svg().replace('#', '%23').replace('"', "'")


# ------------------------------------------------------------
#  RASTERIZADO
# ------------------------------------------------------------
def _distancia(x, y, figura):
    """Distancia del punto al borde del rectángulo redondeado.

    Negativa adentro, positiva afuera, cero justo en el borde. Tenerla en
    distancia y no en sí/no es lo que permite dibujar el borde suavizado: la
    cobertura de un píxel sale de cuánto se mete dentro de él.
    """
    fx, fy, w, h, r, _ = figura
    qx = abs(x - (fx + w / 2)) - (w / 2 - r)
    qy = abs(y - (fy + h / 2)) - (h / 2 - r)
    return min(max(qx, qy), 0.0) + math.hypot(max(qx, 0.0), max(qy, 0.0)) - r


def rasterizar(figuras, ruta, tam):
    """Dibuja las figuras una sobre otra y escribe el PNG con transparencia."""
    pix = bytearray(tam * tam * 4)          # arranca transparente
    escala = 512 / tam                      # unidades del lienzo por píxel

    for figura in figuras:
        fx, fy, w, h, _, color = figura
        canal = (int(color[1:3], 16), int(color[3:5], 16), int(color[5:7], 16))
        # Sólo las filas y columnas que la figura puede tocar, más un píxel de
        # margen para el suavizado del borde.
        desde_y = max(0, int((fy - escala) / escala))
        hasta_y = min(tam, int((fy + h + escala) / escala) + 1)
        desde_x = max(0, int((fx - escala) / escala))
        hasta_x = min(tam, int((fx + w + escala) / escala) + 1)

        for py in range(desde_y, hasta_y):
            y = (py + 0.5) * escala
            base = py * tam * 4
            for px in range(desde_x, hasta_x):
                d = _distancia((px + 0.5) * escala, y, figura)
                # Un píxel de ancho de suavizado, medido en píxeles del destino.
                cob = 0.5 - d / escala
                if cob <= 0:
                    continue
                if cob > 1:
                    cob = 1.0

                i = base + px * 4
                da = pix[i + 3] / 255
                oa = cob + da * (1 - cob)
                for k in range(3):
                    sc = canal[k] / 255
                    dc = pix[i + k] / 255
                    pix[i + k] = round((sc * cob + dc * da * (1 - cob)) / oa * 255)
                pix[i + 3] = round(oa * 255)

    _escribir_png(ruta, tam, pix)


def _escribir_png(ruta, tam, pix):
    filas = b''.join(b'\x00' + bytes(pix[y * tam * 4:(y + 1) * tam * 4])
                     for y in range(tam))

    def trozo(tag, datos):
        return (struct.pack('>I', len(datos)) + tag + datos
                + struct.pack('>I', zlib.crc32(tag + datos) & 0xffffffff))

    open(ruta, 'wb').write(
        b'\x89PNG\r\n\x1a\n'
        + trozo(b'IHDR', struct.pack('>IIBBBBB', tam, tam, 8, 6, 0, 0, 0))
        + trozo(b'IDAT', zlib.compress(filas, 9))
        + trozo(b'IEND', b''))


# ------------------------------------------------------------
def poner_favicon_en_html():
    html = open(HTML, encoding='utf-8').read()
    nuevo = f'<link rel="icon" href="{favicon()}" />'
    actualizado, n = re.subn(r'<link rel="icon" href="data:image/svg\+xml,.*?" />',
                             lambda _: nuevo, html, count=1, flags=re.S)
    if not n:
        raise SystemExit(f'✗ no encontré el <link rel="icon"> en {HTML}')
    if actualizado != html:
        open(HTML, 'w', encoding='utf-8').write(actualizado)
        return True
    return False


ARCHIVOS = (
    ('icono-192.png', REDONDEADO, 192),
    ('icono-512.png', REDONDEADO, 512),
    ('icono-512-maskable.png', MASKABLE, 512),
    ('icono-180.png', IOS, 180),
)


def main():
    modo = sys.argv[1] if len(sys.argv) > 1 else 'svg'
    if modo == 'svg':
        print(svg())
        return 0
    if modo != 'generar':
        raise SystemExit(f'✗ modo desconocido: {modo}')

    os.makedirs(DESTINO, exist_ok=True)
    for nombre, figuras, tam in ARCHIVOS:
        rasterizar(figuras, f'{DESTINO}/{nombre}', tam)
        print(f'✓ {DESTINO}/{nombre} ({tam}×{tam})')
    print('✓ favicon actualizado en ' + HTML if poner_favicon_en_html()
          else '· el favicon del HTML ya estaba al día')
    print('\nFalta: subir la versión del service worker en public/sw.js.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
