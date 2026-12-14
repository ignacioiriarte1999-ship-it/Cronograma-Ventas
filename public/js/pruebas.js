// ============================================================
//  PRUEBAS
// ============================================================
// Se abren en el navegador, en /pruebas.html. No hacen falta node ni npm:
// los módulos que se prueban acá no tocan la base ni la sesión, así que el
// navegador los carga tal cual, igual que la app.
//
// Sólo entra acá lo que se pueda probar pasándole datos y mirando lo que
// devuelve. Si para probar algo hay que simular Supabase, el problema es la
// forma del módulo, no la falta de una herramienta.

import { semanas, diasDeLaSemana, turnosDe, carga, firma } from './consultas.js';

// ------------------------------------------------------------
//  ARMAZÓN
// ------------------------------------------------------------

const resultados = [];

function prueba(nombre, fn) {
  try {
    fn();
    resultados.push({ nombre, ok: true });
  } catch (e) {
    resultados.push({ nombre, ok: false, detalle: e.message });
  }
}

function igual(obtenido, esperado, que = '') {
  const a = JSON.stringify(obtenido);
  const b = JSON.stringify(esperado);
  if (a !== b) throw new Error(`${que}\n  esperaba  ${b}\n  obtuve    ${a}`);
}

// ------------------------------------------------------------
//  UNA SEMANA DE EJEMPLO
// ------------------------------------------------------------
// Lunes 7 a domingo 13 de diciembre de 2026. Tiene a propósito un feriado,
// un medio día, un sábado y un domingo cerrado, que son los cuatro casos
// donde las tres implementaciones viejas podían haberse separado.

const vacia = { manana: null, tarde: null, holiday: false, closed: false, medioDia: false };
const celda = (extra) => ({ ...vacia, ...extra });

const SEMANA = {
  '2026-12-07': celda({ manana: 'ana', tarde: 'beto' }),
  '2026-12-08': celda({ manana: 'ana', tarde: 'caro' }),
  '2026-12-09': celda({ holiday: true }),
  '2026-12-10': celda({ manana: 'beto', medioDia: true }),
  '2026-12-11': celda({ manana: 'caro', tarde: 'ana' }),
  '2026-12-12': celda({ manana: 'ana' }),
  '2026-12-13': celda({ closed: true }),
};

const PADRON = ['ana', 'beto', 'caro'];
const estado = { cronograma: SEMANA, vendedores: PADRON };

// ------------------------------------------------------------
//  CARGA
// ------------------------------------------------------------

prueba('carga: la semana entera, con los cuatro casos raros', () => {
  igual(carga(estado), {
    ana:  { M: 2, T: 1, S: 1, total: 4 },
    beto: { M: 1, T: 1, S: 0, total: 2 },
    caro: { M: 1, T: 1, S: 0, total: 2 },
  });
});

prueba('carga: el sábado a la mañana va a S, no a M, y suma al total', () => {
  const sabado = carga({ cronograma: { '2026-12-12': celda({ manana: 'ana' }) }, vendedores: ['ana'] });
  igual(sabado.ana, { M: 0, T: 0, S: 1, total: 1 });
});

prueba('carga: el medio día cuenta la mañana', () => {
  const c = carga({ cronograma: { '2026-12-10': celda({ manana: 'beto', medioDia: true }) }, vendedores: ['beto'] });
  igual(c.beto, { M: 1, T: 0, S: 0, total: 1 });
});

prueba('carga: el feriado no cuenta, aunque la celda tenga a alguien', () => {
  const c = carga({ cronograma: { '2026-12-09': celda({ manana: 'ana', holiday: true }) }, vendedores: ['ana'] });
  igual(c.ana, { M: 0, T: 0, S: 0, total: 0 });
});

prueba('carga: el domingo cerrado tampoco', () => {
  const c = carga({ cronograma: { '2026-12-13': celda({ manana: 'ana', closed: true }) }, vendedores: ['ana'] });
  igual(c.ana, { M: 0, T: 0, S: 0, total: 0 });
});

prueba('carga: a quien no está en el padrón no se lo cuenta ni se lo inventa', () => {
  const c = carga({ cronograma: { '2026-12-07': celda({ manana: 'fantasma', tarde: 'ana' }) }, vendedores: ['ana'] });
  igual(Object.keys(c), ['ana']);
  igual(c.ana.total, 1);
});

prueba('carga: acotada a un conjunto de días', () => {
  const c = carga(estado, { dias: ['2026-12-07', '2026-12-08'] });
  igual(c.ana, { M: 2, T: 0, S: 0, total: 2 });
});

prueba('carga: un padrón de una persona sola alcanza para su propia carga', () => {
  igual(carga({ cronograma: SEMANA, vendedores: ['ana'] }).ana, { M: 2, T: 1, S: 1, total: 4 });
});

// ------------------------------------------------------------
//  TURNOS DE ALGUIEN
// ------------------------------------------------------------

prueba('turnosDe: en orden de fecha, con la mañana antes que la tarde', () => {
  igual(turnosDe(estado, 'ana'), [
    { iso: '2026-12-07', turno: 'manana' },
    { iso: '2026-12-08', turno: 'manana' },
    { iso: '2026-12-11', turno: 'tarde' },
    { iso: '2026-12-12', turno: 'manana' },
  ]);
});

prueba('turnosDe: desde y hasta son inclusive', () => {
  igual(turnosDe(estado, 'ana', { desde: '2026-12-08', hasta: '2026-12-11' }), [
    { iso: '2026-12-08', turno: 'manana' },
    { iso: '2026-12-11', turno: 'tarde' },
  ]);
});

prueba('turnosDe: saltea el feriado y el día cerrado', () => {
  const con = { cronograma: { '2026-12-09': celda({ manana: 'ana', holiday: true }) }, vendedores: ['ana'] };
  igual(turnosDe(con, 'ana'), []);
});

prueba('turnosDe: quien no trabaja no tiene turnos', () => {
  igual(turnosDe(estado, 'nadie'), []);
});

// ------------------------------------------------------------
//  SEMANAS
// ------------------------------------------------------------

prueba('semanas: numera de corrido desde el primer lunes', () => {
  const dos = { ...SEMANA, '2026-12-14': celda({ manana: 'ana' }) };
  const s = semanas({ cronograma: dos });
  igual(s.length, 2);
  igual([s[0].n, s[0].lunes], [1, '2026-12-07']);
  igual([s[1].n, s[1].lunes], [2, '2026-12-14']);
});

prueba('semanas: descarta los días anteriores al primer lunes', () => {
  const arrancaMiercoles = { '2026-12-09': celda({}), '2026-12-14': celda({}) };
  const s = semanas({ cronograma: arrancaMiercoles });
  igual(s.length, 1);
  igual(s[0].lunes, '2026-12-14');
});

prueba('diasDeLaSemana: siete días desde el lunes, se pida el día que se pida', () => {
  const esperado = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10',
    '2026-12-11', '2026-12-12', '2026-12-13'];
  igual(diasDeLaSemana('2026-12-07'), esperado, 'pidiendo el lunes');
  igual(diasDeLaSemana('2026-12-10'), esperado, 'pidiendo el jueves');
  igual(diasDeLaSemana('2026-12-13'), esperado, 'pidiendo el domingo');
});

prueba('diasDeLaSemana: la semana completa aunque el cronograma empiece después', () => {
  igual(diasDeLaSemana('2026-12-09').length, 7);
});

// ------------------------------------------------------------
//  FIRMA
// ------------------------------------------------------------

prueba('firma: marca el feriado con H y el cerrado con C', () => {
  const sem = { lunes: '2026-12-07', dias: ['2026-12-09', '2026-12-13'] };
  igual(firma(estado, sem), '2026-12-09:H||2026-12-13:C');
});

prueba('firma: el turno vacío se escribe con guión', () => {
  const sem = { lunes: '2026-12-07', dias: ['2026-12-12'] };
  igual(firma(estado, sem), '2026-12-12:M=ana|T=-');
});

prueba('firma: un día que el cronograma no tiene no aporta nada', () => {
  const sem = { lunes: '2026-12-07', dias: ['2026-12-07', '1999-01-01'] };
  igual(firma(estado, sem), '2026-12-07:M=ana|T=beto');
});

prueba('firma: dos armados iguales dan la misma huella, y uno distinto no', () => {
  const sem = { lunes: '2026-12-07', dias: ['2026-12-07'] };
  const otro = { cronograma: { '2026-12-07': celda({ manana: 'ana', tarde: 'beto' }) }, vendedores: PADRON };
  const cambiado = { cronograma: { '2026-12-07': celda({ manana: 'beto', tarde: 'ana' }) }, vendedores: PADRON };
  igual(firma(estado, sem), firma(otro, sem));
  if (firma(estado, sem) === firma(cambiado, sem)) throw new Error('dos armados distintos dieron la misma huella');
});

// ------------------------------------------------------------
//  PINTAR
// ------------------------------------------------------------

const fallaron = resultados.filter((r) => !r.ok);
const cont = document.getElementById('resultados');

document.getElementById('resumen').innerHTML = fallaron.length
  ? `<span class="mal">${fallaron.length} de ${resultados.length} fallaron</span>`
  : `<span class="bien">Pasaron las ${resultados.length}</span>`;

cont.innerHTML = resultados.map((r) => `
  <li class="${r.ok ? 'ok' : 'falla'}">
    <span class="marca">${r.ok ? '✔' : '✘'}</span>
    <span class="nombre">${r.nombre}</span>
    ${r.detalle ? `<pre>${r.detalle.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</pre>` : ''}
  </li>`).join('');

// Para poder leer el resultado desde afuera sin mirar la pantalla.
window.__pruebas = { total: resultados.length, fallaron: fallaron.length, resultados };
