// ============================================================
//  NOMBRES PARA MOSTRAR
// ============================================================
// El admin puede renombrar a un vendedor, pero el identificador que usan las
// reglas sigue siendo el de siempre: ContacCenter tiene los nombres escritos
// dentro de su lógica —`generarSemana` pone 'Imbaud' literal— así que cambiar
// el nombre de verdad rompería la generación. Por eso se traduce sólo al
// mostrar; internamente todo sigue igual.

let visibles = {};

/** Renombres guardados en la base (`vendedores.nombre_visible`). */
export function definirVisibles(nombres = {}) {
  visibles = nombres;
}

/** Nombre de persona a mostrar. */
export const nom = (n) => (n == null ? n : (visibles[n] ?? n));

/**
 * Traduce los nombres que aparecen dentro de un texto libre.
 * Hace falta porque las descripciones del corrector los llevan embebidos
 * ("Ortiz tiene 5 turnos; debería tener 4").
 */
export function texto(s) {
  if (!s || !Object.keys(visibles).length) return s;
  let out = String(s);
  // De más largo a más corto: así "De Santis" no se rompe por "De la Rosa".
  for (const real of Object.keys(visibles).sort((a, b) => b.length - a.length)) {
    out = out.split(real).join(visibles[real]);
  }
  return out;
}
