// ============================================================
//  BANCO DE PRUEBAS DE AVISOS  —  TEMPORAL
// ============================================================
// Manda cada aviso de la app a la cuenta del admin que aprieta el botón, con
// el texto real, por el canal real y dejando la fila real en la bandeja.
//
// Existe porque los avisos no se pueden probar de otra forma: tres de los
// cuatro excluyen a propósito a quien los dispara —no te avisan de lo que
// acabás de hacer vos— y en esta instalación hay un solo admin, así que no hay
// una segunda persona que los dispare. La exclusión la saltea la bandera
// `simular` de la Edge Function, que sólo cambia a quién se le manda.
//
// Ninguna de estas pruebas toca el cronograma. Un intercambio aprobado de
// verdad movería los turnos de dos vendedores en producción, y para ver cómo
// se ve el aviso eso no hace falta: acá sólo se cambia el estado de la fila de
// prueba, que es lo que lee la función para elegir el texto.
//
// ESTO SE DA DE BAJA cuando termine la prueba. Para sacarlo: borrar este
// archivo, su import en main.js, la sección 'probar-avisos' de
// SECCIONES_CONFIG, el caso 'pa-enviar' del despachador, la bandera `simular`
// de supabase/functions/notificar/index.ts y la fila de prueba de la tabla
// intercambios.

import { sb } from './db.js';
import { listarPedidos } from './intercambios.js';

/** El pedido que se usa de base para las pruebas, con su gente y sus fechas. */
let base = null;

export function pedidoDePrueba() {
  return base;
}

/**
 * Busca el pedido más reciente para usarlo de material de prueba.
 *
 * Hace falta uno de verdad porque la función no recibe textos: recibe un id y
 * arma el mensaje leyendo la base. Sin fila no hay nada que contar.
 */
export async function prepararPrueba() {
  const [p] = await listarPedidos({ limite: 1 });
  base = p || null;
  return base;
}

/**
 * Manda uno de los avisos a quien llama.
 *
 * A diferencia de avisar(), acá sí se espera la respuesta: el objetivo de la
 * prueba es justamente saber cuántas salieron y cuántas fallaron.
 */
export async function enviarPrueba(que) {
  if (!base) throw new Error('Todavía no hay un pedido de prueba cargado.');

  // Las dos variantes de "resuelto" dependen del estado guardado, porque es de
  // ahí que la función saca si el texto va en aprobado o en rechazado.
  if (que === 'resuelto-si' || que === 'resuelto-no') {
    const aprobado = que === 'resuelto-si';
    const { error } = await sb.from('intercambios').update({
      estado: aprobado ? 'aprobado' : 'rechazado',
      nota_admin: aprobado ? null : 'Ese día ya hay dos cubriendo.',
    }).eq('id', base.id);
    if (error) throw new Error(error.message);
  }

  const cuerpos = {
    turno1: {
      tipo: 'turno',
      cambios: [{ vendedorId: base.pide.id, fecha: base.pide.fecha, turno: base.pide.turno, accion: 'agregado' }],
    },
    turno3: {
      tipo: 'turno',
      cambios: [
        { vendedorId: base.pide.id, fecha: base.pide.fecha, turno: base.pide.turno, accion: 'agregado' },
        { vendedorId: base.pide.id, fecha: base.recibe.fecha, turno: base.recibe.turno, accion: 'quitado' },
        { vendedorId: base.pide.id, fecha: base.pide.fecha, turno: base.pide.turno === 'manana' ? 'tarde' : 'manana', accion: 'agregado' },
      ],
    },
    nuevo: { tipo: 'intercambio-nuevo', pedidoId: base.id },
    'resuelto-si': { tipo: 'intercambio-resuelto', pedidoId: base.id },
    'resuelto-no': { tipo: 'intercambio-resuelto', pedidoId: base.id },
  };

  const cuerpo = cuerpos[que];
  if (!cuerpo) throw new Error(`Prueba desconocida: ${que}`);

  const { data, error } = await sb.functions.invoke('notificar', {
    body: { ...cuerpo, simular: true },
  });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
  return data;   // { enviadas, borradas, fallidas }
}

/** Deja la fila de prueba como estaba, para poder repetir la tanda. */
export async function volverAPendiente() {
  if (!base) return;
  const { error } = await sb.from('intercambios')
    .update({ estado: 'pendiente', nota_admin: null, resuelto: null }).eq('id', base.id);
  if (error) throw new Error(error.message);
}
