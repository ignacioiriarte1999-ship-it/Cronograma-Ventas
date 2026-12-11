// ============================================================
//  BANDEJA DE AVISOS
// ============================================================
// Lo que se ve acá no es lo que llegó a este teléfono: es lo que el servidor
// registró para esta persona. La diferencia importa. Un aviso puede no haber
// sonado nunca —porque el teléfono estaba apagado, porque todavía no activó las
// notificaciones, porque las bloqueó— y aun así tiene que poder leerse. Si el
// historial lo guardara el navegador, cada dispositivo tendría una versión
// distinta de la verdad y ninguna estaría completa.

import { sb } from './db.js';

/** Los últimos avisos de quien tiene la sesión abierta. */
export async function listarAvisos({ limite = 50 } = {}) {
  const { data, error } = await sb
    .from('avisos')
    .select('id, tipo, titulo, cuerpo, link, creado, leido_en')
    .order('creado', { ascending: false })
    .limit(limite);
  // La RLS ya filtra por persona: no hace falta —ni conviene— mandar el id
  // propio en la consulta.
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Cuántos sin leer, para el número del botón. */
export async function contarNoLeidos() {
  const { count, error } = await sb
    .from('avisos')
    .select('id', { count: 'exact', head: true })
    .is('leido_en', null);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/**
 * Marca todos los propios como leídos. No recibe ids a propósito: así no hay
 * manera de pedir que se marque el aviso de otra persona.
 */
export async function marcarLeidos() {
  const { error } = await sb.rpc('marcar_avisos_leidos');
  if (error) throw new Error(error.message);
}

/**
 * ¿Existe la tabla? Igual que con los intercambios, la app tiene que poder
 * correr contra una base donde la migración todavía no se aplicó, y decirlo en
 * vez de romperse.
 */
export async function hayHistorial() {
  // Pide filas de verdad y no un head:true. Contra una tabla que no existe,
  // head:true responde 204 con error null y count null: el fallo se pierde
  // entero y la app concluye que la tabla está. Comprobado contra la base.
  const { error } = await sb.from('avisos').select('id').limit(1);
  if (!error) return true;
  // 42P01 (no existe la tabla) llega como PGRST205 desde PostgREST.
  if (error.code === 'PGRST205' || error.code === '42P01') return false;
  throw new Error(error.message);
}
