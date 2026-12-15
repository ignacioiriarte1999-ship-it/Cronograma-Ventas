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
import { CONFIG_CC, CC_VENDS } from './reglas-cc.js';
import { CONFIG_LP, LP_VENDS } from './reglas-lp.js';
import {
  abrir as abrirModal, cerrar as cerrarModal,
  cerrarTodos as cerrarTodosLosModales, abierto as modalAbierto,
} from './modales.js';
import { queOfrecer, anotarRespuesta, olvidarRespuesta, pasosIOS } from './invitacion.js';
import { tandasDeCambios, ACCION, ultimoEnvio, huboProblema } from './push.js';
import { TURNOS, etiqueta, etiquetaTitulo, letra, esManana } from './turno.js';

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
    detectarProblemas(sem, estado = this) {
      const ps = [];
      for (const iso of sem.dias) {
        const c = estado.cronograma[iso];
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
//  REGLAS DE LOS PUNTOS DE VENTA
// ------------------------------------------------------------
// Las reglas de negocio ahora son funciones de datos a datos: reciben un
// { cronograma, vendedores } y devuelven la lista de problemas. Antes se
// comunicaban por `this`, y por eso no había forma de ejercitarlas sin armar
// un módulo entero. Son el código más delicado de la app y hasta hoy no tenían
// una sola prueba.

const SEM_DIC = {
  lunes: '2026-12-07',
  dias: ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10',
    '2026-12-11', '2026-12-12', '2026-12-13'],
};

/** Una semana que cumple todas las reglas de ContacCenter. */
function semanaBuenaCC() {
  return {
    '2026-12-07': celda({ manana: 'Imbaud',    tarde: 'Ortiz' }),
    '2026-12-08': celda({ manana: 'Ortiz',     tarde: 'De Santis' }),
    '2026-12-09': celda({ manana: 'De Santis', tarde: 'Ortiz' }),
    '2026-12-10': celda({ manana: 'Ortiz',     tarde: 'De Santis' }),
    '2026-12-11': celda({ manana: 'De Santis', tarde: 'Imbaud' }),
    '2026-12-12': celda({ manana: 'Imbaud' }),            // sábado: sólo mañana
    '2026-12-13': celda({ closed: true }),                // domingo
  };
}
const estadoCC = (cronograma) => ({ cronograma, vendedores: CC_VENDS });
const reglasCC = (cronograma) => CONFIG_CC.detectarProblemas(estadoCC(cronograma), SEM_DIC).map((p) => p.regla);

prueba('reglas CC: una semana bien armada no tiene ningún problema', () => {
  igual(reglasCC(semanaBuenaCC()), []);
});

prueba('reglas CC: Imbaud con dos tardes rompe la cuenta de turnos', () => {
  const c = semanaBuenaCC();
  c['2026-12-09'].tarde = 'Imbaud';          // le saca una tarde a Ortiz
  const reglas = reglasCC(c);
  igual(reglas.includes('A-imbaud-total'), true, 'Imbaud pasa a tener 4 turnos');
  igual(reglas.includes('A-imbaud-T'), true, 'y 2 tardes en vez de 1');
  igual(reglas.includes('B-total-ortiz'), true, 'Ortiz queda en 3');
});

prueba('reglas CC: el sábado sin nadie a la mañana se detecta', () => {
  const c = semanaBuenaCC();
  c['2026-12-12'].manana = null;
  igual(reglasCC(c).includes('C-sabado-vacio'), true);
});

prueba('reglas CC: con feriado en la semana las reglas se relajan', () => {
  const c = semanaBuenaCC();
  c['2026-12-09'] = celda({ holiday: true });   // rompe los totales, pero es feriado
  igual(reglasCC(c), []);
});

prueba('reglas CC: quien cerró el sábado tiene que abrir el lunes', () => {
  const c = semanaBuenaCC();
  c['2026-12-05'] = celda({ manana: 'Ortiz' }); // sábado anterior: cerró Ortiz
  const problemas = CONFIG_CC.detectarProblemas(estadoCC(c), SEM_DIC);
  const d = problemas.find((p) => p.regla === 'D-cierre');
  igual(Boolean(d), true, 'el lunes abre Imbaud, no Ortiz');
  igual(d.autoFix.despues, 'Ortiz', 'propone poner a Ortiz en la mañana');
  igual(d.autoFix.swapPar.despues, 'Imbaud', 'y a Imbaud en la tarde');
});

prueba('reglas CC: las semanas verificadas a mano no se cuestionan', () => {
  const sem = { lunes: '2026-08-03', dias: ['2026-08-03'] };
  const c = { '2026-08-03': celda({ manana: 'Imbaud', tarde: 'Imbaud' }) };
  igual(CONFIG_CC.detectarProblemas(estadoCC(c), sem), []);
});

prueba('reglas LP: nadie puede tener dos turnos en la misma semana', () => {
  const c = {
    '2026-12-07': celda({ manana: 'Diaz', tarde: 'Erazo' }),
    '2026-12-08': celda({ manana: 'Diaz', tarde: 'Juarez' }),   // Diaz repetido
  };
  const sem = { lunes: '2026-12-07', dias: ['2026-12-07', '2026-12-08'] };
  const reglas = CONFIG_LP.detectarProblemas({ cronograma: c, vendedores: LP_VENDS }, sem)
    .map((p) => p.regla);
  igual(reglas.includes('B-duplicado'), true);
});

prueba('reglas LP: un nombre que no está en el padrón se marca como typo', () => {
  const c = { '2026-12-07': celda({ manana: 'Díaz', tarde: 'Erazo' }) };  // con tilde
  const sem = { lunes: '2026-12-07', dias: ['2026-12-07'] };
  const reglas = CONFIG_LP.detectarProblemas({ cronograma: c, vendedores: LP_VENDS }, sem)
    .map((p) => p.regla);
  igual(reglas.includes('C-typo'), true);
});

prueba('reglas: simular un cambio no toca el cronograma de verdad', () => {
  const real = semanaBuenaCC();
  const copia = {};
  for (const [iso, c] of Object.entries(real)) copia[iso] = { ...c };
  copia['2026-12-09'].tarde = 'Imbaud';
  const antes = JSON.stringify(real);
  CONFIG_CC.detectarProblemas(estadoCC(copia), SEM_DIC);
  igual(JSON.stringify(real), antes, 'el estado real quedó intacto');
  igual(reglasCC(real), [], 'y sigue sin problemas');
});

// ------------------------------------------------------------
//  LA CAPA DE MODALES
// ------------------------------------------------------------
// La invariante es "a lo sumo uno abierto". Importa porque los siete modales
// comparten z-index: con dos abiertos, el que está más abajo en el HTML le
// come los clics al otro, que queda invisible y sin poder responderse.

function capaDePrueba(ids) {
  for (const el of document.querySelectorAll('.modal-backdrop')) el.remove();
  const caja = document.createElement('div');
  caja.hidden = true;
  for (const id of ids) {
    const m = document.createElement('div');
    m.className = 'modal-backdrop';
    m.id = id;
    caja.appendChild(m);
  }
  document.body.appendChild(caja);
  return () => caja.remove();
}
const estaAbierto = (id) => document.getElementById(id).classList.contains('open');

prueba('modales: abrir uno cierra el que estaba', () => {
  const limpiar = capaDePrueba(['uno', 'dos']);
  try {
    abrirModal('uno');
    igual([estaAbierto('uno'), estaAbierto('dos')], [true, false]);
    abrirModal('dos');
    igual([estaAbierto('uno'), estaAbierto('dos')], [false, true], 'el primero se fue solo');
    igual(modalAbierto(), 'dos');
  } finally { limpiar(); }
});

prueba('modales: nunca quedan dos abiertos, se abra en el orden que se abra', () => {
  const limpiar = capaDePrueba(['a', 'b', 'c']);
  try {
    for (const id of ['a', 'c', 'b', 'a', 'b']) {
      abrirModal(id);
      igual(document.querySelectorAll('.modal-backdrop.open').length, 1, `tras abrir ${id}`);
    }
  } finally { limpiar(); }
});

prueba('modales: alCerrar corre cuando otro modal lo desaloja', () => {
  const limpiar = capaDePrueba(['uno', 'dos']);
  try {
    let veces = 0;
    abrirModal('uno', { alCerrar: () => { veces++; } });
    abrirModal('dos');
    igual(veces, 1, 'se anotó la respuesta sin que nadie se acordara de hacerlo');
  } finally { limpiar(); }
});

prueba('modales: alCerrar corre con cerrar() y con cerrarTodos()', () => {
  const limpiar = capaDePrueba(['uno', 'dos']);
  try {
    let a = 0, b = 0;
    abrirModal('uno', { alCerrar: () => { a++; } });
    cerrarModal('uno');
    abrirModal('dos', { alCerrar: () => { b++; } });
    cerrarTodosLosModales();
    igual([a, b], [1, 1]);
  } finally { limpiar(); }
});

prueba('modales: alCerrar corre una sola vez, aunque se cierre de nuevo', () => {
  const limpiar = capaDePrueba(['uno']);
  try {
    let veces = 0;
    abrirModal('uno', { alCerrar: () => { veces++; } });
    cerrarModal('uno');
    cerrarModal('uno');
    cerrarTodosLosModales();
    igual(veces, 1);
  } finally { limpiar(); }
});

prueba('modales: un alCerrar que vuelve a pedir cerrar no entra en ciclo', () => {
  const limpiar = capaDePrueba(['uno']);
  try {
    let veces = 0;
    abrirModal('uno', { alCerrar: () => { veces++; cerrarModal('uno'); } });
    cerrarModal('uno');
    igual(veces, 1);
  } finally { limpiar(); }
});

prueba('modales: el alCerrar no se arrastra a la próxima vez que se abre', () => {
  const limpiar = capaDePrueba(['uno']);
  try {
    let veces = 0;
    abrirModal('uno', { alCerrar: () => { veces++; } });
    cerrarModal('uno');
    abrirModal('uno');            // esta vez sin alCerrar
    cerrarModal('uno');
    igual(veces, 1, 'la invitación no anota una respuesta que no le corresponde');
  } finally { limpiar(); }
});

prueba('modales: cerrar uno que no estaba abierto no hace nada', () => {
  const limpiar = capaDePrueba(['uno']);
  try {
    igual(cerrarModal('uno'), false);
    igual(cerrarModal('no-existe'), false);
    igual(abrirModal('no-existe'), false, 'abrir uno que no existe tampoco');
    igual(modalAbierto(), null);
  } finally { limpiar(); }
});

// ------------------------------------------------------------
//  A QUIÉN SE LE OFRECEN LAS NOTIFICACIONES
// ------------------------------------------------------------
// Hasta ahora esto sólo se podía ejercitar con un teléfono en la mano, que es
// justo donde los errores no se ven: al que no había que molestar se lo
// molesta, y al que dijo "ya voy" no se le vuelve a ofrecer nunca.

const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;
let nQuien = 0;
function unQuien() {
  const uid = `prueba-${Date.now()}-${nQuien++}`;
  olvidarRespuesta(uid);
  return uid;
}

prueba('invitación: se le ofrece a quien puede activarlas y no se le ofreció', () => {
  igual(queOfrecer(unQuien(), 'inactivas'), 'inactivas');
});

prueba('invitación: no se molesta a quien ya las tiene ni a quien no puede', () => {
  for (const estado of ['activas', 'bloqueadas', 'sin_soporte', 'sin_config']) {
    igual(queOfrecer(unQuien(), estado), null, `con estado ${estado}`);
  }
});

prueba('invitación: sin sesión no se ofrece nada', () => {
  igual(queOfrecer(null, 'inactivas'), null);
  igual(queOfrecer(undefined, 'inactivas'), null);
});

prueba('invitación: a quien ya respondió no se le vuelve a preguntar nunca', () => {
  const uid = unQuien();
  igual(queOfrecer(uid, 'inactivas'), 'inactivas');
  anotarRespuesta(uid, 'inactivas');
  igual(queOfrecer(uid, 'inactivas'), null, 'dijo que no y se respeta');
  const dentroDeUnAnio = Date.now() + 365 * DIA;
  igual(queOfrecer(uid, 'inactivas', dentroDeUnAnio), null, 'ni dentro de un año');
});

prueba('invitación: en iPhone se vuelve a ofrecer, pero una vez por día', () => {
  const uid = unQuien();
  const ahora = Date.now();
  igual(queOfrecer(uid, 'ios_instalar', ahora), 'ios_instalar', 'la primera vez');

  anotarRespuesta(uid, 'ios_instalar', ahora);
  igual(queOfrecer(uid, 'ios_instalar', ahora + HORA), null, 'una hora después no');
  igual(queOfrecer(uid, 'ios_instalar', ahora + 23 * HORA), null, 'a las 23 horas tampoco');
  igual(queOfrecer(uid, 'ios_instalar', ahora + DIA + 1), 'ios_instalar', 'al otro día sí');
});

prueba('invitación: cerrar el cartel de iPhone no es decir que no', () => {
  const uid = unQuien();
  const ahora = Date.now();
  anotarRespuesta(uid, 'ios_instalar', ahora);
  // Si esto fuera un "no", quien agrega la app a la pantalla de inicio al día
  // siguiente se quedaría sin que nadie le ofrezca activarlas.
  igual(queOfrecer(uid, 'inactivas', ahora + DIA + 1), 'inactivas');
});

prueba('invitación: quien ya dijo que no, tampoco en iPhone', () => {
  const uid = unQuien();
  anotarRespuesta(uid, 'inactivas');
  igual(queOfrecer(uid, 'ios_instalar', Date.now() + 365 * DIA), null);
});

prueba('invitación: la respuesta es de cada persona, no de la computadora', () => {
  // La del local pasa de mano en mano. Si la marca fuera una sola, el primero
  // que cierre el cartel le ahorraría la pregunta a los otros quince.
  const ana = unQuien();
  const beto = unQuien();
  anotarRespuesta(ana, 'inactivas');
  igual(queOfrecer(ana, 'inactivas'), null, 'a Ana ya se le preguntó');
  igual(queOfrecer(beto, 'inactivas'), 'inactivas', 'a Beto todavía no');
});

prueba('invitación: anotar sin sesión no ensucia el almacenamiento', () => {
  const antes = localStorage.length;
  anotarRespuesta(null, 'inactivas');
  anotarRespuesta(undefined, 'ios_instalar');
  igual(localStorage.length, antes);
});

prueba('invitación: los pasos de iPhone son los mismos, salvo el último', () => {
  const delCartel = pasosIOS('Activalas en Configuración.');
  const delPanel = pasosIOS('Volvé a esta pantalla.');
  const items = (html) => [...html.matchAll(/<li>(.*?)<\/li>/gs)].map((m) => m[1]);
  igual(items(delCartel).length, 3);
  igual(items(delCartel).slice(0, 2), items(delPanel).slice(0, 2), 'los dos primeros');
  igual(items(delCartel)[2], 'Activalas en Configuración.');
  igual(items(delPanel)[2], 'Volvé a esta pantalla.');
});

// ------------------------------------------------------------
//  EL CONTRATO CON LA EDGE FUNCTION
// ------------------------------------------------------------
// El servidor corta la lista de cambios en 60 sin decirlo. Medido sobre un
// año autocorregido: 7 de cada 40 corridas se pasan, la peor por 20 líneas.

const unCambio = (quien, n) => ({
  vendedorId: quien, fecha: `2027-03-${String((n % 28) + 1).padStart(2, '0')}`,
  turno: n % 2 ? 'tarde' : 'manana', accion: n % 2 ? ACCION.QUITADO : ACCION.ASIGNADO,
});
const lote = (cuantos, personas) =>
  Array.from({ length: cuantos }, (_, i) => unCambio(i % personas, i));

prueba('avisos: una tanda chica va en una sola llamada', () => {
  igual(tandasDeCambios(lote(10, 3)).length, 1);
  igual(tandasDeCambios(lote(60, 5)).length, 1, 'justo en el tope, todavía una');
});

prueba('avisos: sin cambios no se llama a nadie', () => {
  igual(tandasDeCambios([]), []);
});

prueba('avisos: pasado el tope se parte por persona, no en tandas de 60', () => {
  // Partir en tandas de 60 haría que alguien aparezca en dos, y como el
  // servidor manda un aviso por persona con tag turno-<id>, el segundo le
  // reemplazaría el primero en el teléfono y perdería esas líneas.
  const tandas = tandasDeCambios(lote(80, 4));
  igual(tandas.length, 4, 'una por persona');
  const personasDeCadaTanda = tandas.map((t) => [...new Set(t.map((c) => c.vendedorId))]);
  igual(personasDeCadaTanda.every((p) => p.length === 1), true, 'cada tanda es de una sola persona');
});

prueba('avisos: nadie aparece en dos tandas', () => {
  const tandas = tandasDeCambios(lote(200, 12));
  const vistos = new Set();
  let repetido = false;
  for (const t of tandas) {
    for (const quien of new Set(t.map((c) => c.vendedorId))) {
      if (vistos.has(quien)) repetido = true;
      vistos.add(quien);
    }
  }
  igual(repetido, false);
  igual(vistos.size, 12, 'y están los doce');
});

prueba('avisos: no se pierde ningún cambio al partir', () => {
  for (const [cuantos, personas] of [[10, 3], [60, 5], [61, 5], [80, 4], [400, 16]]) {
    const original = lote(cuantos, personas);
    const juntos = tandasDeCambios(original).flat();
    igual(juntos.length, original.length, `${cuantos} cambios entre ${personas}`);
    igual(
      JSON.stringify([...juntos].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.turno.localeCompare(b.turno) || a.vendedorId - b.vendedorId)),
      JSON.stringify([...original].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.turno.localeCompare(b.turno) || a.vendedorId - b.vendedorId)),
      'y son los mismos',
    );
  }
});

prueba('avisos: ninguna tanda pasa el tope salvo que una persona sola lo pase', () => {
  for (const [cuantos, personas] of [[61, 5], [80, 4], [400, 16]]) {
    const tandas = tandasDeCambios(lote(cuantos, personas));
    const porPersona = Math.ceil(cuantos / personas);
    igual(tandas.every((t) => t.length <= Math.max(60, porPersona)), true, `${cuantos}/${personas}`);
  }
});

prueba('avisos: un envío limpio no le pone un cartel al admin', () => {
  igual(huboProblema({ enviadas: 5, borradas: 1, fallidas: 0, descartados: 0, roto: false }), false);
  igual(huboProblema({ enviadas: 0, borradas: 0, fallidas: 0, descartados: 0, roto: false }), false,
    'nadie suscripto tampoco es un problema: es lo normal');
  igual(huboProblema(null), false);
});

prueba('avisos: lo que sí hay que mirar', () => {
  igual(huboProblema({ enviadas: 3, fallidas: 2, descartados: 0, roto: false }), true, 'rechazados');
  igual(huboProblema({ enviadas: 0, fallidas: 0, descartados: 0, roto: true }), true, 'no se pudo contactar');
  igual(huboProblema({ enviadas: 3, fallidas: 0, descartados: 1, roto: false }), true, 'datos incompletos');
});

prueba('avisos: ultimoEnvio no rompe si no hay nada o está corrupto', () => {
  const antes = localStorage.getItem('cronogramas-ultimo-envio');
  try {
    localStorage.removeItem('cronogramas-ultimo-envio');
    igual(ultimoEnvio(), null);
    localStorage.setItem('cronogramas-ultimo-envio', '{esto no es json');
    igual(ultimoEnvio(), null, 'un registro ilegible se ignora, no explota');
  } finally {
    if (antes === null) localStorage.removeItem('cronogramas-ultimo-envio');
    else localStorage.setItem('cronogramas-ultimo-envio', antes);
  }
});

// ------------------------------------------------------------
//  EL VOCABULARIO DE TURNO
// ------------------------------------------------------------

prueba('turno: los dos turnos y su orden', () => {
  igual(TURNOS, ['manana', 'tarde']);
});

prueba('turno: las tres formas de nombrarlo', () => {
  igual([etiqueta('manana'), etiqueta('tarde')], ['mañana', 'tarde']);
  igual([etiquetaTitulo('manana'), etiquetaTitulo('tarde')], ['Mañana', 'Tarde']);
  igual([letra('manana'), letra('tarde')], ['M', 'T']);
  igual([esManana('manana'), esManana('tarde')], [true, false]);
});

prueba('turno: uno que no existe se ve roto, no se ve mal', () => {
  // El ternario que había antes devolvía "tarde" para cualquier cosa que no
  // fuera "manana", así que una clave mal escrita daba la palabra equivocada
  // con total seguridad. Es el mismo patrón que produjo el bug del servidor.
  for (const basura of ['Manana', 'mañana', 'noche', '', null, undefined, 0]) {
    igual(etiqueta(basura), '', `etiqueta(${JSON.stringify(basura)})`);
    igual(etiquetaTitulo(basura), '', `etiquetaTitulo(${JSON.stringify(basura)})`);
    igual(letra(basura), '', `letra(${JSON.stringify(basura)})`);
  }
});

prueba('turno: la letra sirve de clase CSS', () => {
  // render.js la usa en class="turno-badge ${letra(...)}", y styles.css tiene
  // .turno-badge.M y .turno-badge.T.
  igual(TURNOS.map(letra).every((l) => /^[A-Z]$/.test(l)), true);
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
