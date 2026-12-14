// ============================================================
//  LA CAPA DE MODALES
// ============================================================
// Los siete modales de la app comparten la misma capa y el mismo z-index, así
// que cuando hay dos abiertos gana el que está más abajo en el HTML. Y no sólo
// gana de vista: el de arriba se come los clics del de abajo, que queda ahí,
// invisible y sin poder responderse.
//
// Mientras nadie fue dueño de la capa, eso se esquivó de a parches: un bucle
// que cortaba con `return` para no ofrecer dos cosas a la vez, y un
// `modal-config` que se cerraba a mano antes de abrir el de reemplazos. Dos
// síntomas del mismo agujero.
//
// Acá vive la invariante: hay a lo sumo un modal abierto. El que abre uno no
// necesita saber cuál estaba ni acordarse de cerrarlo.
//
// El menú lateral no entra: tiene su propia capa (.menu-backdrop).

const ABIERTO = 'open';
const CAPA = '.modal-backdrop';

/** Qué hacer cuando tal modal se cierre, sea por donde sea. */
const alCerrarDe = new Map();

/** El id del modal abierto, o null si no hay ninguno. */
export function abierto() {
  return document.querySelector(`${CAPA}.${ABIERTO}`)?.id || null;
}

/**
 * Abre un modal, cerrando el que hubiera.
 *
 * `alCerrar` corre cuando ese modal se va por cualquier vía: otro que se abre,
 * Escape, un clic en el fondo o un cerrar() explícito. La invitación a las
 * notificaciones lo usa para anotar la respuesta — si se le escapara una vía,
 * quien la saca con Escape se la vuelve a encontrar mañana.
 */
export function abrir(id, { alCerrar } = {}) {
  const el = document.getElementById(id);
  if (!el) return false;
  cerrarTodos({ excepto: id });
  if (alCerrar) alCerrarDe.set(id, alCerrar);
  el.classList.add(ABIERTO);
  return true;
}

/** Cierra ese modal si estaba abierto, y corre su alCerrar una sola vez. */
export function cerrar(id) {
  const el = document.getElementById(id);
  if (!el || !el.classList.contains(ABIERTO)) return false;

  // La clase se saca antes de avisar: así, si el alCerrar vuelve a pedir que
  // se cierre, no entra en ciclo.
  el.classList.remove(ABIERTO);
  const avisar = alCerrarDe.get(id);
  alCerrarDe.delete(id);
  avisar?.();
  return true;
}

export function cerrarTodos({ excepto } = {}) {
  for (const el of document.querySelectorAll(`${CAPA}.${ABIERTO}`)) {
    if (el.id !== excepto) cerrar(el.id);
  }
}
