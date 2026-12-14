// ============================================================
//  CONSULTAS SOBRE EL CRONOGRAMA
// ============================================================
// Todo lo que lee el cronograma sin escribirlo.
//
// Antes cada pantalla se lo recorría por su cuenta: "los turnos de alguien"
// estaba escrito tres veces, "cuántos turnos tiene esta semana" otras tres y
// "las semanas del cronograma" dos. Coincidían, pero de casualidad: coincidían
// porque un feriado deja sus dos turnos en null y `asignarCelda` se niega a
// escribir en un día cerrado. Nadie hacía cumplir eso desde acá.
//
// La interfaz toma datos planos —{ cronograma, vendedores }— y no el módulo de
// cronograma. El módulo ya satisface esa forma, así que en producción se le
// pasa tal cual, sin construir nada en ningún llamador; en las pruebas se le
// pasa un literal de dos claves. Dos adaptadores sobre la misma costura.
//
// Por eso este archivo importa sólo utils.js, que no importa nada: se abre sin
// navegador, sin sesión y sin base de datos. Es la única parte de la app de la
// que eso es cierto, y es lo que lo vuelve verificable.

import { toISO, fromISO, addDays, agruparPorSemanaDesde } from './utils.js';

export const TURNOS = ['manana', 'tarde'];

const diasOrdenados = (cronograma) => Object.keys(cronograma).sort();

/**
 * ¿Se trabaja ese día?
 *
 * El feriado cierra la jornada y el domingo está cerrado. El medio día no:
 * conserva la mañana, que alguien efectivamente trabaja.
 */
const abierta = (c) => Boolean(c) && !c.holiday && !c.closed;

/** Las semanas del cronograma, de lunes a domingo, numeradas de corrido. */
export function semanas({ cronograma }) {
  return agruparPorSemanaDesde(diasOrdenados(cronograma))
    .map((s, i) => ({ ...s, n: i + 1 }));
}

/**
 * Los siete días de la semana que contiene esa fecha, arranque el lunes.
 *
 * No se apoya en `semanas()` a propósito: aquélla descarta los días anteriores
 * al primer lunes del período, y acá hace falta la semana completa aunque el
 * cronograma empiece un miércoles.
 */
export function diasDeLaSemana(iso) {
  const d = fromISO(iso);
  const lunes = addDays(d, -((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => toISO(addDays(lunes, i)));
}

/**
 * Los turnos de un vendedor, en orden de fecha y con la mañana antes que la
 * tarde. `desde` y `hasta` son ISO inclusive; sin ellos, todo el período.
 */
export function turnosDe({ cronograma }, vendedor, { desde, hasta } = {}) {
  const turnos = [];
  for (const iso of diasOrdenados(cronograma)) {
    if (desde && iso < desde) continue;
    if (hasta && iso > hasta) continue;
    const c = cronograma[iso];
    if (!abierta(c)) continue;
    for (const turno of TURNOS) {
      if (c[turno] === vendedor) turnos.push({ iso, turno });
    }
  }
  return turnos;
}

/**
 * Cuántos turnos tiene cada uno, y de qué tipo.
 *
 * Ésta es la única definición de carga en la app. Lo que cuenta:
 *
 *   - Feriado y domingo cerrado no cuentan.
 *   - El medio día sí: la mañana se trabaja, la tarde no existe.
 *   - El sábado a la mañana suma al total, pero va al casillero `S`, no al `M`.
 *   - Sólo se cuenta a quien figure en `vendedores`.
 *
 * `dias` acota a un conjunto de fechas (una semana, por ejemplo); sin él, todo
 * el período. Para la carga de una persona sola, alcanza con pasarle un padrón
 * de uno: `carga({ cronograma, vendedores: [quien] })`.
 */
export function carga({ cronograma, vendedores }, { dias } = {}) {
  const total = {};
  for (const v of vendedores) total[v] = { M: 0, T: 0, S: 0, total: 0 };

  for (const iso of dias || diasOrdenados(cronograma)) {
    const c = cronograma[iso];
    if (!abierta(c)) continue;
    const esSabado = fromISO(iso).getDay() === 6;

    if (c.manana && total[c.manana]) {
      total[c.manana][esSabado ? 'S' : 'M']++;
      total[c.manana].total++;
    }
    if (c.tarde && total[c.tarde]) {
      total[c.tarde].T++;
      total[c.tarde].total++;
    }
  }
  return total;
}

/** ¿Hay algún feriado en la semana? Las reglas se relajan cuando lo hay. */
export function tieneFeriado({ cronograma }, semana) {
  return semana.dias.some((iso) => cronograma[iso]?.holiday);
}

/**
 * Una huella de texto de la semana, para comparar dos armados sin recorrerlos.
 * Un día que el cronograma no tiene no aporta nada, que no es lo mismo que un
 * día vacío.
 */
export function firma({ cronograma }, semana) {
  const p = [];
  for (const iso of semana.dias) {
    const c = cronograma[iso];
    if (!c) continue;
    if (c.holiday) p.push(`${iso}:H`);
    else if (c.closed) p.push(`${iso}:C`);
    else p.push(`${iso}:M=${c.manana || '-'}|T=${c.tarde || '-'}`);
  }
  return p.join('||');
}
