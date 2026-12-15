// ============================================================
//  TURNO
// ============================================================
// Un día tiene dos turnos y la app los nombra de tres maneras: la clave con
// que viajan y se guardan (`manana`, sin eñe, porque es una clave), la palabra
// en castellano que lee la gente, y la letra del badge.
//
// Las tres estaban escritas a mano en una docena de lugares, y la del medio
// como `turno === 'manana' ? 'mañana' : 'tarde'`, cinco veces literal. Esa
// forma es la misma que produjo un bug de verdad del lado del servidor: lo que
// no es `manana` se lee como `tarde` con total seguridad, así que una clave
// mal escrita no da error, da la palabra equivocada.
//
// Acá un turno que no existe devuelve cadena vacía. Se ve roto, que es mucho
// mejor que verse bien y mentir.

export const TURNOS = ['manana', 'tarde'];

export const esManana = (turno) => turno === 'manana';

const EN_CASTELLANO = { manana: 'mañana', tarde: 'tarde' };
const LETRAS = { manana: 'M', tarde: 'T' };

/** Para el medio de una frase: "el martes a la **mañana**". */
export const etiqueta = (turno) => EN_CASTELLANO[turno] ?? '';

/** Para cuando arranca algo: un badge, un título, una columna de planilla. */
export const etiquetaTitulo = (turno) => {
  const e = etiqueta(turno);
  return e ? e[0].toUpperCase() + e.slice(1) : '';
};

/** La del badge, que también es el nombre de su clase CSS. */
export const letra = (turno) => LETRAS[turno] ?? '';
