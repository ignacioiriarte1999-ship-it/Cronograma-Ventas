// =============================================================
//  RECARGA SOLA CUANDO QUEDÓ UNA VERSIÓN VIEJA CORRIENDO
// =============================================================
// Una app agregada a la pantalla de inicio del iPhone puede quedar suspendida
// en memoria durante días. El service worker va primero a la red, así que los
// archivos nunca se sirven viejos; el problema es otro: si la página no se
// recarga nunca, el código que ya está corriendo sigue siendo el de antes del
// deploy. Pasó de verdad — un teléfono con la app abierta desde antes no
// mostraba una sección nueva, y el único arreglo era cerrar la app a mano, que
// es justo lo que nadie del local va a saber hacer.
//
// No hay número de versión que haya que acordarse de subir: se comparan los
// ETag que el servidor ya le cambia a los archivos en cada deploy. Si el
// servidor no mandara ETag, sirve Last-Modified.
//
// La recarga no interrumpe a nadie: sólo ocurre al volver a la app, al dejarla,
// o con la pantalla quieta un buen rato, y nunca con un modal abierto.

// Tres archivos y no uno solo: un deploy puede tocar nada más que el CSS, o
// nada más que el service worker. main.js cubre el código, styles.css el
// aspecto, y sw.js la versión de release que el proyecto ya sube a mano en
// cada publicación.
import { abierto } from './modales.js';

const RECURSOS = ['/js/main.js', '/css/styles.css', '/sw.js'];
const CADA = 20 * 60 * 1000; // cada cuánto se pregunta sola
const ESPERA = 60 * 1000; // no preguntar más seguido que esto
const QUIETO = 90 * 1000; // sin tocar la pantalla
const YA_FUE = 'cronogramas-version-recargada';

let marcaInicial = null;
let marcaNueva = null;
let ultimaConsulta = 0;
let ultimoToque = Date.now();

/** La marca que el servidor le pone hoy a los archivos que vigilamos. */
async function marca() {
  // HEAD no pasa por el service worker, que sólo intercepta GET, así que esto
  // siempre le pregunta al servidor de verdad.
  const marcas = await Promise.all(RECURSOS.map(async (ruta) => {
    const r = await fetch(ruta, { method: 'HEAD', cache: 'no-store' });
    if (!r.ok) return null;
    return r.headers.get('etag') || r.headers.get('last-modified');
  }));
  // Si alguno no contesta, mejor no comparar nada: una marca a medias haría
  // recargar la app sin motivo.
  return marcas.every(Boolean) ? marcas.join('|') : null;
}

function modalAbierto() {
  return abierto() !== null;
}

function recordar(valor) {
  try { sessionStorage.setItem(YA_FUE, valor); } catch { /* modo privado */ }
}

function yaRecargamosPor(valor) {
  try { return sessionStorage.getItem(YA_FUE) === valor; } catch { return false; }
}

/** Pregunta si salió una versión nueva. Sin conexión no pasa nada. */
async function revisar() {
  if (marcaNueva || !marcaInicial) return;
  const ahora = Date.now();
  if (ahora - ultimaConsulta < ESPERA) return;
  ultimaConsulta = ahora;

  let m;
  try { m = await marca(); } catch { return; }
  if (!m || m === marcaInicial) return;

  // Una sola recarga por versión. Si el teléfono se empeñara en seguir
  // sirviendo lo viejo, esto evita que la app quede recargándose en círculo.
  if (yaRecargamosPor(m)) return;

  marcaNueva = m;
}

function recargar() {
  recordar(marcaNueva);
  location.reload();
}

/** Recarga si es un buen momento; si no, espera al próximo. */
function siEsBuenMomento() {
  if (!marcaNueva || modalAbierto()) return;
  if (document.hidden || Date.now() - ultimoToque > QUIETO) recargar();
}

export async function vigilarVersion() {
  try { marcaInicial = await marca(); } catch { return; }
  if (!marcaInicial) return;
  ultimaConsulta = Date.now();

  for (const ev of ['pointerdown', 'keydown']) {
    addEventListener(ev, () => { ultimoToque = Date.now(); }, { passive: true });
  }

  document.addEventListener('visibilitychange', async () => {
    // Al irse: si ya sabíamos que hay una versión nueva, este es el mejor
    // momento de todos para recargar, porque no hay nadie mirando.
    if (document.hidden) { siEsBuenMomento(); return; }

    // Al volver: es el caso del iPhone suspendido. Se pregunta y, si hay algo
    // nuevo, se recarga de una, que es lo mismo que el usuario esperaba al
    // abrir la app.
    ultimoToque = Date.now();
    await revisar();
    if (marcaNueva && !modalAbierto()) recargar();
  });

  // Para la computadora del local, que queda abierta todo el día sin que nadie
  // la mande al fondo ni la cierre.
  setInterval(revisar, CADA);
  setInterval(siEsBuenMomento, 30 * 1000);
}
