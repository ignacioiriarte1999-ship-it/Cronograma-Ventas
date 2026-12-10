"""Genera los íconos de la app a partir de una sola definición.

Antes los PNG estaban en el repositorio sin fuente: para cambiar el ícono
había que abrir un editor y acertarle al tamaño y al margen. Acá el ícono se
define una vez, en SVG, y de ahí salen el favicon que va embebido en el HTML y
los tres PNG que pide el manifest.

  python3 herramientas/icono.py generar

Rasteriza con qlmanage y sips, que vienen con macOS. En otro sistema hay que
generarlos con otra herramienta a partir del SVG que imprime `svg`.

El ícono son las dos pastillas del cronograma —la de mañana y la de tarde—
porque es lo único que dice de qué se trata la app incluso a 16 píxeles.
"""
import os
import re
import subprocess
import sys
import tempfile

AZUL = '#1d4ed8'
AMBAR = '#f5b53d'

DESTINO = 'public/iconos'
HTML = 'public/index.html'

# Las dos pastillas, en un lienzo de 512. La de tarde es más corta: no es un
# signo igual, son dos turnos de peso distinto.
CONTENIDO = (
    "<rect x='96' y='150' width='320' height='84' rx='42' fill='#ffffff'/>"
    f"<rect x='96' y='278' width='224' height='84' rx='42' fill='{AMBAR}'/>"
)

# Para el manifest en modo `maskable` el sistema recorta la forma que quiera
# —círculo, cuadrado, gota— y sólo garantiza el 80% central. Por eso el fondo
# va a sangre, sin esquinas redondeadas, y el contenido se achica a ese 80%.
MARGEN_SEGURO = 0.8


def svg(maskable=False):
    if maskable:
        d = (1 - MARGEN_SEGURO) * 512 / 2
        interior = (f"<g transform='translate({d:g} {d:g}) scale({MARGEN_SEGURO:g})'>"
                    f"{CONTENIDO}</g>")
        fondo = f"<rect width='512' height='512' fill='{AZUL}'/>"
    else:
        interior = CONTENIDO
        fondo = f"<rect width='512' height='512' rx='112' fill='{AZUL}'/>"
    return (f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'>"
            f"{fondo}{interior}</svg>")


def favicon():
    """El mismo dibujo, embebido en el HTML: no cuesta un pedido más."""
    chico = svg().replace("viewBox='0 0 512 512'", "viewBox='0 0 512 512'")
    return 'data:image/svg+xml,' + chico.replace('#', '%23').replace('"', "'")


def rasterizar(origen_svg, destino_png, tam):
    with tempfile.TemporaryDirectory() as tmp:
        entrada = os.path.join(tmp, 'icono.svg')
        open(entrada, 'w', encoding='utf-8').write(origen_svg)
        subprocess.run(['qlmanage', '-t', '-s', str(tam), '-o', tmp, entrada],
                       check=True, capture_output=True)
        salida = os.path.join(tmp, 'icono.svg.png')
        if not os.path.exists(salida):
            raise SystemExit(f'✗ qlmanage no pudo rasterizar {destino_png}')
        # qlmanage respeta el lado mayor; sips fija los dos por las dudas.
        subprocess.run(['sips', '-z', str(tam), str(tam), salida, '--out', destino_png],
                       check=True, capture_output=True)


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


def main():
    modo = sys.argv[1] if len(sys.argv) > 1 else 'svg'
    if modo == 'svg':
        print(svg())
        return 0
    if modo != 'generar':
        raise SystemExit(f'✗ modo desconocido: {modo}')

    os.makedirs(DESTINO, exist_ok=True)
    rasterizar(svg(), f'{DESTINO}/icono-192.png', 192)
    rasterizar(svg(), f'{DESTINO}/icono-512.png', 512)
    rasterizar(svg(maskable=True), f'{DESTINO}/icono-512-maskable.png', 512)
    print(f'✓ {DESTINO}/icono-192.png, icono-512.png y icono-512-maskable.png')
    print('✓ favicon actualizado en ' + HTML if poner_favicon_en_html()
          else '· el favicon del HTML ya estaba al día')
    print('\nFalta: regenerar la demo y subir la versión del service worker.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
