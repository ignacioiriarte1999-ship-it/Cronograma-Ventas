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
import { corregirAutomatico } from './corrector.js';

// ------------------------------------------------------------
//  ARMAZÓN
// ------------------------------------------------------------

const casos = [];

/** Registra una prueba. Puede ser async: corren todas al final, en orden. */
function prueba(nombre, fn) {
  casos.push({ nombre, fn });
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
//  CORRECTOR AUTOMÁTICO
// ------------------------------------------------------------
// El corrector entra acá porque importa sólo utils y consultas: no toca la
// base ni la sesión.
//
// Lo que se prueba es que no se saltee la costura de escritura. Durante un
// tiempo el bucle mutó el cronograma por su cuenta y recién después llamó a
// aplicarCambios, que decide a quién avisarle comparando cada cambio contra
// lo que hay en memoria. Como ya encontraba puesto el valor nuevo, descartaba
// todos los avisos: la corrección automática le sacaba el turno a alguien y
// se lo daba a otro sin que ninguno se enterara.

function modDePrueba() {
  const cronograma = {};
  for (const d of ['07', '08', '09', '10', '11', '12', '13']) {
    cronograma[`2026-12-${d}`] = celda({ manana: 'ana', tarde: 'ana' });  // ana, duplicada
  }
  const visto = { cambios: [], previos: [], avisos: [], historial: 0 };
  const mod = {
    cronograma,
    vendedores: ['ana', 'beto'],
    _idPorNombre: new Map([['ana', 'u1'], ['beto', 'u2']]),

    /** Una regla sola: nadie puede estar en los dos turnos del mismo día. */
    detectarProblemas(sem) {
      const ps = [];
      for (const iso of sem.dias) {
        const c = this.cronograma[iso];
        if (c && c.manana && c.manana === c.tarde) {
          ps.push({
            regla: 'B-duplicado',
            descripcion: `duplicado el ${iso}`,
            autoFix: { iso, turno: 'tarde', antes: c.tarde, despues: 'beto' },
          });
        }
      }
      return ps;
    },

    /** La parte de schedule.js que decide los avisos, copiada tal cual. */
    async aplicarCambios(cambios, { notificar = true } = {}) {
      const previos = cambios.map(({ iso, turno }) => this.cronograma[iso]?.[turno] ?? null);
      for (const { iso, turno, vendedor } of cambios) {
        if (this.cronograma[iso]) this.cronograma[iso][turno] = vendedor;
      }
      visto.cambios = cambios;
      visto.previos = previos;
      if (!notificar) return true;
      const id = (n) => this._idPorNombre.get(n);
      cambios.forEach(({ iso, turno, vendedor }, i) => {
        const previo = previos[i];
        if (previo === vendedor) return;
        if (previo && id(previo)) visto.avisos.push(`${previo} quitado ${iso} ${turno}`);
        if (vendedor && id(vendedor)) visto.avisos.push(`${vendedor} asignado ${iso} ${turno}`);
      });
      return true;
    },

    async registrarHistorial(entradas) { visto.historial = entradas.length; },
    onCambio() {},
  };
  return { mod, visto };
}

prueba('corrector: corrige los siete días y deja el cronograma bien', async () => {
  const { mod, visto } = modDePrueba();
  await corregirAutomatico(mod);
  igual(visto.cambios.length, 7, 'turnos corregidos');
  igual(Object.values(mod.cronograma).every((c) => c.manana === 'ana' && c.tarde === 'beto'), true,
    'todos los días quedaron con ana a la mañana y beto a la tarde');
});

prueba('corrector: aplicarCambios ve lo que había antes, no lo que el corrector dejó', () => {
  // Ésta es la que falla si el bucle vuelve a mutar el cronograma en vivo:
  // ahí los previos serían todos 'beto', o sea el valor nuevo.
  const { mod, visto } = modDePrueba();
  return corregirAutomatico(mod).then(() => {
    igual(visto.previos, Array(7).fill('ana'));
  });
});

prueba('corrector: le avisa al que pierde el turno y al que lo gana', async () => {
  const { mod, visto } = modDePrueba();
  await corregirAutomatico(mod);
  igual(visto.avisos.length, 14, 'siete que salen y siete que entran');
  igual(visto.avisos.slice(0, 2), ['ana quitado 2026-12-07 tarde', 'beto asignado 2026-12-07 tarde']);
});

prueba('corrector: deja una entrada de historial por corrección', async () => {
  const { mod, visto } = modDePrueba();
  await corregirAutomatico(mod);
  igual(visto.historial, 7);
});

prueba('corrector: si no hay nada que corregir, no toca ni escribe nada', async () => {
  const { mod, visto } = modDePrueba();
  for (const iso of Object.keys(mod.cronograma)) mod.cronograma[iso].tarde = 'beto';
  const antes = JSON.stringify(mod.cronograma);
  await corregirAutomatico(mod);
  igual(visto.cambios.length, 0, 'no se escribió nada');
  igual(visto.avisos.length, 0, 'no se avisó nada');
  igual(JSON.stringify(mod.cronograma), antes, 'el cronograma quedó igual');
});

// ------------------------------------------------------------
//  CORRER Y PINTAR
// ------------------------------------------------------------

const resultados = [];
for (const { nombre, fn } of casos) {
  try {
    await fn();
    resultados.push({ nombre, ok: true });
  } catch (e) {
    resultados.push({ nombre, ok: false, detalle: e.message });
  }
}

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
