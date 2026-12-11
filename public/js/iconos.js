// ============================================================
//  ÍCONOS
// ============================================================
// Un solo lugar donde vive cada dibujo, con el mismo criterio que el ícono de
// la app (herramientas/icono.py): se define una vez y se usa desde donde haga
// falta.
//
// Son SVG en línea y no una tipografía de íconos ni un paquete: la app no
// tiene build ni dependencias, y meter una fuente entera para catorce dibujos
// costaría más que los dibujos. Además una tipografía tarda en llegar y
// mientras tanto muestra cuadraditos.
//
// Trazo y no relleno, y el color sale de `currentColor`: así cada ícono toma el
// color del texto que acompaña y sigue al tema claro u oscuro solo, sin que
// haya que mantener una versión de cada uno.
//
// Lienzo de 24 para todos, para que al cambiar uno por otro no se mueva nada.

const TRAZOS = {
  // Navegación
  calendario: '<rect x="3" y="5" width="18" height="16" rx="2"/>'
    + '<path d="M8 3v4M16 3v4M3 10h18"/>',
  persona: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',

  // Bandeja
  intercambio: '<path d="M4 8h13l-3.5-3.5"/><path d="M20 16H7l3.5 3.5"/>',
  bandeja: '<path d="M4 5h16l1 8v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4z"/>'
    + '<path d="M3 13h4l1.5 2.5h7L17 13h4"/>',

  // Configuración
  sol: '<circle cx="12" cy="12" r="4"/>'
    + '<path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4'
    + 'M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  campana: '<path d="M18 9a6 6 0 1 0-12 0c0 5-2 6-2 6h16s-2-1-2-6"/>'
    + '<path d="M10.3 19.5a2.2 2.2 0 0 0 3.4 0"/>',
  llave: '<circle cx="8" cy="15.5" r="3.5"/>'
    + '<path d="M10.5 13 20 3.5M16.5 7l2.5 2.5M14.5 9l2.5 2.5"/>',
  personaMas: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/>'
    + '<path d="M19 8.5v6M16 11.5h6"/>',
  // La segunda persona va con la cabeza entera y detrás. Probadas antes dos
  // versiones con media cabeza, que es lo habitual en los sets de íconos: a 17
  // píxeles no se leían como una persona sino como dos rayas sueltas.
  personas: '<circle cx="7.5" cy="8.5" r="3.3"/><path d="M1.5 20a6 6 0 0 1 12 0"/>'
    + '<circle cx="16" cy="7" r="2.8"/><path d="M15 20h7.5a6 6 0 0 0-5-5.9"/>',
  escudo: '<path d="M12 3l8 3v6c0 4.8-3.4 8-8 9-4.6-1-8-4.2-8-9V6z"/>',
  reloj: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.2 2"/>',
  salir: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/>'
    + '<path d="M16.5 16 20.5 12l-4-4M20.5 12H9"/>',

  // Acciones
  tilde: '<path d="M4.5 12.5 9.5 17.5 19.5 6.5"/>',
  cruz: '<path d="M6 6l12 12M18 6 6 18"/>',
  mas: '<path d="M12 5v14M5 12h14"/>',
  filtrar: '<path d="M3 5h18l-7 8v5.5l-4 2V13z"/>',
  enviar: '<path d="M21 3 10.5 13.5M21 3l-6.8 18-3.7-7.5L3 10z"/>',
};

/**
 * El SVG en línea de un ícono, listo para interpolar en un template.
 *
 * Va con aria-hidden a propósito: en esta app el ícono siempre acompaña a un
 * texto que ya dice lo mismo, así que anunciarlo sería repetirlo. Si alguna vez
 * se usa un ícono solo, ese botón necesita su propio aria-label.
 */
export function icono(nombre) {
  const trazo = TRAZOS[nombre];
  // Un nombre equivocado no deja un hueco ni rompe el renglón: no dibuja nada.
  if (!trazo) return '';
  return `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor"`
    + ` stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"`
    + ` aria-hidden="true">${trazo}</svg>`;
}
