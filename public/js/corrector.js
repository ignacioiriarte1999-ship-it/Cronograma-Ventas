// ============================================================
//  CORRECTOR DE REGLAS
// ============================================================
// Recorre las semanas, detecta violaciones a las reglas del cronograma y
// propone (o aplica) los intercambios que las resuelven.

import { fromISO, formatShort, esc } from './utils.js';
import { semanas as semanasDe } from './consultas.js';

let pendientes = [];

/** Las celdas que toca un fix, como lista de cambios. */
function cambiosDe(autoFix) {
  const cambios = [{ iso: autoFix.iso, turno: autoFix.turno, vendedor: autoFix.despues }];
  if (autoFix.swapPar) {
    cambios.push({
      iso: autoFix.swapPar.iso,
      turno: autoFix.swapPar.turno,
      vendedor: autoFix.swapPar.despues,
    });
  }
  return cambios;
}

function registroDe(problema, antes, sufijo = '') {
  const af = problema.autoFix;
  return {
    ts: Date.now(),
    regla: problema.regla + sufijo,
    estado: 'aplicada',
    descripcion: problema.descripcion,
    diff: {
      antes: `${formatShort(fromISO(af.iso))} ${af.turno}: ${antes || '—'}`,
      despues: String(af.despues),
    },
  };
}

// ------------------------------------------------------------
//  REVISIÓN CON APROBACIÓN MANUAL
// ------------------------------------------------------------
export async function revisar(mod, forzarTodo) {
  const semanas = semanasDe(mod);
  const fixes = [];
  let revisadas = 0;
  let salteadas = 0;

  for (let si = 0; si < semanas.length; si++) {
    const sem = semanas[si];
    const firma = mod.firmarSemana(sem);
    if (!forzarTodo && mod.revisiones[sem.lunes] === firma) { salteadas++; continue; }
    revisadas++;

    const problemas = mod.detectarProblemas(sem, si);
    for (const p of problemas) fixes.push({ mod, sem, semIdx: si, problema: p });

    // Sólo se da por revisada la semana que quedó limpia. Antes se firmaba
    // siempre, así que una semana con una advertencia sin resolver se
    // salteaba para siempre: el badge la seguía marcando y el corrector
    // decía "sin problemas" sobre una semana que ya no volvía a mirar. Ésa
    // era la contradicción de las semanas 25 y 26 de Laprida.
    if (problemas.length === 0) await mod.guardarRevision(sem.lunes, firma);
    else await mod.olvidarRevision(sem.lunes);
  }

  mostrarModal(fixes, revisadas, salteadas);
}

function mostrarModal(fixes, revisadas, salteadas) {
  pendientes = fixes.map((f) => ({ ...f, resuelto: false }));

  // El resumen sólo puede hablar de lo que se miró. Decir "sin problemas"
  // cuando quedaron semanas salteadas es afirmar de más: esas semanas no se
  // revisaron, que no es lo mismo que estar bien.
  const alcance = salteadas === 0
    ? `Se revisaron las <b>${revisadas}</b> semana(s).`
    : `Se revisaron <b>${revisadas}</b> semana(s). Las otras <b>${salteadas}</b> ya estaban `
      + 'revisadas y sin cambios desde entonces, así que se saltearon.';

  const veredicto = fixes.length === 0
    ? (salteadas === 0
      ? '<span class="ok-txt">Sin problemas en todo el cronograma.</span>'
      : '<span class="ok-txt">Sin problemas en las semanas revisadas.</span>')
    : `Se detectaron <b>${fixes.length}</b> problema(s).`;

  document.getElementById('modal-fixes-summary').innerHTML = `${alcance} ${veredicto}`;

  const conFix = fixes.filter((f) => f.problema.autoFix).length;
  document.getElementById('modal-fixes-acciones').style.display = conFix > 0 ? 'flex' : 'none';

  document.getElementById('modal-fixes-list').innerHTML = pendientes.map((f, i) => {
    const af = f.problema.autoFix;
    const cambio = af
      ? `<div class="cambio">${formatShort(fromISO(af.iso))} ${af.turno}:
           <span class="before">${esc(af.antes || '—')}</span> → <span class="after">${esc(af.despues)}</span></div>`
      : '<div class="cambio muted">Sin corrección automática — requiere edición manual.</div>';
    return `<div class="fix-item" id="fix-${i}">
      <div>
        <span class="regla">${esc(f.problema.regla)}</span>
        <span class="sev-${f.problema.severidad}">${f.problema.severidad.toUpperCase()}</span>
        <span class="muted small">Sem ${f.semIdx + 1} (${formatShort(fromISO(f.sem.lunes))})</span>
      </div>
      <div class="mt-4">${esc(f.problema.descripcion)}</div>
      ${cambio}
      <div class="actions">
        ${af ? `<button class="btn-primary" data-accion="fix-aplicar" data-i="${i}">Aplicar</button>` : ''}
        <button class="btn-secondary" data-accion="fix-rechazar" data-i="${i}">Rechazar</button>
      </div>
    </div>`;
  }).join('');

  document.getElementById('modal-fixes').classList.add('open');
}

export async function aplicarFix(i) {
  const f = pendientes[i];
  if (!f || f.resuelto || !f.problema.autoFix) return;
  f.resuelto = true;

  const af = f.problema.autoFix;
  const antes = f.mod.cronograma[af.iso][af.turno];
  await f.mod.aplicarCambios(cambiosDe(af));
  await f.mod.registrarHistorial(registroDe(f.problema, antes));
  document.getElementById(`fix-${i}`)?.classList.add('applied');
}

export async function rechazarFix(i) {
  const f = pendientes[i];
  if (!f || f.resuelto) return;
  f.resuelto = true;

  await f.mod.registrarHistorial({
    ts: Date.now(), regla: f.problema.regla, estado: 'rechazada',
    descripcion: f.problema.descripcion, diff: null,
  });
  document.getElementById(`fix-${i}`)?.classList.add('rejected');
}

export async function aplicarTodas() {
  for (let i = 0; i < pendientes.length; i++) {
    if (pendientes[i].problema.autoFix) await aplicarFix(i);
  }
}

export async function rechazarTodas() {
  for (let i = 0; i < pendientes.length; i++) await rechazarFix(i);
}

// ------------------------------------------------------------
//  CORRECCIÓN EN CADENA
// ------------------------------------------------------------
// Aplica repetidamente la corrección de mayor prioridad hasta que no quedan
// fixes automáticos. Corta si vuelve a ver un estado ya visitado, porque eso
// significa que dos reglas se están pisando y el ciclo no converge.
//
// El bucle trabaja sobre una copia y recién al final escribe todo junto: si
// guardara fix por fix, una corrección de 40 pasos serían 40 viajes a la base
// y 40 tandas de notificaciones.

const PRIORIDAD = [
  'D-cierre', 'A-imbaud-T', 'A-imbaud-M', 'A-imbaud-total',
  'B-total-ortiz', 'B-total-ds', 'B-suma-total',
  'A-slot-vacio', 'B-duplicado', 'C-typo', 'C-sabado-vacio',
];
const rank = (regla) => {
  const i = PRIORIDAD.indexOf(regla);
  return i === -1 ? 999 : i;
};

export async function corregirAutomatico(mod) {
  const stats = { iters: 0, aplicadas: 0, sinFix: 0, oscilacion: false };
  const vistos = new Set();
  const netos = new Map(); // "iso|turno" → vendedor final
  const registros = [];
  const MAX = 200;

  // El bucle corre sobre una copia y no toca el cronograma de verdad: el
  // único que lo escribe es aplicarCambios, al final.
  //
  // Antes mutaba `mod.cronograma` directo. Eso parecía inocente porque el
  // resultado final quedaba igual, pero rompía los avisos: aplicarCambios
  // decide a quién avisarle comparando el cambio contra lo que hay en
  // memoria, y para cuando corría ya encontraba puesto el valor nuevo. Como
  // descarta los cambios donde el anterior es igual al nuevo, no avisaba
  // nada. Una corrección automática le sacaba el turno a alguien y se lo daba
  // a otro sin que ninguno de los dos se enterara.
  const copia = {};
  for (const [iso, c] of Object.entries(mod.cronograma)) copia[iso] = { ...c };
  const sim = { ...mod, cronograma: copia };

  for (let iter = 0; iter < MAX; iter++) {
    stats.iters++;

    const firma = JSON.stringify(copia);
    if (vistos.has(firma)) { stats.oscilacion = true; break; }
    vistos.add(firma);

    const semanas = semanasDe(sim);
    const problemas = [];
    for (let si = 0; si < semanas.length; si++) {
      // Las reglas leen el cronograma por `this`, así que hay que atarlas a
      // la copia. Sólo leen: todo lo que escribe vive en `generar`.
      for (const p of mod.detectarProblemas.call(sim, semanas[si], si)) problemas.push(p);
    }
    if (problemas.length === 0) break;

    problemas.sort((a, b) => rank(a.regla) - rank(b.regla));
    const siguiente = problemas.find((p) => p.autoFix);
    if (!siguiente) {
      stats.sinFix = problemas.length; // sólo quedan cosas para decidir a mano
      break;
    }

    const af = siguiente.autoFix;
    const antes = copia[af.iso][af.turno];
    for (const c of cambiosDe(af)) {
      copia[c.iso][c.turno] = c.vendedor;
      netos.set(`${c.iso}|${c.turno}`, c.vendedor);
    }
    registros.push(registroDe(siguiente, antes, ' (auto)'));
    stats.aplicadas++;
  }

  if (netos.size) {
    const cambios = [...netos].map(([clave, vendedor]) => {
      const [iso, turno] = clave.split('|');
      return { iso, turno, vendedor };
    });
    await mod.aplicarCambios(cambios);
    await mod.registrarHistorial(registros);
  }
  mod.onCambio?.(mod);
  mostrarResumen(stats);
}

function mostrarResumen(stats) {
  document.getElementById('modal-ia-titulo').textContent = 'Resultado de la corrección automática';
  document.getElementById('modal-ia-body').innerHTML = `
    <div class="info-box">Se revisó el cronograma en cadena, aplicando las reglas de mayor a menor prioridad.</div>
    <div class="stat-row"><span class="lbl">Pasadas</span><span class="val">${stats.iters}</span></div>
    <div class="stat-row"><span class="lbl">Correcciones aplicadas</span><span class="val ok-txt">${stats.aplicadas}</span></div>
    <div class="stat-row"><span class="lbl">Pendientes de resolver a mano</span><span class="val warn-txt">${stats.sinFix}</span></div>
    ${stats.oscilacion ? '<div class="warn-box mt-10">⚠️ Se detectó una oscilación: la misma configuración se repitió. Se cortó para no entrar en loop; revisá esas semanas a mano.</div>' : ''}
    <div class="muted small mt-12">Mirá el historial en el panel lateral para ver el detalle de cada corrección.</div>`;
  document.getElementById('modal-ia').classList.add('open');
}
